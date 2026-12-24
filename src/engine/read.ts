import { chroma, deltaE76, toLab, type Lab, type RGB } from "./color.ts";
import type { Answer, Box, FigureSpec, Raster } from "./types.ts";

export interface Swatch {
  color: RGB;
  lab: Lab;
  background: RGB;
  /** One cell of a key whose squares touch, so there is no paper around it. */
  joined?: true;
  /** Tight bounds of the swatch artwork, including soft edges. */
  bounds: Box;
}

export class UnreadableError extends Error {}

/** Largest Lab distance at which a pixel still counts as a series' own colour. */
const SAME_INK = 14;

const px = (im: Raster, x: number, y: number): RGB => {
  const i = (y * im.width + x) * 4;
  return [im.data[i], im.data[i + 1], im.data[i + 2]];
};

const clip = (im: Raster, [x, y, w, h]: Box): Box => {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  return [x0, y0, Math.min(im.width, Math.ceil(x + w)) - x0, Math.min(im.height, Math.ceil(y + h)) - y0];
};

/** Average of the most common colour, grouped coarsely so compression noise does not split it. */
function commonest(pixels: RGB[]): { color: RGB; count: number }[] {
  const bins = new Map<number, [number, number, number, number]>();
  for (const [r, g, b] of pixels) {
    const key = ((r + 8) >> 4 << 10) | ((g + 8) >> 4 << 5) | ((b + 8) >> 4);
    const e = bins.get(key) ?? [0, 0, 0, 0];
    e[0] += r; e[1] += g; e[2] += b; e[3]++;
    bins.set(key, e);
  }
  return [...bins.values()]
    .map((e) => ({ color: [e[0] / e[3], e[1] / e[3], e[2] / e[3]].map(Math.round) as RGB, count: e[3] }))
    .sort((a, b) => b.count - a.count);
}

export function readSwatch(im: Raster, box: Box, label: string, strokes = false): Swatch {
  const [x0, y0, w, h] = clip(im, box);
  if (w < 3 || h < 3) throw new UnreadableError(`The key entry for ${label} is outside the image.`);
  const edge: RGB[] = [], all: RGB[] = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const p = px(im, x, y);
      all.push(p);
      if (x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1) edge.push(p);
    }
  }
  const background = commonest(edge)[0].color;
  const bgLab = toLab(...background);
  // A box whose edge is a strong colour lies inside a cell of a strip, not around a separate key square.
  const inside = !strokes && (bgLab[0] < 80 || chroma(bgLab) > 20) ? readJoined(im, [x0, y0, w, h]) : undefined;
  if (inside) return inside;
  const solid = strokes ? undefined : readFilled(im, [x0, y0, w, h], bgLab); // line keys are strokes, not shapes
  if (solid) return { color: solid.color, lab: toLab(...solid.color), background, bounds: solid.bounds };

  const inks = commonest(all.filter((p) => deltaE76(toLab(...p), bgLab) > 12));
  const total = inks.reduce((n, c) => n + c.count, 0);
  if (total < 12) {
    const cell = strokes ? undefined : readJoined(im, [x0, y0, w, h]);
    if (cell) return cell;
    throw new UnreadableError(`No colour was found in the key entry for ${label}.`);
  }
  // Prefer the most colourful substantial ink: stray label text is black or gray.
  let main = inks.filter((c) => c.count >= total * (strokes ? 0.03 : 0.08));
  if (strokes) {
    // Compression tints the paper around a thin line. The line itself is what stands out most.
    const far = (c: { color: RGB }) => deltaE76(toLab(...c.color), bgLab), most = Math.max(...main.filter((c) => chroma(toLab(...c.color)) > 10).map(far), 0);
    main = main.filter((c) => far(c) >= most * 0.4);
  }
  main.sort((a, b) => chroma(toLab(...b.color)) - chroma(toLab(...a.color)) || b.count - a.count);
  const vivid = main[0] ?? inks[0];
  const shade = (chroma(toLab(...vivid.color)) > 10 ? vivid : inks[0]).color;
  const color = strokes ? fullInk(all, shade, background) : shade;
  const lab = toLab(...color);

  // Start from pixels in the key colour, then take in the faint or smeared parts of the same
  // artwork. Small gaps are bridged, so dashes stay together; label text sits further away.
  const gap = Math.max(2, Math.round(w * 0.14));
  const vividKey = chroma(lab) > 20;
  const drawn = new Uint8Array(w * h);
  let queue: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = toLab(...px(im, x0 + x, y0 + y));
    if (deltaE76(p, lab) <= SAME_INK) { drawn[y * w + x] = 2; queue.push(y * w + x); }
    else if (deltaE76(p, bgLab) > 12 && !(vividKey && chroma(p) < 8)) drawn[y * w + x] = 1;
  }
  queue = substantial(queue, w);
  const keep = new Set(queue);
  drawn.forEach((v, p) => { if (v === 2 && !keep.has(p)) drawn[p] = 1; });
  const rows = queue.map((p) => Math.floor(p / w)), cols = queue.map((p) => p % w);
  const top = Math.min(...rows), bottom = Math.max(...rows);
  const left = Math.min(...cols), right = Math.max(...cols);
  let inked = 0; // any ink, since compression can shift the colour inside a solid block
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) if (drawn[y * w + x]) inked++;
  // A solid block is already complete; growing it could only pick up neighbouring text.
  if (bottom - top >= 7 && inked >= (bottom - top + 1) * (right - left + 1) * 0.9) queue.length = 0;
  while (queue.length) {
    const p = queue.pop()!, cx = p % w, cy = (p - cx) / w;
    for (let y = Math.max(0, cy - 2, top - 2); y <= Math.min(h - 1, cy + 2, bottom + 2); y++) {
      for (let x = Math.max(0, cx - gap); x <= Math.min(w - 1, cx + gap); x++) {
        if (drawn[y * w + x] === 1) { drawn[y * w + x] = 2; queue.push(y * w + x); }
      }
    }
  }
  let l = Infinity, t = Infinity, r = -1, b = -1;
  drawn.forEach((v, p) => {
    if (v !== 2) return;
    const x = x0 + (p % w), y = y0 + Math.floor(p / w);
    l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
  });
  const bounds = clip(im, [l - 2, t - 2, r - l + 5, b - t + 5]);
  return { color, lab, background, bounds };
}

/** A thin line is mostly soft edge, so its commonest shade can be a faded one. Follows that shade away from the paper to the full ink. */
function fullInk(pixels: RGB[], shade: RGB, paper: RGB): RGB {
  const way = shade.map((v, k) => v - paper[k]), size = Math.hypot(...way), pale = chroma(toLab(...shade));
  const along = pixels.flatMap((p) => {
    const d = p.map((v, k) => v - paper[k]), t = d.reduce((a, v, k) => a + v * way[k], 0) / size, off = Math.sqrt(Math.max(0, d.reduce((a, v) => a + v * v, 0) - t * t));
    // Black label text lies in another direction from the paper, or has less colour than the line.
    return t >= size * 0.9 && off <= t * 0.25 && chroma(toLab(...p)) >= pale * 0.8 ? [{ p, t }] : [];
  }).sort((a, b) => b.t - a.t);
  const deepest = along.slice(0, Math.max(3, Math.round(along.length * 0.25)));
  const ink = [0, 1, 2].map((k) => Math.round(deepest.reduce((a, { p }) => a + p[k], 0) / deepest.length)) as RGB;
  return along.length >= 6 && deltaE76(toLab(...ink), toLab(...shade)) > SAME_INK / 2 ? ink : shade;
}

/**
 * Reads one cell of a key drawn as a strip, where the squares touch each other and no paper
 * separates them. The box must lie inside a single flat colour that ends nearby on at least
 * three sides, so a patch of tinted page is never taken for a key entry.
 */
function readJoined(im: Raster, [x0, y0, w, h]: Box): Swatch | undefined {
  if (w < 5 || h < 5) return undefined;
  const inner: RGB[] = [];
  for (let y = y0 + Math.floor(h * 0.2); y < y0 + h * 0.8; y++) for (let x = x0 + Math.floor(w * 0.2); x < x0 + w * 0.8; x++) inner.push(px(im, x, y));
  const color = [0, 1, 2].map((c) => inner.map((p) => p[c]).sort((a, b) => a - b)[inner.length >> 1]) as RGB;
  const lab = toLab(...color);
  const same = (x: number, y: number) => deltaE76(toLab(...px(im, x, y)), lab) <= SAME_INK / 2;
  if (inner.filter((p) => deltaE76(toLab(...p), lab) <= SAME_INK / 2).length < inner.length * 0.45) return undefined; // a repaired cell carries a pattern

  // Walk outwards from the middle until the colour stops. `end` is the last pixel inside the cell.
  const cx = x0 + (w >> 1), cy = y0 + (h >> 1), reach = Math.max(w, h);
  const pale = lab[0] > 92 && chroma(lab) < 8; // never step over the outline of a white cell onto the paper
  const walk = (dx: number, dy: number, start: number) => {
    const half = Math.floor((dx ? h : w) * 0.2);
    let last = -1;
    for (let d = 0; d <= start + reach; d++) {
      const x = cx + dx * d, y = cy + dy * d;
      if (x < 0 || y < 0 || x >= im.width || y >= im.height) return undefined;
      let hits = 0;
      for (let k = -half; k <= half; k++) {
        const u = x + (dx ? 0 : k), v = y + (dx ? k : 0);
        if (u >= 0 && v >= 0 && u < im.width && v < im.height && same(u, v)) hits++;
      }
      if (hits >= (2 * half + 1) * 0.3) last = d;
      else if (d - last > (pale ? 0 : 4)) return Math.max(0, last); // stripes of a pattern are at most four pixels thick
    }
    return undefined;
  };
  const sides = [walk(-1, 0, w >> 1), walk(1, 0, w >> 1), walk(0, -1, h >> 1), walk(0, 1, h >> 1)];
  if (sides.filter((s) => s !== undefined).length < 3) return undefined;

  const around: RGB[] = [];
  for (let y = Math.max(0, y0 - reach * 2); y < Math.min(im.height, y0 + h + reach * 2); y++) {
    for (let x = Math.max(0, x0 - reach * 2); x < Math.min(im.width, x0 + w + reach * 2); x++) {
      const p = px(im, x, y), l = toLab(...p);
      if (l[0] > 85 && chroma(l) < 12) around.push(p);
    }
  }
  if (!around.length) return undefined;
  const background = commonest(around)[0].color;
  // White cells count only when something closes all four sides.
  if (deltaE76(lab, toLab(...background)) <= 12 && sides.some((s) => s === undefined)) return undefined;
  const [l, r, t, b] = sides.map((s, i) => s ?? (i < 2 ? w >> 1 : h >> 1));
  return { color, lab, background, bounds: clip(im, [cx - l, cy - t, l + r + 1, t + b + 1]), joined: true };
}

/**
 * Reads a box or dot, with or without an outline. The fill is what matters, and it may be
 * white, so it is taken from the middle of the shape and not from the ink around it.
 */
function readFilled(im: Raster, [x0, y0, w, h]: Box, background: Lab): { color: RGB; bounds: Box } | undefined {
  const ink: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (deltaE76(toLab(...px(im, x0 + x, y0 + y)), background) > 12) ink.push(y * w + x);
  if (ink.length < 12) return undefined;
  const shape = touching(ink, w).sort((a, b) => b.length - a.length)[0];
  const cols = shape.map((p) => p % w), rows = shape.map((p) => Math.floor(p / w));
  const left = Math.min(...cols), top = Math.min(...rows);
  const bw = Math.max(...cols) - left + 1, bh = Math.max(...rows) - top + 1;
  if (bw < 7 || bh < 7 || bw > bh * 4 || bh > bw * 4) return undefined;

  const middle: RGB[] = [];
  for (let y = Math.floor(bh * 0.3); y < Math.ceil(bh * 0.7); y++) {
    for (let x = Math.floor(bw * 0.3); x < Math.ceil(bw * 0.7); x++) middle.push(px(im, x0 + left + x, y0 + top + y));
  }
  const color = [0, 1, 2].map((c) => middle.map((p) => p[c]).sort((a, b) => a - b)[middle.length >> 1]) as RGB;
  const lab = toLab(...color);
  const plain = (p: RGB) => deltaE76(toLab(...p), lab) <= SAME_INK;
  if (middle.filter(plain).length < middle.length * 0.9) return undefined; // patterned, or not one shape
  // A pale middle is a fill only if the outline closes around it; otherwise it is a gap.
  if (deltaE76(lab, background) <= 12) {
    const inked = new Set(shape), cx = left + (bw >> 1), cy = top + (bh >> 1);
    const hits = (dx: number, dy: number) => {
      for (let x = cx, y = cy; x >= left && x < left + bw && y >= top && y < top + bh; x += dx, y += dy) if (inked.has(y * w + x)) return true;
      return false;
    };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) if (!hits(dx, dy)) return undefined;
  }
  return { color, bounds: clip(im, [x0 + left - 2, y0 + top - 2, bw + 4, bh + 4]) };
}

/** Drops small touching groups of pixels, such as tinted specks that compression leaves in label text. */
function substantial(pixels: number[], w: number): number[] {
  const groups = touching(pixels, w);
  const biggest = Math.max(...groups.map((g) => g.length));
  return groups.filter((g) => g.length >= biggest * 0.15).flat();
}

export function touching(pixels: number[], w: number): number[][] {
  const left = new Set(pixels), groups: number[][] = [];
  for (const start of pixels) {
    if (!left.delete(start)) continue;
    const group = [start];
    for (let i = 0; i < group.length; i++) {
      const x = group[i] % w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const p = group[i] + dy * w + dx;
        if (x + dx >= 0 && x + dx < w && left.delete(p)) group.push(p);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** One mask per series: which pixels of the plot are drawn in that series' colour. */
export function maskSeries(im: Raster, plot: Box, swatches: Swatch[]): Uint8Array[] {
  const masks = swatches.map(() => new Uint8Array(im.width * im.height));
  const [x0, y0, w, h] = clip(im, plot);
  const cache = new Map<number, number>();
  // Bare paper belongs to no series, unless a series is itself drawn in the paper's colour.
  const papers = swatches.map((s) => toLab(...s.background)).filter((bg) => swatches.every((s) => deltaE76(bg, s.lab) > 6));
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (swatches.some(({ bounds: [bx, by, bw, bh] }) => x >= bx && x < bx + bw && y >= by && y < by + bh)) continue;
      const [r, g, b] = px(im, x, y);
      const key = (r << 16) | (g << 8) | b;
      let owner = cache.get(key);
      if (owner === undefined) {
        const lab = toLab(r, g, b);
        let best = SAME_INK;
        owner = -1;
        swatches.forEach((s, i) => {
          const d = deltaE76(lab, s.lab);
          if (d < best) { best = d; owner = i; }
        });
        if (papers.some((bg) => deltaE76(lab, bg) < best)) owner = -1;
        cache.set(key, owner);
      }
      if (owner >= 0) masks[owner][y * im.width + x] = 1;
    }
  }
  return masks;
}

/** Keeps only pixels at least r away from anything that is not part of the mask. */
export function erodeMask(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = r; y < height - r; y++) {
    next: for (let x = r; x < width - r; x++) {
      if (!mask[y * width + x]) continue;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (!mask[(y + j) * width + x + i]) continue next;
      out[y * width + x] = 1;
    }
  }
  return out;
}

/** Fills holes up to about 2r wide, so a hatch pattern does not change what is measured. */
export function closeMask(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, grow: boolean) => {
    const run = (input: Uint8Array, stride: number, length: number, lines: number, lineStride: number) => {
      const out = new Uint8Array(input.length);
      for (let n = 0; n < lines; n++) {
        let sum = 0;
        const at = (i: number) => (i < 0 || i >= length ? (grow ? 0 : 1) : input[n * lineStride + i * stride]);
        for (let i = -r; i < r; i++) sum += at(i);
        for (let i = 0; i < length; i++) {
          sum += at(i + r);
          out[n * lineStride + i * stride] = grow ? +(sum > 0) : +(sum === 2 * r + 1);
          sum -= at(i - r);
        }
      }
      return out;
    };
    return run(run(src, 1, width, height, width), width, height, width, 1);
  };
  return pass(pass(mask, true), false);
}

export interface Measured {
  masks: Uint8Array[];
  pixels: number[];
  /** values[series][category]; for a pie, a single share. NaN when nothing was found there. */
  values: number[][];
  /** Two readings closer than this cannot be ranked. */
  tolerance: number;
  /** For maps: which series' colour sits at each named point. */
  at: Map<string, number>;
  /** For maps: areas[series][region], in pixels, ignoring slivers and soft edges. */
  areas: number[][];
}

/** The series nearest to the typical colour at a point, for noisy scans. Undefined unless one is a clear match. */
function nearestAt(im: Raster, swatches: Swatch[], x: number, y: number): number | undefined {
  const near: RGB[] = [];
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    const cx = Math.round(x) + i, cy = Math.round(y) + j;
    if (cx >= 0 && cy >= 0 && cx < im.width && cy < im.height) near.push(px(im, cx, cy));
  }
  if (!near.length) return undefined;
  const middle = [0, 1, 2].map((c) => near.map((p) => p[c]).sort((a, b) => a - b)[near.length >> 1]) as RGB;
  const lab = toLab(...middle);
  const order = swatches.map((s, i) => [deltaE76(lab, s.lab), i]).sort((a, b) => a[0] - b[0]);
  return order[0][0] <= 22 && (order.length < 2 || order[1][0] >= order[0][0] * 1.8) ? order[0][1] : undefined;
}

export function measure(im: Raster, spec: FigureSpec, masks: Uint8Array[], swatches: Swatch[]): Measured {
  const W = im.width;
  const pixels = masks.map((m) => m.reduce((n, v) => n + v, 0));
  const at = new Map<string, number>();
  let values: number[][] = masks.map(() => []);
  let tolerance = 0;
  let areas: number[][] = [];

  if (spec.kind === "pie") {
    const total = pixels.reduce((a, b) => a + b, 0);
    values = pixels.map((n) => [(100 * n) / total]);
    tolerance = 1;
  } else if (spec.kind === "map" || spec.kind === "area") {
    for (const p of spec.points ?? []) {
      // Look right at the point first, so a small dot is not outvoted by what surrounds it.
      for (const [r, needed] of [[2, 8], [7, 40]]) {
        const votes = masks.map(() => 0);
        for (let y = Math.round(p.y) - r; y <= p.y + r; y++) {
          for (let x = Math.round(p.x) - r; x <= p.x + r; x++) {
            if (x >= 0 && y >= 0 && x < W && y < im.height) masks.forEach((m, i) => (votes[i] += m[y * W + x]));
          }
        }
        const best = votes.indexOf(Math.max(...votes));
        if (votes[best] >= needed) { at.set(p.label, best); break; }
      }
      const nearest = at.has(p.label) ? undefined : nearestAt(im, swatches, p.x, p.y);
      if (nearest !== undefined) at.set(p.label, nearest);
    }
    if (spec.regions) {
      areas = masks.map((m) => {
        const solid = erodeMask(m, W, im.height, 1);
        return spec.regions!.map(({ boxes }) => {
          const inside = new Set<number>(); // boxes may overlap
          for (const box of boxes) {
            const [x0, y0, w, h] = clip(im, box);
            for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (solid[y * W + x]) inside.add(y * W + x);
          }
          return inside.size;
        });
      });
    }
  } else {
    const { axis, categories } = spec;
    if (!axis || !categories?.length) throw new UnreadableError("The axes could not be read.");
    const perPixel = (axis.v1 - axis.v0) / (axis.y1 - axis.y0);
    tolerance = Math.abs(perPixel) * 4; // each reading can be off by about two pixels
    const [, py, , ph] = clip(im, spec.plot);
    const toValue = (y: number) => axis.v0 + (y - axis.y0) * perPixel;
    if (spec.kind === "bar" && isStacked(masks, W, categories, py, ph)) {
      values = stackedValues(masks, W, categories, py, ph, axis.y0).map((row) => row.map((n) => n * Math.abs(perPixel)));
      return { masks, pixels, values, tolerance, at, areas };
    }
    values = masks.map((m) => categories.map((c) => {
      const y = spec.kind === "line" ? lineY(m, W, c.x, py, ph) : barTop(m, W, c, py, ph);
      return y === undefined ? NaN : toValue(y);
    }));
  }
  return { masks, pixels, values, tolerance, at, areas };
}

function columnY(m: Uint8Array, W: number, x: number, py: number, ph: number): number | undefined {
  // A line is in one place in each column. Marks far from the largest group are strays from another line.
  let best: { sum: number; n: number } | undefined, group = { sum: 0, n: 0 }, last = -1e9;
  for (let y = py; y < py + ph; y++) if (m[y * W + x]) {
    if (y - last > 14) group = { sum: 0, n: 0 };
    group.sum += y + 0.5; group.n++; last = y;
    if (group.n > (best?.n ?? 0)) best = group;
  }
  return best && best.sum / best.n;
}

/** The marks within `reach` columns of x, without groups far smaller than the largest one: those are strays from another line. */
function withoutSpecks(m: Uint8Array, W: number, x: number, reach: number, py: number, ph: number): Uint8Array {
  const x0 = Math.max(0, x - reach), w = Math.min(W - 1, x + reach) - x0 + 1, GAP = 5, left = new Set<number>(), groups: number[][] = [];
  for (let v = 0; v < ph; v++) for (let u = 0; u < w; u++) if (m[(py + v) * W + x0 + u]) left.add(v * w + u);
  for (const first of left) {
    left.delete(first);
    const group = [first];
    for (const p of group) {
      const u = p % w, v = (p - u) / w;
      for (let b = Math.max(0, v - GAP); b <= Math.min(ph - 1, v + GAP); b++) for (let a = Math.max(0, u - GAP); a <= Math.min(w - 1, u + GAP); a++) if (left.delete(b * w + a)) group.push(b * w + a);
    }
    groups.push(group);
  }
  const out = new Uint8Array(m.length), largest = Math.max(0, ...groups.map((g) => g.length));
  for (const g of groups) if (g.length >= largest * 0.35) for (const p of g) out[(py + Math.floor(p / w)) * W + x0 + (p % w)] = 1;
  return out;
}

/** Reads the line at x. If another line covers it there, interpolates from both sides. */
function lineY(m: Uint8Array, W: number, cx: number, py: number, ph: number): number | undefined {
  const x = Math.floor(cx);
  m = withoutSpecks(m, W, x, 14, py, ph);
  const here = columnY(m, W, x, py, ph);
  if (here !== undefined) return here;
  const reach = 14;
  let l: [number, number] | undefined, r: [number, number] | undefined;
  for (let d = 1; d <= reach && !(l && r); d++) {
    const a = l ? undefined : columnY(m, W, x - d, py, ph);
    const b = r ? undefined : columnY(m, W, x + d, py, ph);
    if (a !== undefined) l = [d, a];
    if (b !== undefined) r = [d, b];
  }
  if (l && r) return (l[1] * r[0] + r[1] * l[0]) / (l[0] + r[0]);
  return (l ?? r)?.[1];
}

/**
 * First and last row of the longest marked stretch in a column. Gridlines and outlines can share the
 * colour of a gray series, but they are only a pixel or two thick, so short stretches do not count.
 */
function extent(m: Uint8Array, W: number, x: number, py: number, ph: number): [number, number] | undefined {
  let best: [number, number] | undefined, top = -1, last = -9;
  for (let y = py; y < py + ph; y++) {
    if (!m[y * W + x]) continue;
    if (y - last > 3) top = y;
    last = y;
    if (y - top >= 2 && (!best || y - top > best[1] - best[0])) best = [top, y];
  }
  return best;
}

type Slot = { x: number; w?: number };
const columns = (c: Slot) => {
  const half = (c.w ?? 40) / 2, out: number[] = [];
  for (let x = Math.ceil(c.x - half); x < c.x + half; x++) out.push(x);
  return out;
};

/** Bars are stacked when different series are drawn one above the other, not side by side. */
function isStacked(masks: Uint8Array[], W: number, categories: Slot[], py: number, ph: number): boolean {
  let shared = 0, marked = 0;
  for (const c of categories) {
    const counts = columns(c).map((x) => masks.map((m) => !!extent(m, W, x, py, ph)));
    if (masks.filter((_, s) => counts.filter((n) => n[s]).length >= 3).length < 2) continue;
    for (const n of counts) {
      const here = n.filter(Boolean).length;
      if (here) marked++;
      if (here > 1) shared++;
    }
  }
  return marked > 0 && shared > marked * 0.5;
}

/**
 * Height of each segment, in pixels. A series that is not in a bar counts as zero, but only when the
 * segments that were found fill the bar down to the axis: otherwise something was missed.
 */
function stackedValues(masks: Uint8Array[], W: number, categories: Slot[], py: number, ph: number, y0: number): number[][] {
  const out = masks.map(() => categories.map(() => NaN));
  categories.forEach((c, k) => {
    const found = masks.map((m) => {
      const spans = columns(c).flatMap((x) => { const e = extent(m, W, x, py, ph); return e ? [e] : []; });
      const mid = (i: 0 | 1) => spans.map((e) => e[i]).sort((a, b) => a - b)[spans.length >> 1];
      return spans.length >= 3 ? { top: mid(0), size: mid(1) - mid(0) + 1 } : undefined;
    });
    const drawn = found.filter((f) => f !== undefined);
    if (!drawn.length) return;
    const height = y0 - Math.min(...drawn.map((f) => f.top)), filled = drawn.reduce((n, f) => n + f.size, 0);
    const complete = Math.abs(height - filled) <= Math.max(4 * (drawn.length + 1), height * 0.1);
    found.forEach((f, s) => { out[s][k] = f ? f.size : complete ? 0 : NaN; });
  });
  return out;
}

function barTop(m: Uint8Array, W: number, c: { x: number; w?: number }, py: number, ph: number): number | undefined {
  const half = (c.w ?? 40) / 2;
  const tops: number[] = [];
  for (let x = Math.ceil(c.x - half); x < c.x + half; x++) {
    let top = -1, n = 0;
    for (let y = py; y < py + ph; y++) if (m[y * W + x]) { if (top < 0) top = y; n++; }
    if (n >= 2) tops.push(top);
  }
  if (tops.length < 3) return undefined;
  return tops.sort((a, b) => a - b)[tops.length >> 1];
}

/**
 * Answers the question from the measurements.
 * marksOf[k] is the set of marks that the key assigns to label k. The original paper
 * uses the identity; a twin exchanges two entries.
 */
export function answer(spec: FigureSpec, m: Measured, marksOf: number[]): Answer {
  const { op } = spec.question;
  const labels = spec.series.map((s) => s.label);
  const label = (s: string) => {
    const i = labels.indexOf(s);
    if (i < 0) throw new UnreadableError(`The question names "${s}", which is not in the key.`);
    return i;
  };
  const cat = (s?: string) => {
    if (s === undefined) return undefined;
    const i = (spec.categories ?? []).findIndex((c) => c.label === s);
    if (i < 0) throw new UnreadableError(`"${s}" is not on the axis.`);
    return i;
  };
  const row = (k: number) => m.values[marksOf[k]];
  const val = (k: number, c?: number) => {
    const vs = c === undefined ? row(k).filter((v) => !Number.isNaN(v)) : [row(k)[c]];
    if (!vs.length || Number.isNaN(vs[0])) throw new UnreadableError(`${labels[k]} could not be measured there.`);
    return vs;
  };
  const rank = (scores: number[], sign: number): number => {
    const order = scores.map((v, i) => [v * sign, i]).sort((a, b) => b[0] - a[0]);
    if (order.length > 1 && order[0][0] - order[1][0] < m.tolerance) throw new TooCloseError();
    return order[0][1];
  };
  const series = (k: number): Answer => ({ kind: "series", text: labels[k] });
  const number = (value: number): Answer => ({ kind: "number", value });
  const everyone = labels.map((_, k) => k);

  switch (op.type) {
    case "argmax": return series(rank(everyone.map((k) => Math.max(...val(k, cat(op.at)))), 1));
    case "argmin": return series(rank(everyone.map((k) => Math.min(...val(k, cat(op.at)))), -1));
    case "max": return number(Math.max(...everyone.flatMap((k) => val(k, cat(op.at)))));
    case "min": return number(Math.min(...everyone.flatMap((k) => val(k, cat(op.at)))));
    case "value": return number(val(label(op.series), cat(op.at))[0]);
    case "compare": {
      const pair = [label(op.a), label(op.b)];
      return series(pair[rank(pair.map((k) => Math.max(...val(k, cat(op.at)))), 1)]);
    }
    case "gap": return number(Math.abs(val(label(op.a), cat(op.at))[0] - val(label(op.b), cat(op.at))[0]));
    case "peak":
    case "trough": {
      const k = label(op.series);
      const all = row(k);
      if (all.some(Number.isNaN)) throw new UnreadableError(`${op.series} could not be measured everywhere.`);
      return { kind: "category", text: spec.categories![rank(all, op.type === "peak" ? 1 : -1)].label };
    }
    case "change": return number(val(label(op.series), cat(op.to))[0] - val(label(op.series), cat(op.from))[0]);
    case "mostChange":
      return series(rank(everyone.map((k) => val(k, cat(op.to))[0] - val(k, cat(op.from))[0]), 1));
    case "seriesAt": {
      const marks = m.at.get(op.point);
      if (marks === undefined) throw new UnreadableError(`No key colour was found at ${op.point}.`);
      return series(marksOf.indexOf(marks));
    }
    case "mostOf": {
      const areas = m.areas[marksOf[label(op.series)]];
      const order = areas.map((n, i) => [n, i]).sort((a, b) => b[0] - a[0]);
      if (order[0][0] < 12) throw new UnreadableError(`${op.series} was not found in any region.`);
      if (order.length > 1 && order[1][0] > order[0][0] * 0.85) throw new TooCloseError();
      return { kind: "category", text: spec.regions![order[0][1]].label };
    }
    case "present": {
      const r = (spec.regions ?? []).findIndex((x) => x.label === op.region);
      if (r < 0) throw new UnreadableError(`"${op.region}" is not on the map.`);
      return { kind: "category", text: m.areas[marksOf[label(op.series)]][r] >= 12 ? "yes" : "no" };
    }
  }
}

export class TooCloseError extends Error {
  constructor() { super("Two readings are too close to rank, even in colour."); }
}

export const sameAnswer = (a: Answer, b: Answer, tolerance: number) =>
  a.kind === "number" && b.kind === "number"
    ? Math.abs(a.value - b.value) <= tolerance
    : a.kind !== "number" && b.kind !== "number" && a.text === b.text;
