// Compares free models, thinking levels and picture sizes on our own figures, where every position and answer is known.
// Uses the free allowance: one request for each line. usage: node test/bench.ts OUT.json MODEL:THINKING[:SCALE|:jpeg|:scan|:photo]... [-- 02.1 05.1]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromReading, gaps, toSpec } from "../src/engine/locate.ts";
import { examine } from "../src/engine/twin.ts";
import type { FigureSpec } from "../src/engine/types.ts";
import { askModel, figureAsk, findKey, sound, toPixels } from "../src/server/reader.ts";
import { readPng } from "./png.ts";

const here = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url)), key = findKey(here(".env"))!;
const paper = JSON.parse(readFileSync(here("src/app/figures/paper.json"), "utf8"));
const [out, ...rest] = process.argv.slice(2), cut = rest.indexOf("--"), configs = cut < 0 ? rest : rest.slice(0, cut), only = cut < 0 ? [] : rest.slice(cut + 1);
const rows: any[] = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];

// One queue for each model, so that several settings of one model stay under its limit for a minute.
const turn = new Map<string, number>(), wait = (name: string, gap: number) => { const at = Math.max(Date.now(), turn.get(name) ?? 0); turn.set(name, at + gap); return new Promise((ok) => setTimeout(ok, at - Date.now())); };
await Promise.all(configs.map(async (config) => {
  const [name, thinking, look = "1"] = config.split(":"), gap = /lite/.test(name) ? 4_500 : 13_000; // free limits: 15 and 5 a minute
  await Promise.all(paper.questions.filter((q: any) => !only.length || only.includes(q.number)).map(async (q: any) => {
    await wait(name, gap);
    const file = look === "1" ? here(`src/app/figures/${q.figure}.png`) : `${process.env.LOOKS}/${q.figure}-${look}.png`;
    const im = readPng(file), spec: FigureSpec = { ...paper.figures[q.figure], question: { text: q.text, op: q.op } }, truth = readPng(here(`src/app/figures/${q.figure}.png`));
    const row: any = { config, question: q.number }, began = Date.now();
    try {
      const r = await askModel({ name, thinking: thinking as "low" }, figureAsk({ image: readFileSync(file).toString("base64"), question: q.text }), key, fetch, AbortSignal.timeout(100_000));
      Object.assign(row, { ms: Date.now() - began, status: r.status, ...r.tokens, sound: r.value !== undefined && sound(r.value) });
      if (r.status !== 200) row.error = String(r.error?.error?.message).slice(0, 160);
      if (row.sound) {
        row.raw = r.value;
        const draft = fromReading(toPixels(r.value, im.width, im.height), im, q.text).draft, want = examine(truth, spec, "gray");
        row.missing = gaps(draft);
        if (!row.missing.length) { const got = examine(im, toSpec(im, draft), "gray"); row.answer = JSON.stringify(got.answer) === JSON.stringify(want.answer) || (got.answer?.kind === "number" && want.answer?.kind === "number" && Math.abs(got.answer.value - want.answer.value) <= 0.03 * Math.abs(want.answer.value)); row.verdict = got.verdict === want.verdict; row.got = `${got.verdict} ${JSON.stringify(got.answer)}`; row.want = `${want.verdict} ${JSON.stringify(want.answer)}`; }
      }
    } catch (e) { row.error = (e as Error).message; row.ms = Date.now() - began; }
    rows.push(row);
  }));
}));
writeFileSync(out, JSON.stringify(rows, null, 1));
const by = Object.groupBy(rows, (r) => r.config) as Record<string, any[]>, mid = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
console.table(Object.entries(by).map(([config, r]) => ({ config, n: r.length, sound: r.filter((x) => x.sound).length, answer: r.filter((x) => x.answer).length, verdict: r.filter((x) => x.verdict).length, seconds: +(mid(r.map((x) => x.ms)) / 1000).toFixed(1), slowest: +(Math.max(...r.map((x) => x.ms)) / 1000).toFixed(1), input: mid(r.map((x) => x.input ?? 0)), output: mid(r.map((x) => x.output ?? 0)), thought: mid(r.map((x) => x.thought ?? 0)) })));
for (const r of rows) if (!r.verdict || !r.answer) console.log(r.config, r.question, r.error ?? (r.sound ? r.missing?.join(" ") || `${r.got} want ${r.want}` : "unusable reply"));
