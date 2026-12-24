import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Condition } from "../src/engine/color.ts";
import { maskSeries } from "../src/engine/read.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { examine, readFigure } from "../src/engine/twin.ts";
import type { Raster } from "../src/engine/types.ts";
import { readPng, writePng } from "./png.ts";

// Each of these is a mistake the engine made on a real exam paper, redrawn with our own data.
const all: Condition[] = ["color", "gray", "protan", "deutan", "tritan"];
const show = process.env.SHOW_DIR;
const load = (name: string) => {
  const at = (f: string) => fileURLToPath(new URL(`../fixtures/traits/${f}`, import.meta.url));
  return { spec: JSON.parse(readFileSync(at(`${name}.json`), "utf8")), im: readPng(at(`${name}.png`)) };
};
const fix = (name: string, im: Raster, spec: never) => {
  const r = repairAndRetest(im, spec, all);
  if (show) { mkdirSync(show, { recursive: true }); writePng(`${show}/${name}.png`, r.image); }
  return r;
};
const changed = (a: Raster, b: Raster, [x0, y0, w, h]: number[]) => {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const i = (y * a.width + x) * 4;
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 60) n++;
  }
  return n;
};

test("lines told apart by dashes use no colour, and no number is invented for them", () => {
  const { im, spec } = load("dashes");
  for (const c of all) {
    const r = examine(im, spec, c);
    assert.deepEqual([r.verdict, r.reason, r.answer], ["safe", "no-colour-used", undefined]);
  }
});

test("outlined dots are read by their fill, and letters are never redrawn as data", () => {
  const { im, spec } = load("dots");
  assert.deepEqual(examine(im, spec, "color").answer, { kind: "series", text: "North" });
  const r = fix("dots", im, spec as never);
  assert.ok(r.passed, JSON.stringify([r.unmarked, r.answerKept, r.results.map((x) => x.detail)]));
  const redrawn = spec.points.filter((p: { x: number; y: number }) => changed(im, r.image, [p.x - 6, p.y - 7, 12, 14]) > 0);
  assert.deepEqual(redrawn.map((p: { label: string }) => p.label), ["Corby", "Oadby", "Ossett", "Goole", "Ockley"]);
  for (const p of spec.points) {
    assert.equal(changed(im, r.image, [p.x + 8, p.y - 10, 60, 20]), 0, `the name ${p.label} was altered`);
  }
});

test("paper is not mistaken for a pale series", () => {
  const { im, spec } = load("pale");
  const { swatches } = readFigure(im, spec);
  assert.equal(maskSeries(im, spec.plot, swatches)[0][360 * im.width + 320], 0);
  assert.deepEqual(examine(im, spec, "color").answer, { kind: "category", text: "Westland" });
  const r = fix("pale", im, spec as never);
  assert.equal(changed(im, r.image, [292, 40, 74, 340]), 0, "the sea was altered");
  assert.ok(r.passed, JSON.stringify([r.unmarked, r.results.map((x) => x.detail)]));
});

test("a stacked chart in key order is never called broken, and a band too thin to mark fails the repair", () => {
  const { im, spec } = load("thin-band");
  const got = examine(im, spec, "gray");
  assert.equal(got.verdict, "uncertain", got.detail);
  const r = fix("thin-band", im, spec as never);
  assert.equal(r.passed, false, `${r.unmarked}`);
  assert.ok(r.unmarked.includes("Gas"), `${r.unmarked}`);
});
