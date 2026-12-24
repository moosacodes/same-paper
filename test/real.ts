// Runs the engine on real exam figures. The images belong to the exam board, so they are kept outside
// this project: usage: node test/real.ts IMAGE_DIR [OUT_DIR]
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONDITIONS, type Condition } from "../src/engine/color.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { applyCondition, examine, readFigure } from "../src/engine/twin.ts";
import type { Answer } from "../src/engine/types.ts";
import { readPng, strip, writePng } from "./png.ts";

const [images, out] = process.argv.slice(2);
if (!images) throw new Error("usage: node test/real.ts IMAGE_DIR [OUT_DIR]");
if (out) mkdirSync(out, { recursive: true });
const specs = fileURLToPath(new URL("../fixtures/real/", import.meta.url));
const say = (a?: Answer) => (!a ? "-" : a.kind === "number" ? a.value.toFixed(1) : a.text);
const all: Condition[] = ["color", "gray", "protan", "deutan", "tritan"];

for (const f of readdirSync(specs).filter((f) => f.endsWith(".json"))) {
  const spec = JSON.parse(readFileSync(specs + f, "utf8"));
  const im = readPng(`${images}/${spec.name}.png`);
  console.log(`\n${spec.name}: ${spec.question.text}  (predicted in gray: ${spec.predicted})`);
  try {
    console.log("  key colours", readFigure(im, spec).swatches.map((s, i) => `${spec.series[i].label}=${s.color}`).join("  "));
  } catch (e) { console.log("  cannot read:", (e as Error).message); }
  for (const c of all) {
    const r = examine(im, spec, c);
    const pair = r.twin ? r.twin.pair.map((i) => spec.series[i].label).join(" <> ") : "";
    console.log(`  ${c.padEnd(6)} ${r.verdict}/${r.reason} answer=${say(r.answer)} ${r.twin ? `twin=${say(r.twin.answer)} [${pair}] dE=${r.twin.deltaE.toFixed(1)}` : r.detail}`);
    if (c !== "gray" || !r.twin) continue;
    const fixed = repairAndRetest(im, spec, all);
    console.log(`         repair ${fixed.passed ? "passed" : "FAILED"} kept=${fixed.answerKept} unmarked=[${fixed.unmarked}] ${fixed.results.map((x) => `${x.condition}:${x.verdict}/${x.reason}`).join(" ")}`);
    if (out) {
      const g = CONDITIONS.gray[0];
      writePng(`${out}/${spec.name}.png`, strip([im, applyCondition(im, g), applyCondition(r.twin.image, g), applyCondition(fixed.image, g)]));
      writePng(`${out}/${spec.name}-repaired.png`, fixed.image);
    }
  }
}
