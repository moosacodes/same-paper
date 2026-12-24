import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fromReading, gaps, toSpec } from "../src/engine/locate.ts";
import { examine } from "../src/engine/twin.ts";
import type { Box, FigureSpec, Raster } from "../src/engine/types.ts";
import { Quota } from "../src/server/quota.ts";
import { checkRequest, findKey, MODELS, readFigureWithAI, ReaderError } from "../src/server/reader.ts";
import { readPng } from "./png.ts";

// Stands in for the AI: the true positions of our own figures, moved by up to `slip` pixels.
// This shows that imprecise positions are survivable. It says nothing about how well a model reads.
const at = (f: string) => fileURLToPath(new URL(`../src/app/figures/${f}`, import.meta.url));
const paper = JSON.parse(readFileSync(at("paper.json"), "utf8"));
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
export function pretend(spec: FigureSpec & { title: string }, slip: number, seed: number) {
  const next = random(seed), off = (v: number) => v + (next() * 2 - 1) * slip;
  const box = ([x, y, w, h]: Box, by = 0) => ({ x1: off(x + by), y1: off(y + by), x2: off(x + w - by), y2: off(y + h - by) });
  const ticks: { value: number; y: number }[] = [], a = spec.axis;
  if (a) for (let i = 0; i <= 5; i++) ticks.push({ value: a.v0 + (a.v1 - a.v0) * i / 5, y: off(a.y0 + (a.y1 - a.y0) * i / 5) });
  const o = spec.question.op as any;
  return {
    problem: null, title: spec.title, kind: spec.kind, plot: box(spec.plot), unit: "",
    key: spec.series.map((s) => ({ label: s.label, box: box(s.swatch, 4), also_labelled_on_figure: false })),
    categories: (spec.categories ?? []).map((c) => ({ label: c.label, x: off(c.x), width: c.w ?? 0 })), ticks,
    points: (spec.points ?? []).map((p) => ({ label: p.label, x: off(p.x), y: off(p.y) })),
    regions: (spec.regions ?? []).map((r) => ({ label: r.label, boxes: r.boxes.map((b) => box(b)) })),
    asks: { type: o.type, entry: o.series ?? o.a ?? null, second_entry: o.b ?? null, at: o.at ?? o.from ?? null, to: o.to ?? null, point: o.point ?? null, region: o.region ?? null },
  };
}

for (const slip of [0, 3, 6]) for (const q of paper.questions) test(`${q.number} survives positions ${slip} pixels off`, () => {
  const im = readPng(at(`${q.figure}.png`)), spec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } };
  const truth = examine(im, spec, "gray"), failures: string[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    const { draft } = fromReading(pretend(spec, slip, seed), im, q.text);
    assert.deepEqual(gaps(draft), []);
    const got = examine(im, toSpec(im, draft), "gray"), a = got.answer, b = truth.answer;
    const same = a?.kind === "number" && b?.kind === "number" ? Math.abs(a.value - b.value) < 1 : JSON.stringify(a) === JSON.stringify(b);
    if (got.verdict !== truth.verdict || got.reason !== truth.reason || !same) failures.push(`seed ${seed}: ${got.verdict}/${got.reason} ${JSON.stringify(a)} ${got.detail}`);
  }
  assert.deepEqual(failures, [], `expected ${truth.verdict}/${truth.reason} ${JSON.stringify(truth.answer)}`);
});

const page: Raster = { width: 200, height: 100, data: new Uint8ClampedArray(80000).fill(255) };
test("a nonsense reading becomes an empty draft, not a crash", () => {
  for (const raw of [null, 7, "x", [], {}, { kind: "constructor", key: 4, plot: { x1: "a" }, asks: 3 }, { kind: "line", key: [null, { label: 3, box: { x1: NaN } }], ticks: [{ value: "1", y: 5 }], categories: [{ label: "a", x: Infinity }], asks: { type: "toString" } }]) {
    const { draft } = fromReading(raw, page, "Q");
    assert.equal(draft.series.length, 0);
    assert.equal(draft.ask.type, "");
    assert.ok(gaps(draft).length > 0);
  }
});
test("positions off the image are pulled back, and names must match the key", () => {
  const { draft } = fromReading({ kind: "map", key: [{ label: " Rice ", box: { x1: 900, y1: 30, x2: 100, y2: -5 } }, { label: "Maize", box: { x1: 10, y1: 10, x2: 20, y2: 20 } }], points: [{ label: "A", x: -4, y: 999 }], asks: { type: "present", entry: "rice", region: "Nowhere" } }, page, "Q");
  assert.deepEqual(draft.series[0], { label: "Rice", swatch: [100, 0, 100, 30], directLabel: false });
  assert.deepEqual(draft.points, [{ label: "A", x: 0, y: 99 }]);
  assert.deepEqual([draft.ask.entry, draft.ask.region], ["Rice", ""]);
  assert.ok(gaps(draft).includes("Finish the sentence about what the question asks."));
});
test("an uneven axis is refused", () => {
  const { draft } = fromReading({ kind: "line", ticks: [{ value: 1, y: 90 }, { value: 10, y: 60 }, { value: 100, y: 30 }], asks: { type: "max" } }, page, "Q");
  assert.ok(gaps(draft).some((g) => g.includes("not evenly spaced")));
});

// What a small model really gets wrong: a thin key line missed by several pixels, and one or two axis numbers out of place.
const motion = (change: (r: any) => void) => {
  const q = paper.questions.find((q: any) => q.number === "02.1"), im = readPng(at(`${q.figure}.png`)), spec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } }, r = pretend(spec, 0, 1);
  change(r);
  return { im, spec, draft: fromReading(r, im, q.text).draft };
};
test("key samples that the boxes missed are found again, in the right order", () => {
  const { im, spec, draft } = motion((r) => { r.key.forEach((k: any, i: number) => { k.box.y1 -= 12; k.box.y2 = k.box.y1 + 8; k.box.x1 -= 30 * i; k.box.x2 -= 30 * i; }); });
  draft.series.forEach((s, i) => assert.ok(Math.abs(s.swatch[0] + s.swatch[2] / 2 - spec.series[i].swatch[0] - spec.series[i].swatch[2] / 2) < 6, s.label));
  assert.deepEqual(examine(im, toSpec(im, draft), "gray").answer, examine(im, spec, "gray").answer);
});
test("key samples are left alone when their number does not match the key", () => {
  const { draft } = motion((r) => { r.key.forEach((k: any) => { k.box.y1 -= 14; k.box.y2 = k.box.y1 + 6; }); r.key.push({ label: "Enzyme Z", box: { ...r.key[1].box } }); });
  assert.ok(draft.series.every((s) => s.swatch[1] < 510));
});
test("misplaced axis numbers go back to the gridlines", () => {
  const { spec, draft } = motion((r) => { r.ticks[0].y += 10; r.ticks[4].y -= 14; r.ticks[5].y += 9; }), a = spec.axis;
  for (const t of draft.ticks) assert.ok(Math.abs(t.y - (a.y0 + (t.value - a.v0) * (a.y1 - a.y0) / (a.v1 - a.v0))) < 2, `${t.value} at ${t.y}`);
});
test("key boxes drawn one row too high go back to their own rows", () => {
  const q = paper.questions.find((q: any) => q.number === "01.1"), im = readPng(at(`${q.figure}.png`)), spec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } }, r = pretend(spec, 0, 1);
  for (const k of r.key) { k.box.y1 -= 17; k.box.y2 -= 17; }
  const { draft } = fromReading(r, im, q.text);
  draft.series.forEach((s, i) => assert.ok(Math.abs(s.swatch[1] + s.swatch[3] / 2 - spec.series[i].swatch[1] - spec.series[i].swatch[3] / 2) < 6, s.label));
});
test("axis marks follow the printed labels when their spacing was guessed", () => {
  const { spec, draft } = motion((r) => { r.ticks.forEach((t: any) => { t.y = 60 + (t.y - 60) * 0.8; }); const a = r.categories[0].x; r.categories.forEach((c: any) => { c.x = a + (c.x - a) * 1.06; }); });
  for (const [i, c] of draft.categories.entries()) assert.ok(Math.abs(c.x - spec.categories[i].x) < 4, `${c.label} at ${c.x}, should be ${spec.categories[i].x}`);
  for (const t of draft.ticks) assert.ok(Math.abs(t.y - (spec.axis.y0 + (t.value - spec.axis.v0) * (spec.axis.y1 - spec.axis.y0) / (spec.axis.v1 - spec.axis.v0))) < 3, `${t.value} at ${t.y}`);
});
test("a data box drawn a little too tight is widened, and a wildly placed mark is still reported", () => {
  const tight = motion((r) => { r.plot.x1 += 25; r.plot.x2 -= 25; r.plot.y1 += 20; r.plot.y2 -= 20; });
  assert.deepEqual(gaps(tight.draft), []);
  assert.deepEqual(examine(tight.im, toSpec(tight.im, tight.draft), "gray").verdict, examine(tight.im, tight.spec, "gray").verdict);
  const wild = motion((r) => { r.categories.splice(2); r.categories.at(-1).x = 755; r.plot.x2 = 600; });
  assert.ok(gaps(wild.draft).some((g) => g.includes("outside")), JSON.stringify(gaps(wild.draft)));
});
test("without gridlines, only a clear majority moves a number", () => {
  const read = (ys: number[]) => fromReading({ kind: "line", ticks: ys.map((y, i) => ({ value: i, y })), asks: { type: "max" } }, page, "Q").draft.ticks.map((t) => t.y);
  assert.deepEqual(read([90, 70, 58, 30, 10]), [90, 70, 50, 30, 10]);
  assert.deepEqual(read([90, 70, 60, 40]), [90, 70, 60, 40]);
});

const head = Buffer.alloc(60); head.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1"); head.writeUInt32BE(760, 16); head.writeUInt32BE(560, 20);
const ask = { image: head.toString("base64"), width: 760, height: 560, question: "Which is higher?", again: false }, quota = () => new Quota(MODELS);
const asks = { type: "max", entry: null, second_entry: null, at: null, to: null, point: null, region: null };
const whole = { problem: null, title: "", kind: "line", plot_box_2d: [100, 200, 900, 800], ticks: [{ value: 5, point: [500, 100] }], categories: [], points: [], regions: [], unit: "", asks, key: ["A", "B"].map((label) => ({ label, box_2d: [1, 1, 2, 2], also_labelled_on_figure: false })) };
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
test("the server refuses anything that is not a figure and a question", () => {
  assert.equal(checkRequest(ask).question, "Which is higher?");
  for (const bad of [null, {}, { ...ask, image: "PHN2Zz4=" }, { ...ask, width: 9000 }, { ...ask, height: 1.5 }, { ...ask, question: "  " }, { ...ask, question: "x".repeat(1001) }]) assert.throws(() => checkRequest(bad), ReaderError);
});
const said = (text: string, status = "completed") => ({ status, steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text }] }] });
test("the request keeps the key in a header, is not stored, and never asks for an answer", async () => {
  let sent: any;
  const value = await readFigureWithAI(ask, quota(), "test-key", (async (url: string, init: any) => { sent = { url, ...init }; return new Response(JSON.stringify(said(JSON.stringify(whole)))); }) as never) as any;
  assert.deepEqual(value.plot, { x1: 152, y1: 56, x2: 608, y2: 504 });
  assert.deepEqual(value.ticks, [{ value: 5, x: 76, y: 280 }]);
  assert.equal(sent.headers["x-goog-api-key"], "test-key");
  assert.ok(!sent.body.includes("test-key") && !sent.url.includes("test-key"));
  const body = JSON.parse(sent.body);
  assert.equal(body.store, false);
  assert.ok(!Object.keys(body.response_format.schema.properties).some((f) => /answer|verdict|safe|broken/.test(f)));
});
test("a used-up model hands over to the next one", async () => {
  const tried: string[] = [];
  await readFigureWithAI(ask, quota(), "k", (async (_: string, init: any) => { tried.push(JSON.parse(init.body).model); return tried.length === 1 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify(said(JSON.stringify(whole)))); }) as never);
  assert.equal(new Set(tried).size, 2);
});
test("failures from the AI service become plain messages that do not leak details", async () => {
  const secret = { error: { message: "internal detail" } }, log = console.error;
  console.error = () => {};
  try {
    for (const [status, body, part] of [[400, { error: { message: "API key not valid. internal detail" } }, "did not accept this site’s key"], [403, secret, "did not accept this site’s key"], [429, secret, "busy"], [503, secret, "busy"], [400, secret, "rejected"],
      [200, said("{\"kind\"", "incomplete"), "incomplete"], [200, said("{", "completed"), "incomplete"], [200, { status: "failed" }, "incomplete"], [200, null, "incomplete"]] as const) {
      await assert.rejects(readFigureWithAI(ask, quota(), "k", reply(status, body)), (e: Error) => e instanceof ReaderError && e.message.includes(part) && !e.message.includes("internal detail"));
    }
    await assert.rejects(readFigureWithAI(ask, quota(), "k", (async () => { throw new TypeError("fetch failed"); }) as never), /could not be reached/);
  } finally { console.error = log; }
});
test("the key comes from the .env file", () => {
  const file = join(mkdtempSync(join(process.env.TEST_TMP ?? tmpdir(), "key-")), ".env");
  writeFileSync(file, "# note\nGEMINI_API_KEY=\"abc\"\n");
  assert.equal(findKey(file), "abc");
});
