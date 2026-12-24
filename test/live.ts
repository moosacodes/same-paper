// Reads our own sample figures with the real AI and scores it against the positions we drew.
// Uses the free allowance: one request for each question. Run by hand: node test/live.ts [02.1 05.1]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromReading, gaps, toSpec } from "../src/engine/locate.ts";
import { examine } from "../src/engine/twin.ts";
import type { FigureSpec } from "../src/engine/types.ts";
import { Quota } from "../src/server/quota.ts";
import { findKey, MODELS, readFigureWithAI } from "../src/server/reader.ts";
import { readPng } from "./png.ts";

const here = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const key = findKey(here(".env"));
if (!key) throw new Error("No key in .env");
const quota = new Quota(MODELS);
const paper = JSON.parse(readFileSync(here("src/app/figures/paper.json"), "utf8")), only = process.argv.slice(2);
const questions = paper.questions.filter((q: any) => !only.length || only.includes(q.number));

async function score(q: any) {
  const file = here(`src/app/figures/${q.figure}.png`), im = readPng(file), start = Date.now();
  const spec: FigureSpec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } };
  const lines = [`${q.number} ${q.figure}: ${q.text}`];
  try {
    const raw = await readFigureWithAI({ image: readFileSync(file).toString("base64"), width: im.width, height: im.height, question: q.text, again: false }, quota, key!) as any;
    const seconds = ((Date.now() - start) / 1000).toFixed(0), { draft, problem } = fromReading(raw, im, q.text), missing = gaps(draft);
    const off = (name: string, got: { label: string; x: number }[] | undefined, want: { label: string; x: number }[] | undefined) =>
      want?.length ? `${name} ${want.filter((w) => got?.some((g) => g.label === w.label)).length}/${want.length}, worst ${Math.max(0, ...want.map((w) => Math.abs((got?.find((g) => g.label === w.label)?.x ?? NaN) - w.x)).filter(Number.isFinite)).toFixed(1)}px` : "";
    const middle = (xs: FigureSpec["series"]) => xs.map((s) => ({ label: s.label, x: s.swatch[0] + s.swatch[2] / 2 }));
    lines.push(`  ${seconds}s, ${draft.kind}, ${[off("key", middle(draft.series), middle(spec.series)), off("categories", draft.categories, spec.categories), off("points", draft.points, spec.points)].filter(Boolean).join("; ")}${problem ? `; AI noted: ${problem}` : ""}`);
    lines.push(`  asks ${JSON.stringify(draft.ask)}`);
    if (missing.length) lines.push(`  INCOMPLETE ${missing.join(" ")}`);
    else {
      const got = examine(im, toSpec(im, draft), "gray"), want = examine(im, spec, "gray"), same = got.verdict === want.verdict && got.reason === want.reason;
      lines.push(`  ${same ? "SAME" : "DIFFERENT"} got ${got.verdict}/${got.reason} ${JSON.stringify(got.answer)}, expected ${want.verdict}/${want.reason} ${JSON.stringify(want.answer)}`);
    }
  } catch (e) { lines.push(`  FAILED ${(e as Error).message}`); }
  console.log(lines.join("\n"));
}
// Two at a time, to stay inside the free limit per minute.
await Promise.all([0, 1].map(async () => { for (let q; (q = questions.shift());) await score(q); }));
