import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { answer, isOpenTo, type Site } from "../src/server/api.ts";
import { MAX_BODY } from "../src/server/reader.ts";

let server: Server, port = 0, site: Site, calls = 0;
const reading = { problem: null, title: "t", kind: "line", plot_box_2d: [0, 0, 1000, 1000], key: [], categories: [], ticks: [], points: [], regions: [], unit: "", asks: {} };
const gemini = (async () => { calls++; return new Response(JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(reading) }] }] })); }) as typeof fetch;
before(async () => { server = createServer((q, s) => void answer(q, s, site)); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); port = (server.address() as AddressInfo).port; });
after(() => server.close());

const good = { image: "iVBORw0KGgoAAAA", width: 200, height: 100, question: "Which is highest?", adult: true };
/** Plain requests, because fetch will not send a made-up origin. */
const ask = (method: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; body: any }>((ok, no) => {
  const q = request({ port, host: "127.0.0.1", method, headers: { host: "paper.example", origin: "https://paper.example", "content-type": "application/json", "x-vercel-ip-country": "US", ...headers } }, (s) => {
    let text = ""; s.on("data", (d) => { text += d; }); s.on("end", () => ok({ status: s.statusCode!, body: JSON.parse(text) }));
  });
  q.on("error", no); q.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
});
const hosted = () => { site = { key: "k", hosted: true, send: gemini }; calls = 0; };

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
  assert.equal(calls, 0);
});
test("without a key the site says reading is off", async () => {
  site = { hosted: true };
  assert.deepEqual((await ask("GET")).body, { ready: false, reason: "off" });
  assert.equal((await ask("POST", good)).status, 503);
});
