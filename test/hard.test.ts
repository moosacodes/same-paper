import { lightFall } from "../src/engine/light.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { deltaE76, toLab } from "../src/engine/color.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { examine } from "../src/engine/twin.ts";
import type { Raster } from "../src/engine/types.ts";
import { readPng } from "./png.ts";

const at = (p: string) => fileURLToPath(new URL(`../fixtures/${p}`, import.meta.url));
const load = (p: string) => ({ spec: JSON.parse(readFileSync(at(`${p}.json`), "utf8")), im: readPng(at(`${p}.png`)) });

for (const f of readdirSync(at("hard")).filter((f) => f.endsWith(".json"))) {
  const name = f.slice(0, -5);
  test(name, () => {
    const { spec, im } = load(`hard/${name}`);
    const got = examine(im, spec, "gray");
    assert.equal(got.verdict, spec.expect.gray, `${got.reason}: ${got.detail} dE=${got.twin?.deltaE}`);
    if (got.twin) {
      const r = repairAndRetest(im, spec, ["color", "gray", "protan", "deutan", "tritan"]);
      assert.ok(r.passed, `repair: kept=${r.answerKept} ${r.results.map((x) => `${x.condition}:${x.verdict}/${x.reason}`)}`);
    }
  });
}

test("the twin is a real paper: it matches one drawn from scratch with the data exchanged", () => {
  const { spec, im } = load("gate1/01-lines-which"), other = load("hard/l-other-paper");
  const { twin } = examine(im, spec, "gray");
  const differs = (a: Raster, b: Raster) => {
    let n = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      if (deltaE76(toLab(a.data[i], a.data[i + 1], a.data[i + 2]), toLab(b.data[i], b.data[i + 1], b.data[i + 2])) > 5) n++;
    }
    return n;
  };
  assert.ok(differs(im, twin!.image) > 100, "the twin differs from the original");
  const left = differs(twin!.image, other.im);
  assert.ok(left <= 30, `${left} pixels differ; only the drawing order where the lines cross may`);
  assert.deepEqual(twin!.answer, examine(other.im, other.spec, "gray").answer);
});

test("a photo lit from one side is never called fine", () => {
  const paper = JSON.parse(readFileSync(fileURLToPath(new URL("../src/app/figures/paper.json", import.meta.url)), "utf8"));
  for (const q of paper.questions) {
    const im = readPng(fileURLToPath(new URL(`../src/app/figures/${q.figure}.png`, import.meta.url)));
    assert.ok(lightFall(im) < 0.02, `${q.figure} is evenly lit`);
    const lit = { ...im, data: new Uint8ClampedArray(im.data) };
    for (let i = 0; i < lit.data.length; i++) if (i % 4 < 3) lit.data[i] *= 1 - 0.3 * ((i >> 2) % im.width) / im.width;
    const got = examine(lit, { ...paper.figures[q.figure], question: { text: q.text, op: q.op } }, "gray");
    assert.ok(got.verdict !== "safe" || got.reason === "legend-not-needed", `${q.number}: ${got.verdict}/${got.reason}`);
  }
});
