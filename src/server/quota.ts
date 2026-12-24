// Which models may be asked right now, and how much of today's free allowance is left.
//
// The count is shared between copies of the function through Vercel's Runtime Cache. That cache is free and pauses
// at its limit instead of charging, but it has no atomic counter and may drop entries. So the count is a close
// estimate. The hard stop is Google's own free limit, which refuses extra requests and cannot bill.

export interface Model { name: string; thinking: "minimal" | "low" | "medium" | "high"; /** Free requests a day and a minute. */ day: number; minute: number; /** Quick, with a large allowance. Skipped when its reading could not be measured. */ light?: true }
export interface Store { get(key: string): Promise<unknown>; set(key: string, value: unknown, options?: { ttl?: number }): Promise<void> }
interface Count { used: number; failed: number; tokens: number }
interface Sheet { counts: Record<string, Count>; shut: Record<string, number> }

/** Share of each daily limit that is never used, so that a count that runs a little low still fits. */
const MARGIN = 0.1, MARGIN_ALONE = 0.5;
/** Each copy of the function writes to one of these sheets, and all are added up. Two copies on one sheet are rare. */
const SHEETS = 16;
const blank = (): Sheet => ({ counts: {}, shut: {} });

const clock = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
/** Google counts days in Pacific time. */
export function pacificDay(now: number): { day: string; left: number } {
  const p = Object.fromEntries(clock.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, left: 86_400_000 - ((+p.hour * 60 + +p.minute) * 60 + +p.second) * 1000 };
}

/** What a refusal says about when to come back. */
export function refusal(status: number, body: any, header: string | null | undefined): { daily: boolean; wait?: number } {
  const details: any[] = Array.isArray(body?.error?.details) ? body.error.details : [], message = String(body?.error?.message ?? "");
  const named = JSON.stringify(details.map((d) => d?.violations ?? "")) + message;
  const delay = details.map((d) => /^([\d.]+)s$/.exec(String(d?.retryDelay ?? ""))?.[1]).find(Boolean) ?? /retry in ([\d.]+)\s?s/i.exec(message)?.[1];
  const asked = header && Number.isFinite(+header) ? +header : header ? (Date.parse(header) - Date.now()) / 1000 : undefined;
  const seconds = [asked, delay && +delay].filter((n): n is number => typeof n === "number" && n >= 0);
  return { daily: status === 429 && /per ?day|daily/i.test(named), wait: seconds.length ? Math.max(...seconds) * 1000 : undefined };
}

export class Quota {
  private day = "";
  private mine = blank();
  private others = blank();
  private slot = Math.floor(Math.random() * SHEETS);
  private recent = new Map<string, number[]>();
  private rest = new Map<string, { until: number; failures: number }>();
  private models: Model[];
  private store?: Store;
  private now: () => number;
  constructor(models: Model[], store?: Store, now: () => number = Date.now) { this.models = models; this.store = store; this.now = now; }

  private key(slot: number) { return `same-paper:${this.day}:${slot}`; }

  /** Brings in what the other copies have used. Without the shared cache, this copy keeps to half of every limit. */
  async refresh(): Promise<void> {
    const { day } = pacificDay(this.now());
    const fresh = day !== this.day;
    if (fresh) { this.day = day; this.mine = blank(); this.others = blank(); }
    if (!this.store) return;
    const sheets = await Promise.all(Array.from({ length: SHEETS }, (_, i) => this.store!.get(this.key(i)).catch(() => undefined) as Promise<Sheet | undefined>));
    if (day !== this.day) return;
    const sum = blank();
    sheets.forEach((s, i) => {
      if (!s?.counts) return;
      if (i === this.slot) {
        // Carry on from what an earlier copy left on this sheet.
        for (const [m, c] of Object.entries(s.counts)) { const own = this.mine.counts[m]; if (!own || c.used > own.used) this.mine.counts[m] = { ...c }; }
      } else for (const [m, c] of Object.entries(s.counts)) { const t = sum.counts[m] ??= { used: 0, failed: 0, tokens: 0 }; t.used += c.used; t.failed += c.failed; t.tokens += c.tokens; }
      for (const [m, until] of Object.entries(s.shut ?? {})) sum.shut[m] = Math.max(sum.shut[m] ?? 0, until);
    });
    this.others = sum;
  }

  /** Requests counted today. */
  used(model: string): number { return (this.mine.counts[model]?.used ?? 0) + (this.others.counts[model]?.used ?? 0); }
  totals() { return this.models.map((m) => ({ model: m.name, used: this.used(m.name), limit: this.limit(m), failed: (this.mine.counts[m.name]?.failed ?? 0) + (this.others.counts[m.name]?.failed ?? 0), tokens: (this.mine.counts[m.name]?.tokens ?? 0) + (this.others.counts[m.name]?.tokens ?? 0) })); }
  limit(m: Model): number { return Math.floor(m.day * (1 - (this.store ? MARGIN : MARGIN_ALONE))); }

  private spent(m: Model) { return this.used(m.name) >= this.limit(m) || Math.max(this.mine.shut[m.name] ?? 0, this.others.shut[m.name] ?? 0) > this.now(); }
  private resting(m: Model) {
    const now = this.now(), minute = (this.recent.get(m.name) ?? []).filter((t) => t > now - 60_000);
    this.recent.set(m.name, minute);
    return (this.rest.get(m.name)?.until ?? 0) > now || minute.length >= m.minute;
  }
  /** Models that can take a request now, best first. */
  open(): Model[] { return this.models.filter((m) => !this.spent(m) && !this.resting(m)); }
  /** True when nothing will open again before Google's next day. */
  exhausted(): boolean { return this.models.every((m) => this.spent(m)); }

  /** Counts a request before it is sent, so that requests running side by side cannot all take the last one. */
  take(m: Model): boolean {
    if (this.spent(m) || this.resting(m)) return false;
    (this.mine.counts[m.name] ??= { used: 0, failed: 0, tokens: 0 }).used++;
    this.recent.get(m.name)!.push(this.now());
    this.save();
    return true;
  }
  worked(m: Model, tokens: number): void {
    this.rest.delete(m.name);
    const c = this.mine.counts[m.name]; if (c) c.tokens += tokens;
    this.save();
  }
  /** Rests a model after a failure: until tomorrow, for as long as it asked, or a little longer each time. */
  failed(m: Model, why: { daily?: boolean; wait?: number }): void {
    const now = this.now(), failures = (this.rest.get(m.name)?.failures ?? 0) + 1;
    const c = this.mine.counts[m.name]; if (c) c.failed++;
    if (why.daily) this.mine.shut[m.name] = this.others.shut[m.name] = now + pacificDay(now).left;
    const grow = Math.min(600_000, 15_000 * 2 ** (failures - 1)) * (0.75 + Math.random() * 0.5);
    this.rest.set(m.name, { failures, until: now + Math.max(why.wait ?? 0, grow) });
    this.save();
  }
  private pending: Promise<void> = Promise.resolve();
  private save(): void {
    if (!this.store) return;
    const key = this.key(this.slot);
    this.pending = this.pending.then(() => this.store!.set(key, structuredClone(this.mine), { ttl: 90_000 })).catch(() => { /* the count is only an estimate */ });
  }
  /** Resolves when the shared count is written. The host may freeze a function once it has answered. */
  settled(): Promise<void> { return this.pending; }
}

/** The host's cache, when there is one. This is how Vercel's own package reaches it. */
export function sharedStore(): Store | undefined {
  return (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.()?.cache;
}
