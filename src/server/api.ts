// Answers /api/read, both on this computer and on the hosted site.
// GET says whether AI reading is available to this visitor. POST reads one figure.
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { Quota } from "./quota.ts";
import { checkNames, checkRequest, MAX_BODY, readFigureWithAI, readQuestionWithAI, ReaderError } from "./reader.ts";

/** Gemini's free tier may not serve people in the EEA, the UK or Switzerland. Territories covered by the same rules are included. */
const CLOSED = new Set(("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH "
  + "AX GF GP MF MQ RE YT GI GG IM JE SJ").split(" "));

export interface Site { key?: string; /** The hosted site must know where a visitor is. This computer does not check. */ hosted: boolean; hosts?: string[]; send?: typeof fetch; quota: Quota }

/** Readings under way in this copy of the function. The same visitor sending the same thing twice shares one. */
const running = new Map<string, { result: Promise<unknown>; stop: AbortController; waiting: number }>();
const MOST_AT_ONCE = 6;

/** Runs `work` once for each key. It is stopped only when everyone waiting for it has gone. */
async function share(key: string, left: AbortSignal, work: (signal: AbortSignal) => Promise<unknown>): Promise<unknown> {
  let job = running.get(key);
  if (!job) {
    if (running.size >= MOST_AT_ONCE) throw new ReaderError(503, "Several figures are being read right now. Try again in a minute, or mark the figure by hand.");
    const stop = new AbortController();
    job = { stop, waiting: 0, result: work(stop.signal).finally(() => { running.delete(key); }) };
    job.result.catch(() => { /* whoever is still waiting hears about it */ });
    running.set(key, job);
  }
  const mine = job;
  mine.waiting++;
  try {
    return await new Promise((ok, no) => {
      mine.result.then(ok, no);
      if (left.aborted) no(left.reason);
      left.addEventListener("abort", () => no(left.reason), { once: true });
    });
  } finally { if (--mine.waiting === 0) { mine.stop.abort(); if (running.get(key) === mine) running.delete(key); } }
}

export function isOpenTo(country: unknown): boolean {
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX" && !CLOSED.has(country);
}

export async function answer(req: IncomingMessage, res: ServerResponse, site: Site): Promise<void> {
  const json = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body)); };
  const host = req.headers.host ?? "", open = !site.hosted || isOpenTo(req.headers["x-vercel-ip-country"]);
  if (site.hosts && !site.hosts.includes(host)) return json(403, { error: "Not allowed." });
  if (req.method === "GET") {
    if (site.key && open) await site.quota.refresh();
    const reason = !site.key ? "off" : !open ? "place" : site.quota.exhausted() ? "spent" : undefined;
    return json(200, { ready: !reason, reason });
  }
  // Only our own page may ask, since every reading uses up the free allowance.
  if (req.method !== "POST" || req.headers.origin !== `${site.hosted ? "https" : "http"}://${host}` || !req.headers["content-type"]?.startsWith("application/json")) return json(403, { error: "Not allowed." });
  const left = new AbortController();
  res.on("close", () => { if (!res.writableEnded) left.abort(); });
  try {
    if (!open) throw new ReaderError(451, "AI reading isn’t available in your country. You can mark the figure by hand.");
    if (!site.key) throw new ReaderError(503, "AI reading is off because no API key is set. You can mark the figure by hand.");
    const parts: Buffer[] = [];
    let size = 0, body: any;
    for await (const part of req) { size += part.length; if (size > MAX_BODY) throw new ReaderError(413, "This image file is too large."); parts.push(part); }
    try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new ReaderError(400, "The request was not complete."); }
    if (body?.adult !== true) throw new ReaderError(403, "Confirm that you are 18 or over to use AI reading.");
    const { key, quota, send = fetch } = site, names = body.names ? checkNames(body) : undefined, figure = names ? undefined : checkRequest(body);
    // The visitor is part of the key, so nobody can ever be handed a reading of someone else's figure.
    const who = site.hosted ? String(req.headers["x-real-ip"] ?? req.headers["x-forwarded-for"] ?? "") : "";
    const id = createHash("sha256").update(JSON.stringify([who, names ?? figure])).digest("hex");
    json(200, await share(id, left.signal, (signal) => names ? readQuestionWithAI(names, quota, key, send, signal) : readFigureWithAI(figure!, quota, key, send, signal)));
  } catch (e) {
    if (left.signal.aborted) return;
    if (!(e instanceof ReaderError)) console.error(e);
    json(e instanceof ReaderError ? e.status : 500, { error: e instanceof ReaderError ? e.message : "Something went wrong while reading the figure." });
  }
}
