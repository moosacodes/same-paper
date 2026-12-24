// Scores the engine on a folder of marked real figures, several at a time, and checks every repair
// pixel by pixel. The images belong to the exam board, so they stay outside this project.
// usage: node test/score.ts SPEC_DIR IMAGE_DIR OUT.json [STRIP_DIR]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { CONDITIONS, type Condition } from "../src/engine/color.ts";
import { snapSwatch } from "../src/engine/locate.ts";
import { repairAndRetest } from "../src/engine/repair.ts";
import { applyCondition, examine, readFigure } from "../src/engine/twin.ts";
import type { Answer, FigureSpec, Raster } from "../src/engine/types.ts";
import { readPng, strip, writePng } from "./png.ts";

const all: Condition[] = ["color", "gray", "protan", "deutan", "tritan"];
const say = (a?: Answer) => (!a ? undefined : a.kind === "number" ? a.value : a.text);

/** What the repair did to the data: every value read again, and every changed pixel accounted for. */
export function proof(im: Raster, spec: FigureSpec, fixed: Raster) {
  const old = readFigure(im, spec), now = readFigure(fixed, spec, spec.kind === "line" ? 0 : 4);
  let values = 0, moved = 0, worst = 0;
  old.measured.values.forEach((row, s) => row.forEach((v, c) => {
    if (Number.isNaN(v)) return;
    values++;
    const off = Math.abs(v - (now.measured.values[s]?.[c] ?? NaN)) / old.measured.tolerance;
    if (!(off <= 1.5)) moved++;
    if (Number.isFinite(off)) worst = Math.max(worst, off);
  }));
  for (const [place, s] of old.measured.at) { values++; if (now.measured.at.get(place) !== s) moved++; }
  // Pixels may change on or right beside a coloured mark, or inside a key entry. Nowhere else.
  const W = im.width, allowed = new Uint8Array(W * im.height), R = 12;
  const allow = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.max(0, y0); y <= Math.min(im.height - 1, y1); y++) allowed.fill(1, y * W + Math.max(0, x0), y * W + Math.min(W - 1, x1) + 1);
  };
  for (const m of old.measured.masks) for (let p = 0; p < m.length; p++) if (m[p]) allow(p % W - R, Math.floor(p / W) - R, p % W + R, Math.floor(p / W) + R);
  for (const s of old.swatches) allow(s.bounds[0] - 3, s.bounds[1] - 3, s.bounds[0] + s.bounds[2] + 3, s.bounds[1] + s.bounds[3] + 3);
  let changed = 0, stray = 0;
  for (let p = 0; p < allowed.length; p++) {
    if ([0, 1, 2].every((c) => im.data[p * 4 + c] === fixed.data[p * 4 + c])) continue;
    changed++;
    if (!allowed[p]) stray++;
  }
  return { values, moved, worst: +worst.toFixed(2), changed: +(changed / allowed.length).toFixed(4), stray };
}

function score(file: string, images: string, out?: string) {
  const spec = JSON.parse(readFileSync(file, "utf8"));
  const im = readPng(`${images}/${spec.image ?? spec.name}.png`);
  // The app fits every key box to the ink before the engine sees it, so the test does too.
  spec.series = spec.series.map((x: FigureSpec["series"][number]) => ({ ...x, swatch: snapSwatch(im, x.swatch) }));
  const row: Record<string, unknown> = { name: spec.name, kind: spec.kind, question: spec.question_kind, predicted: spec.predicted };
  row.keys = spec.series.length;
  for (const c of all) {
    const r = examine(im, spec, c);
    row[c] = { verdict: r.verdict, reason: r.reason, answer: say(r.answer), detail: r.detail,
      ...(r.twin && { twin: say(r.twin.answer), pair: r.twin.pair.map((i) => spec.series[i].label), dE: +r.twin.deltaE.toFixed(1) }) };
    if (c === "gray" && r.twin && out) {
      const g = CONDITIONS.gray[0];
      writePng(`${out}/${spec.name}.png`, strip([im, applyCondition(im, g), applyCondition(r.twin.image, g)]));
    }
  }
  // Repair is only offered when some condition is not safe, so it is only scored there.
  const states = all.map((c) => row[c] as { verdict: string; reason: string });
  if (states[0].verdict === "safe" && states.some((s) => s.verdict !== "safe")) {
    const f = repairAndRetest(im, spec, all);
    row.repair = { passed: f.passed, answerKept: f.answerKept, unmarked: f.unmarked, after: Object.fromEntries(f.results.map((r) => [r.condition, `${r.verdict}/${r.reason}`])), ...proof(im, spec, f.image) };
    if (out) writePng(`${out}/${spec.name}-repaired.png`, strip([f.image, applyCondition(f.image, CONDITIONS.gray[0])]));
  }
  return row;
}

if (!isMainThread) {
  const { images, out } = workerData;
  parentPort!.on("message", (file: string) => {
    try { parentPort!.postMessage(score(file, images, out)); } catch (e) { parentPort!.postMessage({ name: file.split(/[\\/]/).pop()!.replace(".json", ""), error: (e as Error).message }); }
  });
} else if (process.argv[1]?.endsWith("score.ts")) {
  const [specs, images, json, out] = process.argv.slice(2);
  if (!json) throw new Error("usage: node test/score.ts SPEC_DIR IMAGE_DIR OUT.json [STRIP_DIR]");
  if (out) mkdirSync(out, { recursive: true });
  const queue = readdirSync(specs).filter((f) => f.endsWith(".json")).map((f) => `${specs}/${f}`);
  const rows: Record<string, unknown>[] = [];
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, () => new Promise<void>((done) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { images, out } });
    const next = () => { const f = queue.shift(); if (f) w.postMessage(f); else { w.terminate(); done(); } };
    w.on("message", (r) => { rows.push(r); next(); });
    next();
  })));
  const truth = JSON.parse(readFileSync(`${specs}-answers.json`, "utf8")); // read by hand from the colour page
  for (const r of rows as any[]) if (r.color?.answer !== undefined) r.readRight = r.color.answer === truth[r.name];
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  writeFileSync(json, "[\n" + rows.map((r) => " " + JSON.stringify(r)).join(",\n") + "\n]\n");
  const n = (f: (r: any) => unknown) => (rows as any[]).filter(f).length, read = (r: any) => r.readRight !== undefined;
  console.log(`${rows.length} figures: ${n(read)} read, ${n((r) => r.readRight)} of them correctly. Gray copy, where read correctly: ${["safe", "uncertain", "broken"].map((v) => `${n((r) => r.readRight && r.gray.verdict === v)} ${v}`).join(", ")}. Not safe in at least one condition: ${n((r) => r.repair && r.readRight)}, repaired ${n((r) => r.repair?.passed && r.readRight)}.`);
  for (const r of rows as any[]) {
    if (r.error) { console.log(r.name, "ERROR", r.error); continue; }
    const g = r.gray, p = r.repair;
    console.log(`${r.name.padEnd(5)} eye=${r.predicted.padEnd(9)} gray=${g.verdict}/${g.reason} ans=${g.answer ?? "-"}${r.readRight === false ? " MISREAD" : ""}${g.pair ? ` [${g.pair.join(" <> ")}] dE=${g.dE}` : ""} cvd=${["protan", "deutan", "tritan"].map((c) => r[c].verdict[0]).join("")}${g.verdict === "uncertain" && !g.pair ? ` (${g.detail.slice(0, 90)})` : ""}${p ? ` repair=${p.passed ? "ok" : "FAILED"} moved=${p.moved}/${p.values} stray=${p.stray}${p.unmarked.length ? ` unmarked=${p.unmarked}` : ""}` : ""}`);
  }
}
