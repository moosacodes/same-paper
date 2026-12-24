// Three ways to find the questions that fail in gray, on figures whose truth was fixed when they were drawn:
// Same Paper (the AI finds the marks, code decides), the same AI asked directly, and a colour check of the key.
// usage: node test/alone.ts DIR OUT.json MODEL:THINKING EACH      (three free requests for each figure)
// ONLY=read makes only the reading request. ONLY=both asks only for the AI's own verdict from both pictures, and FAILS=1 keeps only the figures that fail in gray.
// LOOK=jpeg|scan|photo with LOOKS=DIR uses the worn copies made by fixtures/looks.py.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromReading, gaps, toSpec } from "../src/engine/locate.ts";
import { CONDITIONS } from "../src/engine/color.ts";
import { applyCondition, examine } from "../src/engine/twin.ts";
import type { FigureSpec, Raster } from "../src/engine/types.ts";
import { askModel, figureAsk, findKey, sound, toPixels } from "../src/server/reader.ts";
import { encodePng, readPng } from "./png.ts";

const [dir, out, config, each] = process.argv.slice(2), [name, thinking] = config.split(":"), key = findKey(fileURLToPath(new URL("../.env", import.meta.url)))!;
type Case = FigureSpec & { file: string; truth: "fails" | "works"; group: string; swatches: number[][] };
/** The commonest strong colour inside a key box. */
const inside = (im: Raster, [x, y, w, h]: number[]) => {
  const count = new Map<string, number>();
  for (let v = Math.round(y + h * .3); v < y + h * .7; v++) for (let u = Math.round(x + w * .2); u < x + w * .8; u++) { const i = 4 * (v * im.width + u), c = [im.data[i], im.data[i + 1], im.data[i + 2]]; if (Math.min(...c) < 238) count.set(c.join(), (count.get(c.join()) ?? 0) + 1); }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0].split(",").map(Number) ?? [255, 255, 255];
};
const lin = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const light = ([r, g, b]: number[]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
/** WCAG contrast of the closest pair in the key. */
const closest = (cs: number[][]) => Math.min(...cs.flatMap((a, i) => cs.slice(i + 1).map((b) => { const [hi, lo] = [light(a), light(b)].sort((p, q) => q - p); return (hi + .05) / (lo + .05); })));

const all: Case[] = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".json")).sort().flatMap((f) => {
  const spec = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), want = spec.expect?.gray;
  if (want !== "broken" && want !== "safe") return [];
  const file = `${dir}/${f.replace(/json$/, "png")}`, swatches = spec.series.map((s: any) => inside(readPng(file), s.swatch));
  const alike = closest(swatches) < 1.15;
  return [{ ...spec, file, swatches, truth: want === "broken" ? "fails" : "works", group: want === "broken" ? "fails" : alike ? "works, although two colours match in gray" : "works, colours differ in gray" }];
});
// The choice is fixed by the file names alone: a hash orders each group, and the first ones are taken.
const order = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const chosen = Object.values(Object.groupBy(all, (c) => c.group)).flatMap((g) => g!.sort((a, b) => order((a as any).name) - order((b as any).name)).slice(0, +each)).filter((c) => !process.env.FAILS || c.truth === "fails");

const VERDICT = { type: "object", properties: { answer: { type: ["string", "null"] }, can_be_answered: { type: "boolean" }, why: { type: "string" } }, required: ["why", "answer", "can_be_answered"], additionalProperties: false };
const alone = (images: string[], how: string) => ({ system: `You check exam figures. ${how} Decide whether a careful student with only the black and white printout could work out the right answer to the question with confidence. In why, give the reason in one or two sentences. In answer, give the answer such a student would reach, or null.`, schema: VERDICT, most: 8000, input: [...images.map((data) => ({ type: "image", data, mime_type: "image/png" })), { type: "text", text: `<question>\n${"%"}\n</question>` }] as unknown[] });
let next = 0;
const wait = () => { const at = Math.max(Date.now(), next); next = at + (/lite/.test(name) ? 4_300 : 13_000); return new Promise((ok) => setTimeout(ok, at - Date.now())); };
async function put(ask: any) {
  for (let n = 0; n < 3; n++) {
    await wait();
    const r = await askModel({ name, thinking: thinking as "low" }, ask, key, fetch, AbortSignal.timeout(60_000)).catch((e) => ({ status: 0, value: undefined, error: String(e) }) as any);
    if (r.value || (r.status === 200 && n)) return r.value;
  }
}
const rows = await Promise.all(chosen.map(async (c) => {
  const file = process.env.LOOK ? `${process.env.LOOKS}/${(c as any).name}-${process.env.LOOK}.png` : c.file, im = readPng(file), b64 = readFileSync(file).toString("base64"), gray = encodePng(applyCondition(im, CONDITIONS.gray[0])).toString("base64");
  const text = c.question.text, fill = (a: any) => ({ ...a, input: a.input.map((x: any) => x.type === "text" ? { ...x, text: x.text.replace("%", () => text) } : x) });
  const only = process.env.ONLY, use = (part: string) => !only || only === part ? put : async (_: unknown) => undefined;
  const [read, colour, both] = await Promise.all([use("read")(figureAsk({ image: b64, question: text })), use("colour")(fill(alone([b64], "You are given a colour figure and the question about it. The school will print it in black and white."))), use("both")(fill(alone([b64, gray], "You are given a colour figure, the same figure as a black and white printer prints it, and the question about it.")))]);
  let ours = "unread", oursAnswer: unknown;
  if (read && sound(read)) { const { draft } = fromReading(toPixels(read, im.width, im.height), im, text); if (!gaps(draft).length) try { const spec = toSpec(im, draft), plain = examine(im, spec, "color"), p = examine(im, spec, "gray"); if (p.answer && !["unreadable", "series-not-found", "too-close-to-call"].includes(p.reason)) { ours = p.verdict; oursAnswer = p.answer; } void plain; } catch { /* unread */ } }
  const marked = examine(im, c, "gray").verdict, say = (r: any) => r ? (r.can_be_answered ? "works" : "fails") : "none", ratio = closest(c.swatches);
  return { name: (c as any).name, question: text, truth: c.truth, group: c.group, ours, oursAnswer, byHand: marked, colour: say(colour), both: say(both), contrast3: ratio < 3 ? "fails" : "works", alike: ratio < 1.15 ? "fails" : "works", ratio: +ratio.toFixed(2), replies: { read, colour, both } };
}));
writeFileSync(out, JSON.stringify({ model: config, rows }, null, 1) + "\n");
const as = (v: string) => v === "broken" ? "fails" : v === "safe" ? "works" : v;
console.table(Object.entries({ "Same Paper, AI marks": "ours", "Same Paper, marks by hand": "byHand", "AI alone, colour picture": "colour", "AI alone, colour and gray pictures": "both", "colour check, contrast under 3:1": "contrast3", "colour check, nearly equal grays": "alike" }).map(([method, k]) => {
  const v = rows.map((r: any) => ({ truth: r.truth, got: as(r[k]) })), n = (t: string, g: string) => v.filter((x) => x.truth === t && x.got === g).length;
  return { method, "found failing": `${n("fails", "fails")}/${v.filter((x) => x.truth === "fails").length}`, "missed (called fine)": n("fails", "works"), "false alarms": `${n("works", "fails")}/${v.filter((x) => x.truth === "works").length}`, "right on working": n("works", "works"), "not sure": v.filter((x) => x.got === "uncertain").length, "no result": v.filter((x) => ["unread", "none"].includes(x.got)).length };
}));
