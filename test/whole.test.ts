import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { look, readPaper, type Words } from "../src/engine/paper.ts";
import { repair, repairAndRetest } from "../src/engine/repair.ts";
import { examine, readFigure } from "../src/engine/twin.ts";
import type { FigureSpec, Raster } from "../src/engine/types.ts";

// Pages drawn here from scratch: 595 by 842 points at 1.5 pixels a point, as the app draws them.
const S = 1.5, W = Math.round(595 * S), H = Math.round(842 * S);
const page = (words: [string, number, number][], paint: (box: (x: number, y: number, w: number, h: number, c: number[]) => void) => void = () => {}) => {
  const image: Raster = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
  paint((x, y, w, h, c) => { for (let j = Math.round(y * S); j < (y + h) * S; j++) for (let i = Math.round(x * S); i < (x + w) * S; i++) image.data.set([...c, 255], (j * W + i) * 4); });
  return { width: 595, height: 842, image, words: words.map(([text, x, y]): Words => ({ text, x, y, w: text.length * 5.5, h: 11, turned: 0 })) };
};
const BLUE = [40, 90, 200], RED = [205, 60, 50], GREEN = [60, 150, 70], INK = [0, 0, 0];
const bars = (box: (x: number, y: number, w: number, h: number, c: number[]) => void) => {
  box(150, 180, 1, 200, INK); box(150, 380, 280, 1, INK);
  [BLUE, RED, GREEN].forEach((c, i) => { box(170 + i * 80, 380 - 60 - i * 40, 50, 60 + i * 40, c); box(170 + i * 90, 410, 14, 10, c); });
};
const chart: [string, number, number][] = [["Figure 1", 270, 160], ["Coal", 190, 419], ["Gas", 280, 419], ["Wind", 370, 419]];
const read = (...pages: ReturnType<typeof page>[]) => readPaper(pages.map((p, i) => look(p, i)));

test("a colour figure is found and matched to the question that names it", () => {
  const p = read(page([...chart, ["0 1 . 1", 50, 470], ["Using Figure 1, which source gives the most energy?", 105, 470], ["[1 mark]", 480, 490]], bars));
  assert.equal(p.figures.length, 1);
  const [x, y, w, h] = p.figures[0].box;
  assert.ok(x <= 150 && y <= 200 && x + w >= 400 && y + h >= 420, `box ${p.figures[0].box}`);
  assert.equal(p.questions.length, 1);
  assert.deepEqual([p.questions[0].number, p.questions[0].marks, p.questions[0].figures], ["01.1", 1, [0]]);
  assert.match(p.questions[0].text, /which source gives the most energy\?$/);
});
test("a question about a figure on another page is matched by its name", () => {
  const p = read(page(chart, bars), page([["0 1 . 1", 50, 100], ["Using Figure 1, which source gives the most energy?", 105, 100], ["[1 mark]", 480, 120]]));
  assert.deepEqual(p.questions.map((q) => [q.page, q.figures]), [[1, [0]]]);
});
test("a question that stands alone is not tied to the figure above it", () => {
  const p = read(page([["Study Figure 1, a chart about energy.", 105, 130], ...chart, ["0 1 . 1", 50, 470], ["Which source gives the most energy?", 105, 470], ["[1 mark]", 480, 490], ["0 1 . 2", 50, 540], ["Suggest one reason for using less coal.", 105, 540], ["[1 mark]", 480, 560]], bars));
  assert.deepEqual(p.questions.map((q) => q.figures), [[0], []]);
});
test("a page without colour has no figures", () => {
  const p = read(page([["0 1 . 1", 50, 100], ["Define osmosis.", 105, 100], ["[1 mark]", 480, 120]], (box) => { box(150, 200, 250, 2, INK); box(150, 200, 2, 150, INK); }));
  assert.equal(p.figures.length, 0);
});

// A map with more clashing colours than the first repair had patterns, one of them black.
const map = (): { im: Raster; spec: FigureSpec } => {
  const im: Raster = { width: 900, height: 700, data: new Uint8ClampedArray(900 * 700 * 4).fill(255) };
  const box = (x: number, y: number, w: number, h: number, c: number[]) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) im.data.set([...c, 255], (j * 900 + i) * 4); };
  const colours: [string, number[]][] = [["Farm", [226, 160, 110]], ["Forest", [134, 200, 136]], ["Town", [30, 30, 30]], ["Heath", [240, 150, 170]], ["Marsh", [150, 190, 200]], ["Beach", [205, 175, 60]], ["Lake", [140, 180, 250]]];
  colours.forEach(([, c], i) => { const x = 30 + (i % 4) * 210, y = 30 + Math.floor(i / 4) * 210; box(x, y, 200, 200, INK); box(x + 2, y + 2, 196, 196, c); box(30 + i * 120, 600, 60, 40, INK); box(32 + i * 120, 602, 56, 36, c); });
  return { im, spec: { kind: "map", plot: [20, 20, 860, 440], series: colours.map(([label], i) => ({ label, swatch: [26 + i * 120, 596, 68, 48] })), points: [{ label: "the camp", x: 130, y: 130 }], question: { text: "What is at the camp?", op: { type: "seriesAt", point: "the camp" } } } as unknown as FigureSpec };
};
test("a repair does not take its own pattern for a key colour", () => {
  const { im, spec } = map(), r = repairAndRetest(im, spec, ["color", "gray", "protan", "deutan", "tritan"]);
  assert.notEqual(examine(im, spec, "gray").verdict, "safe");
  assert.deepEqual([r.passed, r.unmarked, r.results.map((x) => x.verdict)], [true, [], ["safe", "safe", "safe", "safe", "safe"]]);
  const before = readFigure(im, spec), after = readFigure(repair(im, spec).image, spec, 4, before.swatches);
  before.measured.pixels.forEach((n, i) => assert.ok(Math.abs(n - after.measured.pixels[i]) < n * 0.1, `${spec.series[i].label} ${n} ${after.measured.pixels[i]}`));
});
test("the outline of a key square is not taken for a visible difference", () => {
  // The same two grays, with one outline falling between pixels, as it does when a PDF is enlarged.
  const { im, spec } = map();
  for (let y = 600; y < 640; y++) { im.data.set([128, 128, 128, 255], (y * 900 + 150) * 4); im.data.set([82, 115, 83, 255], (y * 900 + 151) * 4); }
  assert.equal(examine(im, spec, "gray").verdict, "broken");
});
test("our sample paper has a saved reading for every question it can check", () => {
  const saved = JSON.parse(readFileSync(new URL("../src/app/sample/readings.json", import.meta.url), "utf8"));
  assert.deepEqual(saved.map((s: any) => s.number), ["01.1", "02.1", "02.2", "03.1", "04.1", "05.1", "06.1"]);
});
