import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CONDITIONS, deltaE00, type Condition } from "../src/engine/color.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { applyCondition, examine } from "../src/engine/twin.ts";
import type { Answer, FigureSpec, Verdict } from "../src/engine/types.ts";
import { readPng, strip, writePng } from "./png.ts";

const dir = new URL("../fixtures/gate1/", import.meta.url).pathname.replace(/^\/(\w:)/, "$1").replaceAll("%20", " ");
const show = process.env.SHOW_DIR;
if (show) mkdirSync(show, { recursive: true });
const say = (a?: Answer) => (!a ? "-" : a.kind === "number" ? a.value.toFixed(1) : a.text);

test("CIEDE2000 matches published reference pairs (Sharma et al.)", () => {
  const cases: [number[], number[], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, want] of cases) assert.ok(Math.abs(deltaE00(a as never, b as never) - want) < 1e-3, `${a} vs ${b}`);
});

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const spec = JSON.parse(readFileSync(dir + file, "utf8")) as FigureSpec & { name: string; expect: Partial<Record<Condition, Verdict>> };
  test(spec.name, () => {
    const im = readPng(`${dir}${spec.name}.png`);
    const line: string[] = [];
    let failed = "";
    for (const [condition, want] of Object.entries(spec.expect) as [Condition, Verdict][]) {
      const got = examine(im, spec, condition);
      line.push(`${condition}=${got.verdict}/${got.reason} answer=${say(got.answer)} twin=${say(got.twin?.answer)} dE=${got.twin?.deltaE.toFixed(1) ?? "-"} visible=${got.twin?.visible.toFixed(2) ?? "-"}`);
      if (got.verdict !== want) failed ||= `${condition}: wanted ${want}, got ${got.verdict} (${got.detail})`;
      if (condition === "gray" && got.twin) {
        const fixed = repairAndRetest(im, spec, ["color", "gray", "protan", "deutan", "tritan"]);
        line.push(`repair passed=${fixed.passed} kept=${fixed.answerKept} [${fixed.results.map((r) => `${r.condition}:${r.verdict}`).join(" ")}]`);
        if (show) {
          const gray = CONDITIONS.gray[0];
          writePng(`${show}/${spec.name}.png`, strip([im, got.twin.image, applyCondition(im, gray), applyCondition(got.twin.image, gray), applyCondition(fixed.image, gray), fixed.image]));
        }
        if (!fixed.passed) failed ||= `repair did not pass: ${JSON.stringify(fixed.results.filter((r) => r.verdict !== "safe").map((r) => [r.condition, r.detail]))} ${say(fixed.before)} -> ${say(fixed.after)}`;
      }
    }
    console.log(`${spec.name}\n   ${line.join("\n   ")}`);
    assert.equal(failed, "");
  });
}
