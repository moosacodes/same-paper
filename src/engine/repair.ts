import { chroma, CONDITIONS, deltaE00, deltaE76, toLab, type Condition, type RGB } from "./color.ts";
import { answer, closeMask, erodeMask, sameAnswer, touching, type Swatch } from "./read.ts";
import { copy, examine, LIMITS, readFigure, type Reading } from "./twin.ts";
import type { Answer, Box, FigureSpec, Raster, Result } from "./types.ts";

/** Radius used to look through the added pattern when measuring the repaired figure. */
const SEE_THROUGH = 4;

const set = (im: Raster, x: number, y: number, c: RGB) => {
  if (x >= 0 && y >= 0 && x < im.width && y < im.height) im.data.set([...c, 255], (y * im.width + x) * 4);
};

const PATTERNS = 8;

/** Pattern k at a pixel. Pattern 0 is plain. Kept coarse enough to read inside a small key entry. */
function hatch(k: number, x: number, y: number): boolean {
  const mod = (v: number, n: number) => ((v % n) + n) % n;
  switch (k % PATTERNS) {
    case 1: return mod(x + y, 8) < 3;
    case 2: return mod(x, 9) < 3 || mod(y, 9) < 3;
    case 3: return mod(y, 8) < 4;
    case 4: return mod(x, 8) < 4;
    case 5: return mod(x, 9) < 5 && mod(y, 9) < 5; // smaller dots fail the retest: one pixel of blur hides them
    case 6: return mod(x - y, 8) < 3;
    case 7: return mod(x + y, 12) < 3 || mod(x - y, 12) < 3;
    default: return false;
  }
}

/**
 * Gives each series the first pattern not used by any series it can be confused with, in gray
 * or for any simulated colour vision. Series that stand out already are left alone.
 * A pattern is used twice only when there are no more left.
 */
function choosePatterns(swatches: Swatch[]): number[] {
  const views = Object.values(CONDITIONS).flat();
  const confusable = (a: Swatch, b: Swatch) =>
    views.some((t) => deltaE00(toLab(...t(...a.color)), toLab(...t(...b.color))) < LIMITS.distinct + 2);
  const chosen: number[] = [];
  swatches.forEach((s, i) => {
    const taken = new Set(chosen.filter((_, j) => confusable(s, swatches[j])));
    let k = 0;
    while (taken.has(k)) k++;
    if (k) for (let other = 1; other < PATTERNS; other++) if (!taken.has(other) && !chosen.includes(other)) { k = other; break; }
    chosen[i] = k;
  });
  return chosen;
}

/**
 * White on dark colours and near-black on light ones. When the key already has an entry in that shade,
 * the pattern would look like a piece of it, so a gray that stands apart from every entry is used.
 */
function inkFor(s: Swatch, all: Swatch[]): RGB {
  const L = toLab(...s.color)[0], first = L < 62 ? 255 : 30;
  const free = (v: number) => all.every((o) => deltaE76(toLab(v, v, v), o.lab) >= 24);
  const choices = L < 62 ? [255, 225] : [30, 75, 95], v = choices.find((v) => free(v) && Math.abs(toLab(v, v, v)[0] - L) >= 26) ?? first;
  return [v, v, v];
}

/** Every pixel within r of the mask, horizontally and vertically. */
function spread(mask: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, step: number, length: number, lines: number, next: number) => {
    const out = new Uint8Array(src.length);
    for (let n = 0; n < lines; n++) for (let i = 0, until = -1; i < length + r; i++) {
      if (i < length && src[n * next + i * step]) until = i + 2 * r;
      if (i >= r && i <= until) out[n * next + (i - r) * step] = 1;
    }
    return out;
  };
  return pass(pass(mask, 1, W, H, W), W, H, W, 1);
}

/** Outlines, by index: circle, square, triangle, diamond, cross. */
function inShape(k: number, dx: number, dy: number, r: number): boolean {
  switch (k % 5) {
    case 0: return dx * dx + dy * dy <= r * r;
    case 1: return Math.max(Math.abs(dx), Math.abs(dy)) <= r;
    case 2: return dy <= r && dy >= -r && Math.abs(dx) <= (dy + r) / 2 + 0.5;
    case 3: return Math.abs(dx) + Math.abs(dy) <= r * 1.3;
    default: return Math.min(Math.abs(dx), Math.abs(dy)) <= r * 0.35 && Math.max(Math.abs(dx), Math.abs(dy)) <= r * 1.2;
  }
}

/** Square and diamond are drawn hollow, so neighbours differ in fill as well as outline. */
function stamp(im: Raster, k: number, cx: number, cy: number, r: number, fill: RGB, halo: RGB, solid = false) {
  const x0 = Math.round(cx), y0 = Math.round(cy), reach = Math.ceil(r * 1.3) + 3;
  const layers: [number, RGB][] = [[r + 1.8, halo], [r, fill]];
  if (!solid && k % 5 === 1 || !solid && k % 5 === 3) layers.push([r - 2.6, halo]);
  for (const [radius, colour] of layers) {
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      let hit = 0; // 16 samples per pixel for smooth edges
      for (let s = 0; s < 16; s++) hit += +inShape(k, x + ((s & 3) - 1.5) / 4, y + ((s >> 2) - 1.5) / 4, radius);
      if (!hit || x0 + x < 0 || y0 + y < 0 || x0 + x >= im.width || y0 + y >= im.height) continue;
      const p = ((y0 + y) * im.width + x0 + x) * 4;
      set(im, x0 + x, y0 + y, colour.map((c, i) => Math.round(im.data[p + i] + ((c - im.data[p + i]) * hit) / 16)) as RGB);
    }
  }
}

const around = (pixels: number[], W: number): Box => {
  let l = Infinity, t = Infinity, r = -1, b = -1;
  for (const p of pixels) {
    const x = p % W, y = (p - x) / W;
    l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
  }
  return [l, t, r - l + 1, b - t + 1];
};

/**
 * A dot in the paper's colour is only an outline, and so is a letter "O". Such a series keeps
 * the circles it already has, and is never touched, so lettering cannot be turned into data.
 */
const paperColoured = (s: Swatch) => deltaE76(s.lab, toLab(...s.background)) < 12;

interface Dot { series: number; x: number; y: number }

/**
 * Finds the dots of a dot map or scatter graph, using the size of the dot in the key.
 * Undefined when the key is not made of small dots. `missed` lists series with marks left over.
 */
function findDots(im: Raster, spec: FigureSpec, { swatches, measured }: Reading): { dots: Dot[]; radius: number; missed: number[] } | undefined {
  if (spec.kind !== "map") return undefined;
  const sizes = swatches.map(({ bounds: [, , w, h] }) => [w - 4, h - 4]); // bounds carry a margin of two
  if (sizes.some(([w, h]) => Math.max(w, h) > 16 || Math.abs(w - h) > 3)) return undefined;
  const W = im.width, dots: Dot[] = [], missed: number[] = [];
  swatches.forEach((s, series) => {
    if (paperColoured(s)) return; // stays as it is
    const own: number[] = []; // the fill of the key's dot, without its outline
    const [x0, y0, w, h] = s.bounds;
    for (let y = y0 + 2; y < y0 + h - 2; y++) for (let x = x0 + 2; x < x0 + w - 2; x++) {
      const i = (y * W + x) * 4;
      if (deltaE76(toLab(im.data[i], im.data[i + 1], im.data[i + 2]), s.lab) <= 14) own.push(y * W + x);
    }
    const fill = touching(own, W).sort((a, b) => b.length - a.length)[0] ?? [];
    const [, , fw, fh] = around(fill, W);
    const pixels: number[] = [];
    measured.masks[series].forEach((v, p) => { if (v) pixels.push(p); });
    // Must look like the key's dot, outline included, so nothing else is redrawn as data.
    const kx = x0 + (w - 1) / 2, ky = y0 + (h - 1) / 2, reach = Math.max(...sizes[series]) / 2;
    const like = (cx: number, cy: number) => {
      const lab = (x: number, y: number) => {
        const i = (Math.round(y) * W + Math.round(x)) * 4;
        return toLab(im.data[i], im.data[i + 1], im.data[i + 2]);
      };
      let n = 0, same = 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        if (Math.hypot(dx, dy) > reach) continue;
        n++;
        const want = lab(kx + dx, ky + dy);
        search: for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          if (deltaE76(want, lab(cx + dx + i, cy + dy + j)) < 25) { same++; break search; }
        }
      }
      return same >= n * 0.92;
    };
    const before = dots.length;
    let left = 0;
    for (const g of touching(pixels, W)) {
      const [x, y, gw, gh] = around(g, W);
      const fits = Math.abs(gw - fw) <= Math.max(2, fw * 0.3) && Math.abs(gh - fh) <= Math.max(2, fh * 0.3) && g.length >= fill.length * 0.6 && like(x + (gw - 1) / 2, y + (gh - 1) / 2);
      if (fits) dots.push({ series, x: x + (gw - 1) / 2, y: y + (gh - 1) / 2 });
      else if (g.length >= fill.length * 0.6 && chroma(s.lab) > 15) left++;
    }
    if (left || dots.length === before) missed.push(series);
  });
  return { dots, radius: Math.max(...sizes.flat()) / 2, missed };
}

/** Replaces a dot with an outlined shape of about the same size. */
function reshape(im: Raster, k: number, cx: number, cy: number, r: number, fill: RGB) {
  const ring = new Map<string, number>();
  const W = im.width, get = (x: number, y: number) => [...im.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)] as unknown as RGB;
  const each = (from: number, to: number, f: (x: number, y: number) => void) => {
    for (let y = Math.floor(cy - to); y <= cy + to; y++) for (let x = Math.floor(cx - to); x <= cx + to; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= from && d <= to && x >= 0 && y >= 0 && x < W && y < im.height) f(x, y);
    }
  };
  each(r + 1.5, r + 3.5, (x, y) => { const c = get(x, y).map((v) => v & ~7).join(); ring.set(c, (ring.get(c) ?? 0) + 1); });
  const ground = [...ring].sort((a, b) => b[1] - a[1])[0][0].split(",").map((v) => +v | 7) as unknown as RGB;
  each(0, r + 1, (x, y) => set(im, x, y, ground));
  stamp(im, k, cx, cy, r - 0.5, fill, [20, 20, 20], true);
}

/** The part of an area that may carry a pattern: a thin plain rim, and room around printed letters. */
function clearOfLettering(mask: Uint8Array, W: number, H: number): Uint8Array {
  const out = erodeMask(mask, W, H, 1);
  const filled = closeMask(mask, W, H, 6);
  const R = 5;
  const gaps: number[] = [];
  for (let p = 0; p < mask.length; p++) if (filled[p] && !mask[p]) gaps.push(p);
  // Borders, grid lines and coasts are long or flat; letters are neither, and only they need room.
  const letters = touching(gaps, W).filter((g) => {
    const [, , w, h] = around(g, W);
    if (w <= 3 || h <= 3 || h > 26 || w > 160) return false;
    // Lettering sits inside the area. A strip with something else on its far side is an edge.
    const own = new Set(g), beside = new Set<number>();
    for (const p of g) for (const d of [-2, 2, -2 * W, 2 * W]) if (!own.has(p + d)) beside.add(p + d);
    let inside = 0;
    for (const p of beside) inside += mask[p] ?? 0;
    return inside >= beside.size * 0.85;
  }).flat();
  for (const p of letters) {
    const x = p % W, y = (p - x) / W;
    let near = 0; // a lone speck is noise, a cluster is lettering
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) near += filled[p + j * W + i] && !mask[p + j * W + i] ? 1 : 0;
    if (near < 5) continue;
    for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) out.fill(0, j * W + Math.max(0, x - R), j * W + Math.min(W, x + R + 1));
  }
  return out;
}

/**
 * Adds a second, colour-free signal to the figure and its key. No text is added, so no answer
 * is given away. `unmarked` lists series whose marks are too small or thin to carry the signal:
 * changing the key alone would not help the reader.
 */
export function repair(im: Raster, spec: FigureSpec): { image: Raster; unmarked: string[] } {
  const reading = readFigure(im, spec), { swatches, measured } = reading;
  const unmarked = new Set<string>();
  const done = (image: Raster) => ({ image, unmarked: [...unmarked] });
  const out = copy(im);

  if (spec.kind === "line") {
    const span = spec.axis!;
    const toY = (v: number) => span.y0 + ((v - span.v0) * (span.y1 - span.y0)) / (span.v1 - span.v0);
    const radius = Math.max(5, Math.min(7, Math.min(...swatches.map((s) => s.bounds[2])) / 5));
    swatches.forEach((s, k) => {
      spec.categories!.forEach((c, i) => {
        const v = measured.values[k][i];
        if (!Number.isNaN(v)) stamp(out, k, c.x, toY(v), radius, s.color, s.background);
      });
      const [x, y, w, h] = s.bounds;
      stamp(out, k, x + w / 2 - 0.5, y + h / 2 - 0.5, radius, s.color, s.background);
    });
    return done(out);
  }

  const found = findDots(im, spec, reading);
  if (found) {
    const { dots, radius, missed } = found;
    const order = swatches.map((_, k) => k).sort((a, b) => +paperColoured(swatches[b]) - +paperColoured(swatches[a]));
    const shape = swatches.map((_, k) => order.indexOf(k)); // shape 0 is the circle
    for (const d of dots) reshape(out, shape[d.series], d.x, d.y, radius, swatches[d.series].color);
    swatches.forEach((s, k) => {
      if (paperColoured(s)) return;
      const [x, y, w, h] = s.bounds;
      reshape(out, shape[k], x + (w - 1) / 2, y + (h - 1) / 2, radius, s.color);
    });
    for (const k of missed) unmarked.add(spec.series[k].label);
    for (const p of spec.points ?? []) {
      const at = measured.at.get(p.label);
      if (at !== undefined && paperColoured(swatches[at])) continue;
      if (!dots.some((d) => Math.hypot(d.x - p.x, d.y - p.y) <= radius + 2)) unmarked.add(p.label);
    }
    return done(out);
  }

  const patterns = choosePatterns(swatches);
  swatches.forEach((s, i) => {
    const k = patterns[i];
    if (!k) return;
    const ink = inkFor(s, swatches);
    const mask = clearOfLettering(measured.masks[i], im.width, im.height);
    const inked = new Uint8Array(mask.length);
    for (let p = 0; p < mask.length; p++) {
      const x = p % im.width, y = Math.floor(p / im.width);
      if (mask[p] && hatch(k, x, y)) { set(out, x, y, ink); inked[p] = 1; }
    }
    // The pattern must be on, or right beside, nearly all of what this series draws.
    const marks = measured.masks[i], near = spread(inked, im.width, im.height, 9);
    let covered = 0;
    marks.forEach((v, p) => { if (v && near[p]) covered++; });
    if (covered < measured.pixels[i] * 0.85) unmarked.add(spec.series[i].label);
    for (const point of spec.points ?? []) {
      const p = Math.round(point.y) * im.width + Math.round(point.x);
      if (measured.at.get(point.label) === i && !near[p]) unmarked.add(point.label);
    }
    const [x0, y0, w, h] = s.bounds;
    for (let y = y0 + 2; y < y0 + h - 2; y++) for (let x = x0 + 2; x < x0 + w - 2; x++) if (hatch(k, x, y)) set(out, x, y, ink);
  });
  return done(out);
}

export interface RepairReport {
  image: Raster;
  /** The same examination, run again on the repaired pixels. */
  results: Result[];
  before: Answer;
  after: Answer;
  /** The answer and every measured value are what they were. */
  answerKept: boolean;
  /** Series or places whose marks could not carry the new signal. These need redrawing by hand. */
  unmarked: string[];
  passed: boolean;
}

export function repairAndRetest(im: Raster, spec: FigureSpec, conditions: Condition[]): RepairReport {
  const { image, unmarked } = repair(im, spec);
  const close = spec.kind === "line" ? 0 : SEE_THROUGH;
  const identity = spec.series.map((_, i) => i);
  const first = readFigure(im, spec), old = first.measured;
  const before = answer(spec, old, identity);
  const reading = readFigure(image, spec, close, first.swatches);
  let after: Answer;
  try { after = answer(spec, reading.measured, identity); } catch {
    // The repaired copy can no longer be measured, so it must not be offered as fixed.
    return { image, results: conditions.map((c) => examine(image, spec, c, close, reading)), before, after: before, answerKept: false, unmarked, passed: false };
  }
  // Every value on the figure must still read the same, not only the one that was asked about.
  const now = reading.measured, valuesKept = old.values.every((row, s) => row.every((v, c) => Number.isNaN(v) || Math.abs(v - now.values[s][c]) <= old.tolerance * 1.5));
  // A place keeps its colour around it. Its exact middle can be paper now, when the new shape is an outline.
  const placesKept = (spec.points ?? []).every(({ label, x, y }) => {
    const s = old.at.get(label);
    if (s === undefined) return true;
    for (let v = Math.max(0, Math.round(y) - 7); v <= Math.min(im.height - 1, y + 7); v++) for (let u = Math.max(0, Math.round(x) - 7); u <= Math.min(im.width - 1, x + 7); u++) if (now.masks[s][v * im.width + u]) return true;
    return false;
  });
  const dataKept = valuesKept && placesKept;
  const answerKept = dataKept && sameAnswer(before, after, old.tolerance * 1.5);
  const results = conditions.map((c) => examine(image, spec, c, close, reading));
  return { image, results, before, after, answerKept, unmarked, passed: answerKept && !unmarked.length && results.every((r) => r.verdict === "safe") };
}
