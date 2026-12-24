// Turns rough positions, from an AI reading or a person's hand, into something the engine can measure.
// Nothing here is trusted: names must match, positions must be on the image, and pixels have the last word.
import { chroma, deltaE76, toLab, type Lab } from "./color.ts";
import { readSwatch, touching } from "./read.ts";
import type { Box, FigureSpec, Op, Raster } from "./types.ts";

export type Kind = FigureSpec["kind"];
/** A reading in progress. Unlike a FigureSpec it may be incomplete. */
export interface Draft {
  title: string; text: string; unit: string; kind: Kind; plot: Box;
  series: { label: string; swatch: Box; directLabel: boolean }[];
  categories: { label: string; x: number; w: number }[];
  ticks: { value: number; y: number }[];
  points: { label: string; x: number; y: number }[];
  /** A region made of several boxes appears once for each box. */
  regions: { label: string; box: Box }[];
  ask: { type: Op["type"] | ""; entry: string; second: string; at: string; to: string; point: string; region: string };
}

export const blank = (im: Raster, text: string): Draft => ({
  title: "Your figure", text, unit: "", kind: "line",
  plot: [im.width * 0.12, im.height * 0.08, im.width * 0.8, im.height * 0.66].map(Math.round) as Box,
  series: [], categories: [], ticks: [], points: [], regions: [],
  ask: { type: "", entry: "", second: "", at: "", to: "", point: "", region: "" },
});

/** What each kind of question needs filled in. "at?" may be left open. */
export const NEEDS: Record<Op["type"], string[]> = {
  argmax: ["at?"], argmin: ["at?"], max: ["at?"], min: ["at?"], value: ["entry", "at"], compare: ["entry", "second", "at?"],
  gap: ["entry", "second", "at"], peak: ["entry"], trough: ["entry"], change: ["entry", "at", "to"], mostChange: ["at", "to"],
  seriesAt: ["point"], mostOf: ["entry"], present: ["entry", "region"],
};
export const ASKABLE: Record<Kind, Op["type"][]> = {
  line: ["argmax", "argmin", "max", "min", "value", "compare", "gap", "peak", "trough", "change", "mostChange"],
  bar: ["argmax", "argmin", "max", "min", "value", "compare", "gap", "peak", "trough", "change", "mostChange"],
  pie: ["argmax", "argmin", "max", "min", "compare"],
  map: ["seriesAt", "mostOf", "present"],
  area: ["seriesAt"],
};

// ---- from the AI reading
const words = (x: unknown) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, 120) : "");
const items = (x: unknown): any[] => (Array.isArray(x) ? x.slice(0, 60) : []);
const loose = (s: string) => s.toLowerCase().replace(/[\s.,:;'"’()]+/g, "");

export function fromReading(raw: unknown, im: Raster, text: string): { draft: Draft; problem?: string } {
  const r = (raw ?? {}) as Record<string, any>, draft = blank(im, text);
  const inside = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : undefined);
  const boxOf = (b: any): Box | undefined => {
    const [x1, y1, x2, y2] = [inside(b?.x1, im.width), inside(b?.y1, im.height), inside(b?.x2, im.width), inside(b?.y2, im.height)];
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return undefined;
    const box: Box = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
    return box[2] >= 2 && box[3] >= 1 ? box : undefined;
  };
  const unique = <T extends { label: string }>(xs: T[]) => xs.filter((x, i) => x.label && xs.findIndex((y) => y.label === x.label) === i);
  if (Object.hasOwn(ASKABLE, r.kind)) draft.kind = r.kind;
  draft.title = words(r.title) || draft.title;
  const unit = words(r.unit).slice(0, 40);
  draft.unit = unit && !/^[%°]/.test(unit) ? ` ${unit}` : unit;
  draft.plot = boxOf(r.plot) ?? draft.plot;
  draft.series = unique(items(r.key).flatMap((k) => {
    const box = boxOf(k?.box);
    return box ? [{ label: words(k.label), swatch: box, directLabel: k.also_labelled_on_figure === true }] : [];
  }));
  const graph = draft.kind === "line" || draft.kind === "bar", placed = draft.kind === "map" || draft.kind === "area";
  if (graph) {
    draft.categories = unique(items(r.categories).flatMap((c) => {
      const x = inside(c?.x, im.width);
      return x === undefined ? [] : [{ label: words(c.label), x, w: inside(c.width, im.width) ?? 0 }];
    }));
    draft.ticks = items(r.ticks).flatMap((t) => {
      const y = inside(t?.y, im.height);
      return y === undefined || !Number.isFinite(t.value) ? [] : [{ value: t.value as number, y }];
    });
  }
  if (placed) draft.points = unique(items(r.points).flatMap((p) => {
    const x = inside(p?.x, im.width - 1), y = inside(p?.y, im.height - 1);
    return x === undefined || y === undefined ? [] : [{ label: words(p.label), x, y }];
  }));
  if (draft.kind === "map") draft.regions = items(r.regions).flatMap((g) => items(g?.boxes).flatMap((b) => {
    const box = boxOf(b);
    return box && words(g.label) ? [{ label: words(g.label), box }] : [];
  }));
  const rough = draft.series.map((s) => s.swatch);
  draft.series = draft.series.map((s) => ({ ...s, swatch: snapSwatch(im, s.swatch) }));
  findSamples(im, draft, rough);
  if (graph) { followLabels(im, draft); snapAxes(im, draft); straighten(im, draft); }
  growPlot(im, draft);

  const a = r.asks ?? {}, named = (x: unknown, xs: { label: string }[]) => xs.find((y) => y.label === words(x))?.label ?? xs.find((y) => loose(y.label) === loose(words(x)))?.label ?? "";
  if (ASKABLE[draft.kind].includes(a.type)) draft.ask = {
    type: a.type, entry: named(a.entry, draft.series), second: named(a.second_entry, draft.series),
    at: named(a.at, draft.categories), to: named(a.to, draft.categories), point: named(a.point, draft.points), region: named(a.region, draft.regions),
  };
  return { draft, problem: words(r.problem) || undefined };
}

// ---- to the engine
/** What still has to be filled in or fixed before the question can be checked. */
export function gaps(d: Draft): string[] {
  const out: string[] = [], twice = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  if (d.series.length < 2) out.push("Mark at least two key entries.");
  if (d.series.some((s) => !s.label.trim())) out.push("Name every key entry.");
  const same = twice(d.series.map((s) => s.label)) ?? twice(d.categories.map((c) => c.label)) ?? twice(d.points.map((p) => p.label));
  if (same) out.push(`“${same}” is used twice. Give each its own name.`);
  if (d.kind === "line" || d.kind === "bar") {
    if (!d.categories.length) out.push("Mark at least one position along the horizontal axis.");
    if (new Set(d.ticks.map((t) => t.value)).size < 2) out.push("Mark at least two numbers on the vertical axis.");
    else if (!fitTicks(d.ticks)) out.push("The numbers on the vertical axis are not evenly spaced. Check their values and positions. Broken and logarithmic axes can’t be checked.");
  }
  // Marks outside the data area mean the area is wrong, and data outside it would be missed without a word.
  const [px, py, pw, ph] = d.plot, slack = 12, outside = (x: number, y: number) => x < px - slack || x > px + pw + slack || y < py - slack || y > py + ph + slack;
  const graph = d.kind === "line" || d.kind === "bar";
  if (graph ? d.categories.some((c) => outside(c.x, py)) || d.ticks.some((t) => outside(px, t.y)) : d.points.some((p) => outside(p.x, p.y))) out.push("Fit the dotted box around all of the data. Some marks fall outside it.");
  if (!d.ask.type || !ASKABLE[d.kind].includes(d.ask.type)) { out.push("Choose what the question asks for."); return out; }
  const lists: Record<string, { label: string }[]> = { entry: d.series, second: d.series, at: d.categories, to: d.categories, point: d.points, region: d.regions };
  for (const need of NEEDS[d.ask.type]) {
    const name = need.replace("?", "") as keyof Draft["ask"], chosen = d.ask[name];
    if (chosen ? !lists[name].some((x) => x.label === chosen) : !need.endsWith("?")) { out.push("Finish the sentence about what the question asks."); break; }
  }
  if (["compare", "gap"].includes(d.ask.type) && d.ask.entry && d.ask.entry === d.ask.second) out.push("Compare two different key entries.");
  if (d.ask.type === "change" || d.ask.type === "mostChange") if (d.ask.at && d.ask.at === d.ask.to) out.push("Choose two different positions.");
  if (d.ask.type === "mostOf" && new Set(d.regions.map((r) => r.label)).size < 2) out.push("Mark at least two parts of the map to choose between.");
  return out;
}

/** Call only when gaps() is empty. */
export function toSpec(im: Raster, d: Draft): FigureSpec {
  const { type, entry, second, to, point, region } = d.ask, at = d.ask.at || undefined;
  const op = ({
    argmax: { type, at }, argmin: { type, at }, max: { type, at }, min: { type, at }, value: { type, series: entry, at }, compare: { type, a: entry, b: second, at },
    gap: { type, a: entry, b: second, at }, peak: { type, series: entry }, trough: { type, series: entry }, change: { type, series: entry, from: at, to },
    mostChange: { type, from: at, to }, seriesAt: { type, point }, mostOf: { type, series: entry }, present: { type, series: entry, region },
  } as Record<string, unknown>)[type] as Op;
  const spec: FigureSpec = {
    kind: d.kind, plot: d.plot, question: { text: d.text, op },
    series: d.series.map((s) => ({ label: s.label, swatch: snapSwatch(im, s.swatch), directLabel: s.directLabel })),
  };
  if (d.kind === "line" || d.kind === "bar") {
    const fit = fitTicks(d.ticks)!, ys = d.ticks.map((t) => t.y), y0 = Math.max(...ys), y1 = Math.min(...ys);
    spec.axis = { y0, v0: fit(y0), y1, v1: fit(y1) };
    spec.categories = d.categories.map((c) => (d.kind === "bar" && c.w ? { ...c } : { label: c.label, x: c.x }));
  }
  if (d.points.length) spec.points = d.points;
  if (d.regions.length) spec.regions = [...new Set(d.regions.map((r) => r.label))].map((label) => ({ label, boxes: d.regions.filter((r) => r.label === label).map((r) => r.box) }));
  return spec;
}

/** Least-squares line through the axis numbers. Undefined unless they really are evenly spaced. */
function fitTicks(ticks: { value: number; y: number }[]): ((y: number) => number) | undefined {
  const n = ticks.length, my = ticks.reduce((s, t) => s + t.y, 0) / n, mv = ticks.reduce((s, t) => s + t.value, 0) / n;
  const syy = ticks.reduce((s, t) => s + (t.y - my) ** 2, 0);
  const slope = ticks.reduce((s, t) => s + (t.y - my) * (t.value - mv), 0) / syy;
  if (!Number.isFinite(slope) || slope === 0) return undefined;
  const fit = (y: number) => mv + (y - my) * slope, range = Math.max(...ticks.map((t) => t.value)) - Math.min(...ticks.map((t) => t.value));
  const allowed = Math.max(range * 0.025, Math.abs(slope) * 4);
  return ticks.every((t) => Math.abs(fit(t.y) - t.value) <= allowed) ? fit : undefined;
}

// ---- moving rough positions onto the ink
const labAt = (im: Raster, x: number, y: number): Lab => { const i = (y * im.width + x) * 4; return toLab(im.data[i], im.data[i + 1], im.data[i + 2]); };

/** Fits a rough box to the key sample under it, leaving a thin rim of paper that the engine needs. */
export function snapSwatch(im: Raster, [bx, by, bw, bh]: Box): Box {
  const reach = Math.max(10, Math.round(Math.max(bw, bh) * 0.6));
  const x0 = Math.max(0, Math.floor(bx - reach)), y0 = Math.max(0, Math.floor(by - reach));
  const w = Math.min(im.width, Math.ceil(bx + bw + reach)) - x0, h = Math.min(im.height, Math.ceil(by + bh + reach)) - y0;
  if (w < 5 || h < 5) return [bx, by, bw, bh];
  const pixels: Lab[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pixels.push(labAt(im, x0 + x, y0 + y));
  // The paper is the colour that is most common around the box, not inside it.
  const outside = new Map<string, { n: number; lab: Lab }>();
  pixels.forEach((p, i) => {
    const x = x0 + (i % w), y = y0 + Math.floor(i / w);
    if (x >= bx && x < bx + bw && y >= by && y < by + bh) return;
    const k = p.map((v) => Math.round(v / 6)).join(), e = outside.get(k);
    if (e) e.n++; else outside.set(k, { n: 1, lab: p });
  });
  const paper = [...outside.values()].sort((a, b) => b.n - a.n)[0]?.lab;
  if (!paper) return [bx, by, bw, bh];
  const ink = pixels.flatMap((p, i) => (deltaE76(p, paper) > 12 ? [i] : []));
  const shapes = touching(ink, w).map((g) => {
    const xs = g.map((i) => i % w), ys = g.map((i) => Math.floor(i / w));
    const l = Math.min(...xs), t = Math.min(...ys), r = Math.max(...xs) + 1, b = Math.max(...ys) + 1;
    const within = g.filter((i) => { const x = x0 + (i % w), y = y0 + Math.floor(i / w); return x >= bx - 1 && x < bx + bw + 1 && y >= by - 1 && y < by + bh + 1; }).length;
    const colour = g.reduce((s, i) => s + chroma(pixels[i]), 0) / g.length;
    return { l, t, r, b, n: g.length, within, colour, cut: l === 0 || t === 0 || r === w || b === h };
  }).filter((s) => s.n >= 3 && !s.cut && s.r - s.l <= Math.max(16, bw * 2.2) && s.b - s.t <= Math.max(16, bh * 2.5));
  // Dashes and dots of one sample are separate shapes, so take everything that lies mostly in the box.
  let own = shapes.filter((s) => s.within >= s.n * 0.5);
  if (!own.length) own = shapes.filter((s) => s.within > 0);
  if (!own.length) return [bx, by, bw, bh];
  // Letters of the name can stray into the box. They are black or gray, so drop them beside a coloured sample.
  const vivid = own.filter((s) => s.colour > 15);
  if (vivid.length) own = own.filter((s) => s.colour > 15 || vivid.some((v) => s.l < v.r && v.l < s.r && s.t < v.b && v.t < s.b));
  const l = Math.min(...own.map((s) => s.l)), t = Math.min(...own.map((s) => s.t)), r = Math.max(...own.map((s) => s.r)), b = Math.max(...own.map((s) => s.b));
  const left = Math.max(0, x0 + l - 4), top = Math.max(0, y0 + t - 4);
  return [left, top, Math.min(im.width, x0 + r + 4) - left, Math.min(im.height, y0 + b + 4) - top];
}

const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
/** Numbers a constant step apart, within `slack` steps. */
const even = (xs: number[], slack: number) => {
  const step = (xs.at(-1)! - xs[0]) / (xs.length - 1);
  return xs.length >= 3 && step !== 0 && xs.every((x, i) => Math.abs(x - xs[0] - i * step) <= Math.abs(step) * slack);
};

/** When a rough box missed its key sample, looks for the samples close by. They are used only if there are exactly as many as
    the key has entries, and are then matched by their order on the page. Anything less certain is left for the person to place. */
function findSamples(im: Raster, d: Draft, boxes: Box[]): void {
  const n = boxes.length;
  /** A good box has its sample in the middle. One that only touches a sample at its edge may belong to the entry above or below. */
  const coloured = ([x, y, w, h]: Box) => { for (let v = Math.round(y + h * 0.3); v < Math.min(im.height, y + h * 0.7); v++) for (let u = Math.round(x); u < Math.min(im.width, x + w); u++) if (chroma(labAt(im, u, v)) > 15) return true; return false; };
  const shared = d.series.some(({ swatch: [x, y, w, h] }, i) => d.series.some(({ swatch: s }, j) => j < i && Math.min(x + w, s[0] + s[2]) - Math.max(x, s[0]) > w / 2 && Math.min(y + h, s[1] + s[3]) - Math.max(y, s[1]) > h / 2));
  if (n < 2 || boxes.every(coloured) && !shared) return;
  /** Reading order: rows from top to bottom, and left to right along each row. */
  const inOrder = <T>(xs: T[], at: (x: T) => Box) => {
    const tall = Math.max(10, middle(xs.map((x) => at(x)[3])) * 0.8), cy = (x: T) => at(x)[1] + at(x)[3] / 2, rows: T[][] = [];
    for (const x of [...xs].sort((a, b) => cy(a) - cy(b))) { const row = rows.at(-1); row && cy(x) - cy(row[0]) <= tall ? row.push(x) : rows.push([x]); }
    return rows.map((r) => r.sort((a, b) => at(a)[0] - at(b)[0]));
  };
  const [px, py, pw, ph] = d.plot, u = Math.max(1, im.width / 760);
  for (const pad of [12, 20, 30, 40, 60, 90, 120].map((p) => p * u)) {
    const side = pad <= 40 * u ? Math.min(pad, 30 * u) : pad; // the figure itself is often just beside the key
    const x0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b[0])) - side)), y0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b[1])) - pad));
    const w = Math.min(im.width, Math.ceil(Math.max(...boxes.map((b) => b[0] + b[2])) + side)) - x0, h = Math.min(im.height, Math.ceil(Math.max(...boxes.map((b) => b[1] + b[3])) + pad)) - y0;
    const ink: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x0 + x, Y = y0 + y;
      if (X >= px && X < px + pw && Y >= py && Y < py + ph) continue;
      if (chroma(labAt(im, X, Y)) > 15) ink.push(y * w + x);
    }
    const found: Box[] = [];
    for (const g of touching(ink, w)) {
      if (g.length < 6) continue;
      const xs = g.map((i) => i % w), ys = g.map((i) => Math.floor(i / w)), l = Math.min(...xs), t = Math.min(...ys);
      found.push([x0 + l, y0 + t, Math.max(...xs) - l + 1, Math.max(...ys) - t + 1]);
    }
    // The dashes of one line sample belong together.
    found.sort((a, b) => a[0] - b[0]);
    let samples: Box[] = [];
    for (const f of found) {
      const s = samples.find((s) => f[0] - s[0] - s[2] <= 10 * u && Math.abs(f[1] + f[3] / 2 - s[1] - s[3] / 2) <= 3 * u && Math.max(f[3], s[3]) <= 8 * u);
      if (s) { const b = Math.max(s[1] + s[3], f[1] + f[3]); s[2] = f[0] + f[2] - s[0]; s[1] = Math.min(s[1], f[1]); s[3] = b - s[1]; } else samples.push([...f]);
    }
    // Specks left by compression are far smaller than a sample.
    const largest = Math.max(...samples.map((s) => s[2] * s[3]));
    samples = samples.filter((s) => s[2] * s[3] >= largest * 0.15);
    if (samples.length > n) return;
    // A sample cut off by the edge of the search needs a wider search.
    if (samples.length < n || samples.some(([x, y, a, b]) => x <= x0 || y <= y0 || x + a >= x0 + w || y + b >= y0 + h)) continue;
    const want = inOrder(d.series.map((s, i) => ({ s, box: boxes[i] })), (x) => x.box), got = inOrder(samples, (s) => s), wide = middle(samples.map((s) => s[2]));
    // Samples of one key are alike in size and laid out in the same rows as the names.
    if (samples.some((s) => s[2] > wide * 2 || s[2] < wide / 2) || want.map((r) => r.length).join() !== got.map((r) => r.length).join()) return;
    want.flat().forEach(({ s }, i) => { s.swatch = snapSwatch(im, got.flat()[i]); });
    return;
  }
}

/** Widens a data box drawn a little too tight: out to the axis marks of a graph, or to the end of the key's colours elsewhere. */
function growPlot(im: Raster, d: Draft): void {
  let [l, t, w, h] = d.plot, r = l + w, b = t + h;
  const far = 0.1, room = [im.width * far, im.height * far];
  if (d.kind === "line" || d.kind === "bar") {
    const xs = d.categories.flatMap((c) => [c.x - c.w / 2 - 2, c.x + c.w / 2 + 2]), ys = d.ticks.map((q) => q.y);
    const to = [Math.min(l, ...xs), Math.min(t, ...ys.map((y) => y - 3)), Math.max(r, ...xs), Math.max(b, ...ys.map((y) => y + 3))];
    // Anything further out is a misplaced mark, which the person has to see.
    if (l - to[0] <= room[0]) l = to[0]; if (t - to[1] <= room[1]) t = to[1];
    if (to[2] - r <= room[0]) r = to[2]; if (to[3] - b <= room[1]) b = to[3];
  } else {
    let inks: Lab[];
    try { inks = d.series.map((s) => readSwatch(im, s.swatch, s.label).lab); } catch { return; }
    const keys = d.series.map((s) => s.swatch), start = [l, t, r, b];
    const drawn = (x: number, y: number) => x >= 0 && y >= 0 && x < im.width && y < im.height && !keys.some(([a, c, e, f]) => x >= a - 2 && x < a + e + 2 && y >= c - 2 && y < c + f + 2) && inks.some((q) => deltaE76(labAt(im, x, y), q) < 10);
    const edge = (n: number, at: (i: number) => [number, number]) => { let k = 0; for (let i = 0; i < n; i++) if (drawn(...at(i))) k++; return k > 3; };
    [l, t, r, b] = [Math.floor(l), Math.floor(t), Math.ceil(r), Math.ceil(b)];
    for (let moved = true; moved;) {
      moved = false;
      if (start[0] - l < room[0] && edge(b - t, (i) => [l - 1, t + i])) { l--; moved = true; }
      if (r - start[2] < room[0] && edge(b - t, (i) => [r, t + i])) { r++; moved = true; }
      if (start[1] - t < room[1] && edge(r - l, (i) => [l + i, t - 1])) { t--; moved = true; }
      if (b - start[3] < room[1] && edge(r - l, (i) => [l + i, b])) { b++; moved = true; }
    }
  }
  l = Math.max(0, l); t = Math.max(0, t);
  d.plot = [l, t, Math.min(im.width, r) - l, Math.min(im.height, b) - t];
}

/** Moves axis marks level with the labels printed beside them, when there are exactly as many labels, evenly spaced. */
function followLabels(im: Raster, d: Draft): void {
  const u = Math.max(1, im.width / 760), [px, py, pw, ph] = d.plot.map(Math.round) as Box;
  const dark = (x: number, y: number) => { if (x < 0 || y < 0 || x >= im.width || y >= im.height) return false; const lab = labAt(im, x, y); return lab[0] < 65 && chroma(lab) < 25; };
  /** Runs of positions that hold ink, joined across gaps of up to `gap`. */
  const runs = (ink: boolean[], from: number, gap: number) => {
    const out: [number, number][] = [];
    ink.forEach((v, i) => { if (!v) return; const last = out.at(-1), at = from + i; last && at - last[1] <= gap + 1 ? last[1] = at : out.push([at, at]); });
    return out;
  };
  const centres = (r: [number, number][]) => r.map(([a, b]) => (a + b + 1) / 2);
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);

  const ticks = [...d.ticks].sort((a, b) => b.value - a.value), n = ticks.length;
  if (n >= 3 && even(ticks.map((t) => t.value), 0.01)) {
    const ys = range(Math.max(0, py - Math.round(ph * 0.15)), Math.min(im.height, py + ph + Math.round(ph * 0.25)));
    // An axis line is dark nearly all the way down. Text is not.
    const xs = range(px - Math.round(42 * u), px + Math.round(4 * u)).filter((x) => ys.filter((y) => dark(x, y)).length < ys.length * 0.4);
    const rows = runs(ys.map((y) => xs.some((x) => dark(x, y))), ys[0], 1).filter(([a, b]) => b - a >= 5 * u && b - a <= 20 * u);
    const at = centres(rows);
    if (rows.length === n && even(at, 0.04)) ticks.forEach((t, k) => { if (Math.abs(t.y - at[k]) > 3 * u) t.y = at[k]; });
  }
  const cats = [...d.categories].sort((a, b) => a.x - b.x), m = cats.length;
  if (m >= 3 && even(cats.map((c) => c.x), 0.12)) {
    const xs = range(Math.max(0, px - Math.round(20 * u)), Math.min(im.width, px + pw + Math.round(pw * 0.1)));
    const from = Math.max(0, py + ph - Math.round(ph * 0.1)), down = range(from, Math.min(im.height, py + ph + Math.round(60 * u)));
    const across = down.map((y) => xs.filter((x) => dark(x, y)).length), axis = across.findLastIndex((k) => k > xs.length * 0.6);
    const line = runs(across.map((k, i) => i > axis + 3 && k > 0), from, 1).find(([a, b]) => b - a >= 5 * u);
    if (axis >= 0 && line) {
      const ink = xs.map((x) => range(line[0], line[1] + 1).some((y) => dark(x, y)));
      for (let gap = 3; gap <= 14; gap++) {
        const words = runs(ink, xs[0], gap * u);
        if (words.length !== m) continue;
        const at = centres(words);
        if (even(at, 0.05)) cats.forEach((c, k) => { if (Math.abs(c.x - at[k]) > 3 * u) c.x = at[k]; });
        break;
      }
    }
  }
}

/** Puts misplaced axis numbers right when the figure itself shows where they go. */
function straighten(im: Raster, d: Draft): void {
  const ticks = d.ticks.filter((t) => Number.isFinite(t.value)).sort((a, b) => a.value - b.value), n = ticks.length;
  if (n < 3 || n !== d.ticks.length || !even(ticks.map((t) => t.value), 0.01)) return;
  // 1. As many evenly spaced gridlines as there are numbers: the lowest number goes on the lowest line, and so on up.
  const [px, py, pw, ph] = d.plot.map(Math.round) as Box, rows: number[] = [];
  for (let y = Math.max(0, py - 24); y < Math.min(im.height, py + ph + 24); y++) {
    let ink = 0, all = 0;
    for (let x = Math.max(0, px + 4); x < Math.min(im.width, px + pw - 4); x++) { const lab = labAt(im, x, y); if (chroma(lab) >= 12) continue; all++; if (lab[0] < 96) ink++; } // bars hide parts of a gridline
    if (all > 40 && ink / all >= 0.5) rows.push(y);
  }
  const lines: number[][] = [];
  for (const y of rows) { const last = lines.at(-1); last && y - last.at(-1)! <= 1 ? last.push(y) : lines.push([y]); }
  const at = lines.filter((l) => l.length <= 5).map((l) => (l[0] + l.at(-1)!) / 2).reverse();
  if (at.length === n && even(at, 0.04)) { ticks.forEach((t, i) => { t.y = at[i]; }); return; }
  // 2. Otherwise, when most of the numbers agree on one scale, the others move onto it.
  let best: { y: (v: number) => number; ok: number } | undefined;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const slope = (ticks[j].y - ticks[i].y) / (ticks[j].value - ticks[i].value), y = (v: number) => ticks[i].y + (v - ticks[i].value) * slope;
    const ok = slope < 0 ? ticks.filter((t) => Math.abs(y(t.value) - t.y) <= 2).length : 0;
    if (ok > (best?.ok ?? 0)) best = { y, ok };
  }
  if (best && best.ok < n && best.ok >= 3 && best.ok > n / 2) for (const t of ticks) if (Math.abs(best.y(t.value) - t.y) > 2) t.y = best.y(t.value);
}

/** Moves axis positions onto gridlines or tick marks when there is a clear one close by. */
function snapAxes(im: Raster, d: Draft): void {
  const [px, py, pw, ph] = d.plot.map(Math.round) as Box;
  /** Gray ink along one row or column, as a share of its length. */
  const drawn = (across: boolean, at: number, from: number, length: number) => {
    let n = 0;
    const limit = across ? im.height : im.width, end = across ? im.width : im.height;
    if (at < 0 || at >= limit) return 0;
    for (let i = Math.max(0, from); i < Math.min(end, from + length); i++) {
      const lab = across ? labAt(im, i, at) : labAt(im, at, i);
      if (lab[0] < 94 && chroma(lab) < 12) n++;
    }
    return n / length;
  };
  const nearest = (across: boolean, at: number, reach: number) => {
    const shares: [number, number][] = [];
    for (let p = Math.round(at) - reach; p <= Math.round(at) + reach; p++) shares.push([p, drawn(across, p, across ? px : py, across ? pw : ph)]);
    const best = Math.max(...shares.map((s) => s[1]));
    if (best < 0.5) return at;
    const peaks = shares.filter((s) => s[1] >= best * 0.8).map((s) => s[0]);
    const close = peaks.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
    const line = peaks.filter((p) => Math.abs(p - close) <= 2);
    return line.reduce((a, b) => a + b, 0) / line.length;
  };
  const space = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return Math.min(24, ...s.slice(1).map((v, i) => v - s[i])); };
  const ry = Math.max(3, Math.floor(space(d.ticks.map((t) => t.y)) * 0.35)), rx = Math.max(3, Math.floor(space(d.categories.map((c) => c.x)) * 0.35));
  for (const t of d.ticks) t.y = nearest(true, t.y, ry);
  if (d.kind === "line") for (const c of d.categories) c.x = nearest(false, c.x, rx);
}
