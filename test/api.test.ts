import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { answer, isOpenTo, type Site } from "../src/server/api.ts";
import { Quota, type Model } from "../src/server/quota.ts";
import { MAX_BODY } from "../src/server/reader.ts";

let server: Server, port = 0, site: Site, calls = 0;
const reading = { problem: null, title: "t", kind: "line", plot_box_2d: [0, 0, 1000, 1000], key: ["A", "B"].map((label) => ({ label, box_2d: [1, 1, 9, 9], also_labelled_on_figure: false })), categories: [], ticks: [], points: [], regions: [], unit: "", asks: { type: "argmax", entry: null, second_entry: null, at: null, to: null, point: null, region: null } };
const gemini = (async () => { calls++; return new Response(JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(reading) }] }] })); }) as typeof fetch;
before(async () => { server = createServer((q, s) => void answer(q, s, site)); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); port = (server.address() as AddressInfo).port; });
after(() => server.close());

const head = (w: number, h: number) => { const b = Buffer.alloc(60); b.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b.toString("base64"); };
const good = { image: head(200, 100), width: 200, height: 100, question: "Which is highest?", adult: true };
/** Plain requests, because fetch will not send a made-up origin. */
const ask = (method: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; body: any }>((ok, no) => {
  const q = request({ port, host: "127.0.0.1", method, headers: { host: "paper.example", origin: "https://paper.example", "content-type": "application/json", "x-vercel-ip-country": "US", ...headers } }, (s) => {
    let text = ""; s.on("data", (d) => { text += d; }); s.on("end", () => ok({ status: s.statusCode!, body: JSON.parse(text) }));
  });
  q.on("error", no); q.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
});
const models = (day = 20, minute = 5): Model[] => ["one", "two", "three", "four", "five"].map((name) => ({ name, thinking: "low", day, minute }));
const hosted = (send: typeof fetch = gemini, quota = new Quota(models())) => { site = { key: "k", hosted: true, send, quota }; calls = 0; };

test("countries the free tier may not serve are closed, and so is an unknown one", () => {
  for (const c of ["DE", "GB", "CH", "NO", "IS", "LI", "RE", "XX", "", undefined, ["US"], "us"]) assert.equal(isOpenTo(c), false, String(c));
  for (const c of ["US", "CA", "PK", "IN", "AU"]) assert.equal(isOpenTo(c), true, c);
});
test("a visitor in an open country can read a figure", async () => {
  hosted();
  assert.deepEqual((await ask("GET")).body, { ready: true });
  const r = await ask("POST", good);
  assert.equal(r.status, 200); assert.equal(r.body.plot.x2, 200); assert.equal(calls, 1);
});
test("nothing reaches the AI from a closed country, another site, a minor or a bad request", async () => {
  hosted();
  assert.deepEqual((await ask("GET", undefined, { "x-vercel-ip-country": "FR" })).body, { ready: false, reason: "place" });
  assert.equal((await ask("POST", good, { "x-vercel-ip-country": "FR" })).status, 451);
  assert.equal((await ask("POST", good, { origin: "https://other.example" })).status, 403);
  assert.equal((await ask("POST", good, { origin: "http://paper.example" })).status, 403);
  assert.equal((await ask("POST", { ...good, adult: undefined })).status, 403);
  assert.equal((await ask("POST", "{")).status, 400);
  assert.equal((await ask("POST", { ...good, image: "x".repeat(MAX_BODY) })).status, 413);
  assert.equal((await ask("PUT", good)).status, 403);
  assert.equal((await ask("POST", { ...good, image: head(200, 180) })).status, 400); // a different shape
  assert.equal((await ask("POST", { ...good, image: head(4000, 2000) })).status, 400);
  assert.equal((await ask("POST", { ...good, image: "iVBORw0KGgoAAAA" })).status, 400);
  assert.equal(calls, 0);
});
test("without a key the site says reading is off", async () => {
  site = { hosted: true, quota: new Quota(models()) };
  assert.deepEqual((await ask("GET")).body, { ready: false, reason: "off" });
  assert.equal((await ask("POST", good)).status, 503);
});

const refuse = (status: number, error: object = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const asked: string[] = [];
/** A stand-in for Gemini that answers from a script and notes which model was asked. */
const scripted = (f: (model: string, n: number) => Response | Promise<Response>) => { asked.length = 0; return (async (_: unknown, init: RequestInit) => { const { model } = JSON.parse(init.body as string); asked.push(model); return f(model, asked.length); }) as typeof fetch; };
const fine = () => gemini("") as Promise<Response>;

test("one upload asks one model, and never more than three", async () => {
  hosted(scripted(fine));
  assert.equal((await ask("POST", good)).status, 200);
  assert.deepEqual(asked, ["one"]);
  hosted(scripted(() => refuse(503)));
  const r = await ask("POST", good);
  assert.equal(r.status, 503); assert.match(r.body.error, /busy/);
  assert.deepEqual(asked, ["one", "two", "three"]);
});
test("a model whose day is used up is not asked again", async () => {
  hosted(scripted((m) => m === "one" ? refuse(429, { details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] }) : fine()));
  assert.equal((await ask("POST", good)).status, 200);
  assert.equal((await ask("POST", { ...good, question: "Another?" })).status, 200);
  assert.deepEqual(asked, ["one", "two", "two"]);
});
test("Retry-After is respected", async () => {
  let now = Date.now();
  hosted(scripted((m, n) => n === 1 ? refuse(429, {}, { "retry-after": "50" }) : fine()), new Quota(models(), undefined, () => now));
  await ask("POST", good);
  now += 45_000; await ask("POST", { ...good, question: "b" });
  now += 10_000; await ask("POST", { ...good, question: "c" });
  assert.deepEqual(asked, ["one", "two", "two", "one"]);
});
test("a reading that breaks the rules is not passed on", async () => {
  hosted(scripted((m) => m === "one" ? new Response(JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({ ...reading, plot_box_2d: [0, 0, 9000] }) }] }] })) : fine()));
  assert.equal((await ask("POST", good)).status, 200);
  assert.deepEqual(asked, ["one", "two"]);
});
test("a wrong key is reported at once and no other model is tried", async () => {
  hosted(scripted(() => refuse(403)));
  assert.equal((await ask("POST", good)).status, 502);
  assert.equal(asked.length, 1);
});
test("when the day is used up, the page is told before anyone uploads", async () => {
  hosted(scripted(fine), new Quota(models(4), undefined)); // alone, a copy keeps to half: 2 for each model
  for (let i = 0; i < 10; i++) assert.equal((await ask("POST", { ...good, question: `q${i}` })).status, 200);
  assert.deepEqual((await ask("GET")).body, { ready: false, reason: "spent" });
  const r = await ask("POST", good);
  assert.equal(r.status, 429); assert.match(r.body.error, /midnight Pacific/);
  assert.equal(asked.length, 10);
});
test("the same request twice at once asks the AI once, but only for one visitor", async () => {
  const slow = scripted(async () => { await new Promise((ok) => setTimeout(ok, 80)); return fine(); });
  hosted(slow);
  const same = await Promise.all([1, 2, 3].map(() => ask("POST", good, { "x-real-ip": "192.0.2.1" })));
  assert.deepEqual(same.map((r) => r.status), [200, 200, 200]);
  assert.equal(asked.length, 1);
  await Promise.all(["192.0.2.1", "192.0.2.2"].map((ip) => ask("POST", good, { "x-real-ip": ip })));
  assert.equal(asked.length, 3);
});
test("no more than six figures are read at once", async () => {
  hosted(scripted(async () => { await new Promise((ok) => setTimeout(ok, 120)); return fine(); }));
  const all = await Promise.all(Array.from({ length: 9 }, (_, i) => ask("POST", { ...good, question: `n${i}` })));
  assert.equal(all.filter((r) => r.status === 200).length, 6);
  assert.equal(asked.length, 6);
});
test("a new question about a known figure goes out without a picture", async () => {
  let sent = "";
  hosted((async (_: unknown, init: RequestInit) => { sent = init.body as string; return new Response(JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(reading.asks) }] }] })); }) as typeof fetch);
  const names = { kind: "line", key: ["A", "B"], categories: ["1", "2"] };
  const r = await ask("POST", { names, question: "Which is highest?", adult: true });
  assert.deepEqual(r.body, { asks: reading.asks });
  assert.ok(!sent.includes('"image"'));
  assert.equal((await ask("POST", { names: { ...names, kind: "map" }, question: "q", adult: true })).status, 400);
  assert.equal((await ask("POST", { names: { ...names, key: [1, 2] }, question: "q", adult: true })).status, 400);
});
test("a second reading goes to a stronger model, not to the quick one", async () => {
  const some = models(); some[0].light = true;
  hosted(scripted(fine), new Quota(some));
  await ask("POST", good); await ask("POST", { ...good, again: true });
  assert.deepEqual(asked, ["one", "two"]);
});
