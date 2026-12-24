// Scores the engine on a folder of figures, using half the CPU threads. usage: node test/sweep.ts DIR
import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { repairAndRetest } from "../src/engine/repair.ts";
import { examine } from "../src/engine/twin.ts";
import { readPng } from "./png.ts";

interface Row { want: string; got: string; ms: number; notes: string[]; repair?: boolean }

function score(dir: string, f: string): Row {
  const spec = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), im = readPng(`${dir}/${spec.name}.png`);
  const t0 = performance.now();
  const got = examine(im, spec, "gray"), want = spec.expect.gray;
  const row: Row = { want, got: got.verdict, ms: performance.now() - t0, notes: [] };
  if (got.verdict !== want) row.notes.push(`${spec.name} [${spec.note}] want ${want} got ${got.verdict}/${got.reason}: ${got.detail}`);
  if (got.twin) {
    const r = repairAndRetest(im, spec, ["color", "gray"]);
    row.repair = r.passed;
    if (!r.passed) row.notes.push(`  repair ${spec.name} [${spec.note}, ${spec.series.length}] kept=${r.answerKept} ${r.results.map((x) => `${x.condition}:${x.verdict}/${x.reason}`).join(" ")}`);
  }
  return row;
}

if (!isMainThread) {
  parentPort!.postMessage(workerData.files.map((f: string) => score(workerData.dir, f)));
} else {
  const dir = process.argv[2], files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const n = Math.max(1, availableParallelism() >> 1);
  const rows = (await Promise.all(Array.from({ length: n }, (_, i) => new Promise<Row[]>((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { dir, files: files.filter((_, k) => k % n === i) } });
    w.on("message", ok); w.on("error", no);
  })))).flat();
  const table: Record<string, Record<string, number>> = {};
  for (const r of rows) (table[r.want] ??= { broken: 0, uncertain: 0, safe: 0 })[r.got as "safe"]++;
  const tried = rows.filter((r) => r.repair !== undefined), notes = rows.flatMap((r) => r.notes);
  console.log(`${rows.length} figures, ${(rows.reduce((a, r) => a + r.ms, 0) / rows.length).toFixed(0)} ms each (rows: truth, columns: engine)`);
  console.table(table);
  console.log(`repairs passed ${tried.filter((r) => r.repair).length}/${tried.length}`);
  console.log(notes.slice(0, 40).join("\n"), notes.length > 40 ? `\n... ${notes.length} in all` : "");
}
