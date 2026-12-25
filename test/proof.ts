import { readFigure } from "../src/engine/twin.ts";
import type { FigureSpec, Raster } from "../src/engine/types.ts";

/** What the repair did to the data: every value read again, and every changed pixel accounted for. */
export function proof(im: Raster, spec: FigureSpec, fixed: Raster) {
  // The key's first colours are passed on, so an entry that gained a pattern is still known by its own colour.
  const old = readFigure(im, spec), now = readFigure(fixed, spec, spec.kind === "line" ? 0 : 4, old.swatches);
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
  // Widen the marks by R, first along rows and then along columns.
  const wide = new Uint8Array(W * im.height);
  for (const m of old.measured.masks) for (let p = 0; p < m.length; p++) if (m[p] && !(m[p - 1] && m[p + 1])) {
    const x = p % W, y = p - x;
    wide.fill(1, y + Math.max(0, x - R), y + Math.min(W - 1, x + R) + 1);
  } else if (m[p]) wide[p] = 1;
  for (let x = 0; x < W; x++) for (let y = 0, near = -1e9; y < im.height; y++) {
    if (wide[y * W + x]) { for (let k = Math.max(0, y - R, near + 1); k <= y; k++) allowed[k * W + x] = 1; near = y; }
    else if (y - near <= R) allowed[y * W + x] = 1;
  }
  for (const s of old.swatches) allow(s.bounds[0] - 3, s.bounds[1] - 3, s.bounds[0] + s.bounds[2] + 3, s.bounds[1] + s.bounds[3] + 3);
  // On a line graph the repair puts a marker on each measured value, which may fall in the gap of a dashed line.
  const a = spec.kind === "line" ? spec.axis : undefined;
  if (a) old.measured.values.forEach((row) => row.forEach((v, c) => {
    if (Number.isNaN(v)) return;
    const x = Math.round(spec.categories![c].x), y = Math.round(a.y0 + (v - a.v0) * (a.y1 - a.y0) / (a.v1 - a.v0));
    allow(x - R, y - R, x + R, y + R);
  }));
  let changed = 0, stray = 0;
  for (let p = 0; p < allowed.length; p++) {
    if ([0, 1, 2].every((c) => im.data[p * 4 + c] === fixed.data[p * 4 + c])) continue;
    changed++;
    if (!allowed[p]) stray++;
  }
  return { values, moved, worst: +worst.toFixed(2), changed: +(changed / allowed.length).toFixed(4), stray };
}
