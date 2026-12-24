import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fromReading, gaps, toSpec } from "../src/engine/locate.ts";
import { examine } from "../src/engine/twin.ts";
import type { Box, FigureSpec, Raster } from "../src/engine/types.ts";
import { checkRequest, findKey, readFigureWithAI, ReaderError } from "../src/server/reader.ts";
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

const png = "iVBORw0KGgoAAAANSUhEUgAA", ask = { image: png, width: 760, height: 560, question: "Which is higher?" };
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
test("the server refuses anything that is not a figure and a question", () => {
  assert.equal(checkRequest(ask).question, "Which is higher?");
  for (const bad of [null, {}, { ...ask, image: "PHN2Zz4=" }, { ...ask, width: 9000 }, { ...ask, height: 1.5 }, { ...ask, question: "  " }, { ...ask, question: "x".repeat(1001) }]) assert.throws(() => checkRequest(bad), ReaderError);
});
const said = (text: string, status = "completed") => ({ status, steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text }] }] });
test("the request keeps the key in a header, is not stored, and never asks for an answer", async () => {
  let sent: any;
  const words = JSON.stringify({ kind: "line", plot_box_2d: [100, 200, 900, 800], ticks: [{ value: 5, point: [500, 100] }], key: [{ label: "A", box_2d: "?" }] });
  const value = await readFigureWithAI(ask, "test-key", (async (url: string, init: any) => { sent = { url, ...init }; return new Response(JSON.stringify(said(words))); }) as never) as any;
  assert.deepEqual(value.plot, { x1: 152, y1: 56, x2: 608, y2: 504 });
  assert.deepEqual(value.ticks, [{ value: 5, x: 76, y: 280 }]);
  assert.equal(fromReading(value, page, "Q").draft.series.length, 0);
  assert.equal(sent.headers["x-goog-api-key"], "test-key");
  assert.ok(!sent.body.includes("test-key") && !sent.url.includes("test-key"));
  const body = JSON.parse(sent.body);
  assert.equal(body.store, false);
  assert.ok(!Object.keys(body.response_format.schema.properties).some((f) => /answer|verdict|safe|broken/.test(f)));
});
test("a used-up model hands over to the next one", async () => {
  const tried: string[] = [], log = console.error;
  console.error = () => {};
  try {
    await readFigureWithAI(ask, "k", (async (_: string, init: any) => { tried.push(JSON.parse(init.body).model); return tried.length === 1 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify(said("{}"))); }) as never);
  } finally { console.error = log; }
  assert.equal(new Set(tried).size, 2);
});
test("failures from the AI service become plain messages that do not leak details", async () => {
  const secret = { error: { message: "internal detail" } }, log = console.error;
  console.error = () => {};
  try {
    for (const [status, body, part] of [[400, { error: { message: "API key not valid. internal detail" } }, "did not accept the API key"], [403, secret, "did not accept the API key"], [429, secret, "free AI allowance"], [503, secret, "busy"], [400, secret, "rejected"],
      [200, said("{\"kind\"", "incomplete"), "incomplete"], [200, said("{", "completed"), "incomplete"], [200, { status: "failed" }, "incomplete"], [200, null, "incomplete"]] as const) {
      await assert.rejects(readFigureWithAI(ask, "k", reply(status, body)), (e: Error) => e instanceof ReaderError && e.message.includes(part) && !e.message.includes("internal detail"));
    }
    await assert.rejects(readFigureWithAI(ask, "k", (async () => { throw new TypeError("fetch failed"); }) as never), /could not be reached/);
  } finally { console.error = log; }
});
test("the key comes from the .env file", () => {
  const file = join(mkdtempSync(join(process.env.TEST_TMP ?? tmpdir(), "key-")), ".env");
  writeFileSync(file, "# note\nGEMINI_API_KEY=\"abc\"\n");
  assert.equal(findKey(file), "abc");
});
