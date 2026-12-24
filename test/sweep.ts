// Scores the engine on a folder of figures, using half the CPU threads. usage: node test/sweep.ts DIR...
import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { repairAndRetest } from "../src/engine/repair.ts";
import { examine, readFigure } from "../src/engine/twin.ts";
import { proof } from "./proof.ts";
import { readPng } from "./png.ts";

interface Row { want: string; got: string; ms: number; notes: string[]; repair?: boolean; proof?: ReturnType<typeof proof>; wrong?: boolean; values: number; off: number }

function score(dir: string, f: string): Row {
  const spec = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), im = readPng(`${dir}/${spec.name}.png`);
  const t0 = performance.now();
  const got = examine(im, spec, "gray"), want = spec.expect?.gray ?? got.verdict;
  const row: Row = { want, got: got.verdict, ms: performance.now() - t0, notes: [], values: 0, off: 0 };
  if (spec.values) {
    // What was really drawn, against what the engine measured.
    const m = readFigure(im, spec).measured, share = (xs: number[]) => { const all = xs.reduce((a, v) => a + v, 0); return xs.map((v) => 100 * v / all); };
    const is = spec.kind === "pie" ? [share(m.values.map((v) => v[0]))] : m.values, want = spec.kind === "pie" ? [share(spec.series.map((s: any) => spec.values[s.label]))] : spec.series.map((s: any) => spec.values[s.label]);
    is.forEach((r, s) => r.forEach((v, c) => { row.values++; if (!(Math.abs(v - want[s][c]) <= 3)) { row.off++; row.notes.unshift(`VALUE ${spec.name} ${s} ${c}: drawn ${want[s][c]}, measured ${v}`); } }));
  }
  if (got.verdict !== want) row.notes.push(`${spec.name} [${spec.note}] want ${want} got ${got.verdict}/${got.reason}: ${got.detail}`);
  if (spec.answer !== undefined && (got.answer as any)?.text !== spec.answer) {
    row.wrong = true;
    row.notes.push(`${spec.name} answer ${(got.answer as any)?.text ?? got.detail}, drawn as ${spec.answer}`);
  }
  if (got.twin) {
    const r = repairAndRetest(im, spec, ["color", "gray"]);
    row.repair = r.passed;
    if (r.passed) { row.proof = proof(im, spec, r.image); if (row.proof.moved || row.proof.stray) row.notes.push(`  proof ${spec.name} ${JSON.stringify(row.proof)}`); }
    if (!r.passed) row.notes.push(`  repair ${spec.name} [${spec.note}, ${spec.series.length}] kept=${r.answerKept} ${r.results.map((x) => `${x.condition}:${x.verdict}/${x.reason}`).join(" ")}`);
  }
  return row;
}

if (!isMainThread) {
  parentPort!.postMessage(workerData.files.map(([d, f]: string[]) => score(d, f)));
} else {
  const files = process.argv.slice(2).flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => [d, f]));
  const n = Math.max(1, availableParallelism() >> 1);
  const rows = (await Promise.all(Array.from({ length: n }, (_, i) => new Promise<Row[]>((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { files: files.filter((_, k) => k % n === i) } });
    w.on("message", ok); w.on("error", no);
  })))).flat();
  const table: Record<string, Record<string, number>> = {};
  for (const r of rows) (table[r.want] ??= { broken: 0, uncertain: 0, safe: 0 })[r.got as "safe"]++;
  const tried = rows.filter((r) => r.repair !== undefined), notes = rows.flatMap((r) => r.notes);
  console.log(`${rows.length} figures, ${(rows.reduce((a, r) => a + r.ms, 0) / rows.length).toFixed(0)} ms each (rows: truth, columns: engine)`);
  console.table(table);
  console.log(`repairs passed ${tried.filter((r) => r.repair).length}/${tried.length}`);
  const proofs = rows.flatMap((r) => r.proof ? [r.proof] : []), sum = (f: "values" | "moved" | "stray") => proofs.reduce((a, p) => a + p[f], 0);
  if (proofs.length) console.log(`passing repairs, measured again: ${sum("values")} values, ${sum("moved")} moved, ${sum("stray")} pixels changed away from a marking, at most ${(100 * proofs.reduce((a, p) => Math.max(a, p.changed), 0)).toFixed(0)}% of a picture changed`);
  console.log(`answers that differ from the drawn data: ${rows.filter((r) => r.wrong).length}`);
  console.log(`values measured on the original: ${rows.reduce((a, r) => a + r.values, 0)}, more than 3 units from the drawn value: ${rows.reduce((a, r) => a + r.off, 0)}`);
  notes.sort((a, b) => +b.startsWith("VALUE") - +a.startsWith("VALUE") || +/"moved":[1-9]/.test(b) - +/"moved":[1-9]/.test(a));
  console.log(notes.slice(0, 40).join("\n"), notes.length > 40 ? `\n... ${notes.length} in all` : "");
}
