import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Condition } from "../src/engine/color.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { examine } from "../src/engine/twin.ts";
import { readPng } from "./png.ts";

// What the app must show on its own sample paper. The answers are the data the figures were drawn from.
const at = (f: string) => fileURLToPath(new URL(`../src/app/figures/${f}`, import.meta.url));
const paper = JSON.parse(readFileSync(at("paper.json"), "utf8"));
const all: Condition[] = ["color", "gray", "protan", "deutan", "tritan"];
const want: Record<string, [string, string, string | number, boolean?]> = {
  "01.1": ["broken", "indistinguishable", "Ostra", true],
  "02.1": ["broken", "indistinguishable", "Enzyme Q", true],
  "02.2": ["safe", "legend-not-needed", 46],
  "03.1": ["broken", "indistinguishable", "Appliances", true],
  "04.1": ["uncertain", "close", "Shrinking", true],
  "05.1": ["safe", "still-distinct", "Runner"],
  "06.1": ["uncertain", "close", "Wind", false],
};
for (const q of paper.questions) test(`${q.number} ${q.short}`, () => {
  const im = readPng(at(`${q.figure}.png`)), spec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } };
  const [verdict, reason, answer, repairs] = want[q.number];
  const rs = all.map((c) => examine(im, spec, c));
  console.log(q.number, rs.map((r) => `${r.condition}:${r.verdict}/${r.reason}${r.twin ? ` ${JSON.stringify(r.twin.answer)} ${r.twin.pair} ${r.twin.deltaE.toFixed(1)}` : ""}`).join("\n     "));
  const fixed = repairs === undefined ? undefined : repairAndRetest(im, spec, all);
  if (fixed) console.log("     repair", fixed.passed, fixed.unmarked, fixed.results.map((r) => r.verdict).join(" "));
  const got = rs[1].answer!;
  if (typeof answer === "number") assert.ok(got.kind === "number" && Math.abs(got.value - answer) < 1);
  else assert.equal(got.kind !== "number" && got.text, answer);
  assert.deepEqual([rs[0].verdict, rs[1].verdict, rs[1].reason], ["safe", verdict, reason]);
  if (fixed) assert.equal(fixed.passed, repairs);
});
