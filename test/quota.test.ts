import assert from "node:assert/strict";
import { test } from "node:test";
import { pacificDay, Quota, refusal, type Model, type Store } from "../src/server/quota.ts";
import { Readings, figureId, type Disk, type Saved } from "../src/app/readings.ts";

const model = (name: string, day = 20, minute = 1000): Model => ({ name, thinking: "low", day, minute });
const shared = (): Store & { data: Map<string, unknown> } => { const data = new Map<string, unknown>(); return { data, get: async (k) => structuredClone(data.get(k)), set: async (k, v) => { data.set(k, structuredClone(v)); } }; };

test("the day turns at midnight Pacific time, in winter and in summer", () => {
  assert.deepEqual(pacificDay(Date.parse("2026-12-25T07:59:00Z")), { day: "2026-12-24", left: 60_000 });
  assert.equal(pacificDay(Date.parse("2026-12-25T08:00:00Z")).day, "2026-12-25");
  assert.equal(pacificDay(Date.parse("2026-07-01T06:59:59Z")).day, "2026-06-30");
});
test("refusals say whether the day or only the minute is used up", () => {
  assert.deepEqual(refusal(429, { error: { details: [{ violations: [{ quotaId: "RequestsPerDay" }] }, { retryDelay: "31s" }] } }, null), { daily: true, wait: 31_000 });
  assert.deepEqual(refusal(429, { error: { message: "Please retry in 12.5s." } }, undefined), { daily: false, wait: 12_500 });
  assert.deepEqual(refusal(503, undefined, "7"), { daily: false, wait: 7000 });
});
test("copies of the function see each other's requests and stop below the limit", async () => {
  const store = shared(), m = model("m"), a = new Quota([m], store), b = new Quota([m], store);
  (a as any).slot = 1; (b as any).slot = 2;
  for (let i = 0; i < 9; i++) for (const q of [a, b]) { await q.refresh(); assert.ok(q.take(m)); await q.settled(); }
  await a.refresh();
  assert.equal(a.used("m"), 18);
  assert.equal(a.take(m), false); assert.ok(a.exhausted()); // 18 of 20: a tenth is held back
});
test("side by side, the last request can be taken once", () => {
  const m = model("m", 2), q = new Quota([m]);
  void q.refresh();
  assert.deepEqual([q.take(m), q.take(m)], [true, false]);
});
test("the count starts again the next day, and a used-up model opens again", async () => {
  let now = Date.parse("2026-12-25T07:00:00Z");
  const m = model("m"), q = new Quota([m], shared(), () => now);
  await q.refresh(); q.take(m); q.failed(m, { daily: true });
  assert.ok(q.exhausted());
  now += 3_700_000; await q.refresh();
  assert.ok(!q.exhausted()); assert.equal(q.used("m"), 0);
});
test("a failing model rests longer each time", () => {
  let now = 1e12;
  const m = model("m", 1000), q = new Quota([m], undefined, () => now), rests: number[] = [];
  void q.refresh();
  for (let i = 0; i < 4; i++) { q.take(m); q.failed(m, {}); const from = now; while (!q.open().length) now += 500; rests.push(now - from); }
  assert.ok(rests.every((r, i) => !i || r > rests[i - 1]), rests.join());
});
test("a broken shared cache does not stop readings", async () => {
  const no = async () => { throw new Error("down"); }, m = model("m"), q = new Quota([m], { get: no, set: no });
  await q.refresh(); assert.ok(q.take(m)); await q.settled();
});

// ---- readings kept in the visitor's browser
const disk = (): Disk & { data: Map<string, Saved> } => { const data = new Map<string, Saved>(); return { data, all: async () => [...data.values()], put: async (s) => { data.set(s.id, structuredClone(s)); }, drop: async (ids) => { for (const i of ids) data.delete(i); }, clear: async () => { data.clear(); } }; };
const picture = (v: number) => ({ width: 2, height: 1, data: new Uint8ClampedArray([v, 0, 0, 255, 0, 0, 0, 255]) });
test("only exactly the same picture and question are found", async () => {
  const r = new Readings(), a = await figureId(picture(10)), b = await figureId(picture(11));
  await r.keep(a, "Which is  highest?", { kind: "line" });
  assert.deepEqual(await r.find(a, " Which is highest? "), { kind: "line" });
  assert.equal(await r.find(b, "Which is highest?"), undefined);
  assert.equal(await r.find(a, "Which is lowest?"), undefined);
  assert.deepEqual(r.parts(a), { kind: "line" }); assert.equal(r.parts(b), undefined);
  await r.keep(b, "Where?", { kind: "map" }); assert.equal(r.parts(b), undefined);
});
test("nothing is written to the computer without consent, and forgetting deletes it all", async () => {
  const r = new Readings(), d = disk(), a = await figureId(picture(1));
  await r.keep(a, "q", { kind: "line" }); assert.equal(d.data.size, 0);
  await r.remember(d); assert.equal(d.data.size, 1);
  assert.ok(![...d.data.values()].some((s) => JSON.stringify(s).includes('"q"')));
  const later = new Readings(); await later.remember(d); assert.ok(await later.find(a, "q"));
  await later.forget(); assert.equal(d.data.size, 0); assert.equal(await later.find(a, "q"), undefined);
});
test("old, outdated and surplus readings are dropped", async () => {
  let now = 1e12;
  const d = disk(), a = await figureId(picture(1)), r = new Readings(() => now);
  await r.remember(d); await r.keep(a, "q", { kind: "line" });
  now += 31 * 86_400_000;
  assert.equal(await r.find(a, "q"), undefined);
  const next = new Readings(() => now); await next.remember(d); assert.equal(d.data.size, 0);
  for (let i = 0; i < 65; i++) await next.keep(a, `q${i}`, { kind: "line" });
  assert.equal(d.data.size, 60); assert.equal(await next.find(a, "q0"), undefined);
  for (const s of d.data.values()) s.version = "older";
  const fresh = new Readings(() => now); await fresh.remember(d); assert.equal(fresh.size + d.data.size, 0);
});
