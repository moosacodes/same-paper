import { chroma, CONDITIONS, deltaE00, deltaE76, toLab, type Condition, type Lab, type Transform } from "./color.ts";
import {
  answer, closeMask, maskSeries, measure, readSwatch, sameAnswer, TooCloseError, UnreadableError,
  type Measured, type Swatch,
} from "./read.ts";
import { lightFall, MOST_FALL, UNEVEN } from "./light.ts";
import type { Answer, Box, FigureSpec, Raster, Result, Verdict } from "./types.ts";

/**
 * Thresholds, in CIEDE2000 units. These are design choices, not measured human limits.
 * About 2 is noticeable when two large patches touch. A key and its marks are small and
 * far apart, and paper adds noise, so the bar for "can be matched" is much higher.
 */
export const LIMITS = {
  same: 5, // at or below: treated as indistinguishable
  distinct: 12, // at or above: treated as reliably distinguishable
  // How much of the most telling part of the key must differ. A strong difference counts even
  // when small (a marker); a weak one must cover more, or compression noise would qualify.
  strongShare: 0.08,
  weakShare: 0.2,
  // A strong difference too small to rely on, but too real to call the twins identical.
  traceShare: 0.03,
};

export const copy = (im: Raster): Raster => ({ width: im.width, height: im.height, data: new Uint8ClampedArray(im.data) });

export function applyCondition(im: Raster, transform: Transform): Raster {
  const out = copy(im);
  for (let i = 0; i < out.data.length; i += 4) {
    const [r, g, b] = transform(im.data[i], im.data[i + 1], im.data[i + 2]);
    out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b;
  }
  return out;
}

const off = (im: Raster, x: number, y: number, s: Swatch) => {
  const i = (y * im.width + x) * 4;
  return Math.max(Math.abs(im.data[i] - s.color[0]), Math.abs(im.data[i + 1] - s.color[1]), Math.abs(im.data[i + 2] - s.color[2]));
};

/** Pictures inside a PDF are often JPEGs, whose flat colours wander by up to about this much. */
const GRAIN = 16;

/** A key square filled with one colour, without a pattern. */
function plain(im: Raster, s: Swatch): boolean {
  const [x, y, w, h] = s.bounds, rim = 5; // the margin of two, the outline and its soft edge
  if (w < rim * 2 + 4 || h < rim * 2 + 4) return false;
  for (let j = y + rim; j < y + h - rim; j++) for (let i = x + rim; i < x + w - rim; i++) if (off(im, i, j, s) > GRAIN) return false;
  return true;
}

/** The twin: the same figure with two key entries exchanged. Every other pixel is untouched. */
export function makeTwin(im: Raster, a: Swatch, b: Swatch): Raster {
  const out = copy(im);
  const fill = ([x, y, w, h]: Box, c: readonly number[]) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.data.set([...c, 255], (j * im.width + i) * 4);
  };
  // Cells of a strip can differ in width, so their colours are exchanged and their edges stay put.
  if (a.joined && b.joined) { fill(a.bounds, b.color); fill(b.bounds, a.color); return out; }
  // Two plain squares of one size: exchange the colours inside. Moving the squares would leave a rim wherever
  // their outlines fall differently between pixels, and that rim would pass for a visible difference.
  if (Math.abs(a.bounds[2] - b.bounds[2]) <= 2 && Math.abs(a.bounds[3] - b.bounds[3]) <= 2 && plain(im, a) && plain(im, b)) {
    for (const [s, c] of [[a, b.color], [b, a.color]] as const) {
      const [x, y, w, h] = s.bounds;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (off(im, i, j, s) <= GRAIN) out.data.set([...c, 255], (j * im.width + i) * 4);
    }
    return out;
  }
  for (const s of [a, b]) fill(s.bounds, s.background);
  const paste = (from: Box, to: Box) => {
    const dx = Math.round(to[0] + to[2] / 2 - from[0] - from[2] / 2);
    const dy = Math.round(to[1] + to[3] / 2 - from[1] - from[3] / 2);
    for (let j = from[1]; j < from[1] + from[3]; j++) {
      for (let i = from[0]; i < from[0] + from[2]; i++) {
        const tx = i + dx, ty = j + dy;
        if (tx < 0 || ty < 0 || tx >= im.width || ty >= im.height) continue;
        const s = (j * im.width + i) * 4;
        out.data.set(im.data.subarray(s, s + 4), (ty * im.width + tx) * 4);
      }
    }
  };
  paste(a.bounds, b.bounds);
  paste(b.bounds, a.bounds);
  return out;
}

/**
 * Largest local share of the key artwork that looks different between the paper and its twin.
 * Each pixel may match a neighbour one pixel away, so soft edges do not count as evidence.
 * A pixel counts as artwork if either version draws something there: a white hatch line is
 * a gap in one version and solid colour in the other.
 */
export function visibleShare(im: Raster, twin: Raster, swatches: Swatch[], transform: Transform, limit: number): number {
  const W = im.width;
  const rgb = (r: Raster, x: number, y: number) => {
    const i = (y * W + x) * 4;
    return [r.data[i], r.data[i + 1], r.data[i + 2]] as const;
  };
  let worst = 0;
  for (const s of swatches) {
    const bg = toLab(...s.background);
    const [x0, y0, w, h] = s.bounds;
    const seen = [im, twin].map((r) => {
      const out: (Lab | undefined)[] = [];
      for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) {
        out.push(x < 0 || y < 0 || x >= W || y >= im.height ? undefined : toLab(...transform(...rgb(r, x, y))));
      }
      return out;
    });
    const drawn = (r: Raster, x: number, y: number) => deltaE76(toLab(...rgb(r, x, y)), bg) > 12;
    const ink = new Uint8Array(w * h);
    const differs = [new Uint8Array(w * h), new Uint8Array(w * h)];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!drawn(im, x0 + x, y0 + y) && !drawn(twin, x0 + x, y0 + y)) continue;
        ink[y * w + x] = 1;
        const at = (y + 1) * (w + 2) + x + 1;
        for (const k of [0, 1]) {
          const p = seen[k][at]!, other = seen[1 - k];
          let match = false;
          for (let j = -1; j <= 1 && !match; j++) for (let i = -1; i <= 1 && !match; i++) {
            const q = other[at + j * (w + 2) + i];
            match = q !== undefined && deltaE00(p, q) <= limit;
          }
          if (!match) differs[k][y * w + x] = 1;
        }
      }
    }
    // Judge the most telling square of the key, so a small marker is not averaged away by a long line.
    const side = Math.min(w, h);
    for (let y = 0; y + side <= h; y++) for (let x = 0; x + side <= w; x++) {
      let n = 0, a = 0, b = 0;
      for (let j = y; j < y + side; j++) for (let i = x; i < x + side; i++) {
        const p = j * w + i;
        n += ink[p]; a += differs[0][p]; b += differs[1][p];
      }
      if (n >= 12) worst = Math.max(worst, a / n, b / n);
    }
  }
  return worst;
}

type Tier = "same" | "close" | "distinct";

function compareTwins(im: Raster, twin: Raster, pair: Swatch[], condition: Condition) {
  const tiers = CONDITIONS[condition].map((transform) => {
    const strict = visibleShare(im, twin, pair, transform, LIMITS.same);
    const clear = visibleShare(im, twin, pair, transform, LIMITS.distinct);
    const tier: Tier = clear >= LIMITS.strongShare ? "distinct" : strict >= LIMITS.weakShare || clear >= LIMITS.traceShare ? "close" : "same";
    const deltaE = deltaE00(toLab(...transform(...pair[0].color)), toLab(...transform(...pair[1].color)));
    return { tier, strict, deltaE };
  });
  const tier: Tier = tiers.every((t) => t.tier === tiers[0].tier) ? tiers[0].tier : "close";
  return { tier, visible: Math.max(...tiers.map((t) => t.strict)), deltaE: Math.max(...tiers.map((t) => t.deltaE)) };
}

/** Does the layout follow the key's order? Many tools draw it that way, so a student could guess. */
function orderClue(spec: FigureSpec, m: Measured, swatches: Swatch[], W: number, [i, j]: [number, number]): boolean {
  const spread = (k: 0 | 1) => {
    const v = swatches.map((s) => s.bounds[k]);
    return Math.max(...v) - Math.min(...v);
  };
  const axis = spread(1) >= spread(0) ? 1 : 0;
  const keyOrder = swatches.map((_, k) => k).sort((a, b) => swatches[a].bounds[axis] - swatches[b].bounds[axis]);
  const first = keyOrder.indexOf(i) < keyOrder.indexOf(j) ? i : j;
  const second = first === i ? j : i;

  if (spec.kind === "bar") {
    const centre = (mask: Uint8Array, c: { x: number; w?: number }): [number, number] | undefined => {
      const half = (c.w ?? 40) / 2;
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < mask.length / W; y++) {
        for (let x = Math.ceil(c.x - half); x < c.x + half; x++) if (mask[y * W + x]) { sx += x; sy += y; n++; }
      }
      return n ? [sx / n, sy / n] : undefined;
    };
    let seen = 0, follows = 0;
    for (const c of spec.categories ?? []) {
      const a = centre(m.masks[first], c), b = centre(m.masks[second], c);
      if (!a || !b) continue;
      seen++;
      if (Math.abs(a[0] - b[0]) > 3 ? a[0] < b[0] : a[1] < b[1]) follows++;
    }
    return seen > 0 && follows === seen;
  }
  if (spec.kind === "area") {
    // Stacked in key order: count the columns where the earlier entry is drawn above the later one.
    let seen = 0, follows = 0;
    const [x0, y0, w, h] = spec.plot;
    for (let x = Math.ceil(x0); x < x0 + w; x++) {
      const middle = [first, second].map((k) => {
        let sum = 0, n = 0;
        for (let y = Math.ceil(y0); y < y0 + h; y++) if (m.masks[k][y * W + x]) { sum += y; n++; }
        return n ? sum / n : NaN;
      });
      if (middle.some(Number.isNaN)) continue;
      seen++;
      if (middle[0] < middle[1]) follows++;
    }
    return seen > 0 && follows >= seen * 0.9;
  }
  if (spec.kind === "pie") {
    let cx = 0, cy = 0, n = 0;
    const sums = m.masks.map((mask) => {
      let sx = 0, sy = 0, c = 0;
      mask.forEach((v, p) => { if (v) { sx += p % W; sy += Math.floor(p / W); c++; } });
      cx += sx; cy += sy; n += c;
      return [sx / c, sy / c];
    });
    cx /= n; cy /= n;
    const followsKey = (from: number, direction: number) => {
      const angle = sums.map(([x, y]) => {
        const clockwise = Math.atan2(x - cx, cy - y) - from;
        return ((clockwise * direction) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      });
      return keyOrder.every((k, r) => r === 0 || angle[keyOrder[r - 1]] < angle[k]);
    };
    // Spreadsheets start at twelve o'clock and go clockwise; plotting libraries often start at three and go back.
    return followsKey(0, 1) || followsKey(Math.PI / 2, -1);
  }
  return false;
}

/**
 * On a patterned key entry the pattern's ink can cover as much as the entry's own colour, and be taken for it.
 * The entry keeps the colour it had, provided that colour is still plainly there.
 */
function underPattern(im: Raster, now: Swatch, before?: Swatch): Swatch {
  if (!before || deltaE76(now.lab, before.lab) <= 8) return now;
  const [x0, y0, w, h] = before.bounds;
  let same = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const i = (y * im.width + x) * 4;
    if (deltaE76(toLab(im.data[i], im.data[i + 1], im.data[i + 2]), before.lab) <= 8) same++;
  }
  return same >= w * h * 0.25 ? before : now;
}

export interface Reading { swatches: Swatch[]; measured: Measured }

/** `known` are the key entries before a pattern was added. */
export function readFigure(im: Raster, spec: FigureSpec, close = 0, known?: Swatch[]): Reading {
  const swatches = spec.series.map((s, i) => underPattern(im, readSwatch(im, s.swatch, s.label, spec.kind === "line"), known?.[i]));
  let masks = maskSeries(im, spec.plot, swatches);
  if (close) masks = masks.map((m) => closeMask(m, im.width, im.height, close));
  return { swatches, measured: measure(im, spec, masks, swatches) };
}

export function examine(im: Raster, spec: FigureSpec, condition: Condition, close = 0, reading?: Reading): Result {
  const result = (verdict: Verdict, reason: Result["reason"], detail: string, rest: Partial<Result> = {}): Result =>
    ({ condition, verdict, reason, detail, ...rest });
  try {
    const { swatches, measured } = reading ?? readFigure(im, spec, close);
    if (swatches.every((s) => chroma(s.lab) < 8)) {
      return result("safe", "no-colour-used", "The key relies on line style or shade, not colour, so losing colour changes nothing.");
    }
    for (let i = 0; i < swatches.length; i++) for (let j = 0; j < i; j++) {
      if (deltaE76(swatches[i].lab, swatches[j].lab) < 8) {
        return result("uncertain", "unreadable", `${spec.series[j].label} and ${spec.series[i].label} share a colour in the key, so they cannot be measured apart.`);
      }
    }
    const missing = measured.pixels.findIndex((n) => n < 20);
    // Reading one place on a map does not need every key entry to be used somewhere on it.
    if (missing >= 0 && spec.question.op.type !== "seriesAt") {
      return result("uncertain", "series-not-found", `The key colour for ${spec.series[missing].label} was not found in the figure.`);
    }
    const identity = spec.series.map((_, i) => i);
    const original = answer(spec, measured, identity);

    let worst: Result | undefined;
    let mattered = false;
    let labelled = false;
    const severity = { safe: 0, uncertain: 1, broken: 2 };
    for (let i = 0; i < identity.length; i++) {
      for (let j = i + 1; j < identity.length; j++) {
        const swapped = [...identity];
        [swapped[i], swapped[j]] = [j, i];
        let other: Answer | undefined;
        try {
          other = answer(spec, measured, swapped);
        } catch (e) {
          if (!(e instanceof TooCloseError || e instanceof UnreadableError)) throw e;
        }
        if (other && sameAnswer(original, other, measured.tolerance)) continue;
        mattered = true;
        if (spec.series[i].directLabel && spec.series[j].directLabel) { labelled = true; continue; }
        const image = makeTwin(im, swatches[i], swatches[j]);
        const seen = compareTwins(im, image, [swatches[i], swatches[j]], condition);
        if (seen.tier === "distinct") continue;
        const names = `${spec.series[i].label} and ${spec.series[j].label}`;
        if (!other) {
          worst ??= result("uncertain", "twin-unclear", `${names} are hard to tell apart, but exchanging them gives no clear second answer.`, { answer: original });
          continue;
        }
        const rest = { answer: original, twin: { pair: [i, j] as [number, number], image, answer: other, visible: seen.visible, deltaE: seen.deltaE } };
        const found = seen.tier === "close"
          ? result("uncertain", "close", `${names} differ slightly. Some readers may not be able to match them to the key.`, rest)
          : orderClue(spec, measured, swatches, im.width, [i, j])
            ? result("uncertain", "order-clue", `${names} look the same, but the figure follows the order of the key, so a student could guess.`, rest)
            : result("broken", "indistinguishable", `${names} look the same, and exchanging them changes the answer.`, rest);
        if (!worst || worst.reason === "twin-unclear" || severity[found.verdict] > severity[worst.verdict]) worst = found;
      }
    }
    if (worst) return worst;
    if (labelled) return result("safe", "labelled-directly", "The names are written on the figure itself.", { answer: original });
    // Two copies of one colour can differ here only because of the light, so "still distinct" would mean nothing.
    if (mattered && condition !== "color" && lightFall(im) > MOST_FALL) return result("uncertain", "unreadable", UNEVEN, { answer: original });
    return mattered
      ? result("safe", "still-distinct", "The answer depends on the key, and the key can still be read.", { answer: original })
      : result("safe", "legend-not-needed", "Exchanging any two key entries leaves the answer unchanged.", { answer: original });
  } catch (e) {
    if (e instanceof TooCloseError) return result("uncertain", "too-close-to-call", e.message);
    if (e instanceof UnreadableError) return result("uncertain", "unreadable", e.message);
    throw e;
  }
}
