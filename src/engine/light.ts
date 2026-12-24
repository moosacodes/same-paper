import type { Raster } from "./types.ts";

const known = new WeakMap<Raster, number>();

/**
 * How much darker the paper gets from one side of the picture to the other, from 0 to 1. A photo lit from one side
 * shows the same ink in different shades, so a colour in the figure no longer matches its key.
 */
export function lightFall(im: Raster): number {
  const seen = known.get(im);
  if (seen !== undefined) return seen;
  const across = 16, down = 12, tiles: [number, number, number][] = [];
  for (let r = 0; r < down; r++) for (let c = 0; c < across; c++) {
    const shades: number[] = [];
    for (let i = 0; i < 100; i++) {
      const x = Math.floor((c + (i % 10 + 0.5) / 10) * im.width / across), y = Math.floor((r + (Math.floor(i / 10) + 0.5) / 10) * im.height / down), p = (y * im.width + x) * 4;
      shades.push(0.2126 * im.data[p] + 0.7152 * im.data[p + 1] + 0.0722 * im.data[p + 2]);
    }
    tiles.push([(c + 0.5) / across - 0.5, (r + 0.5) / down - 0.5, shades.sort((a, b) => a - b)[90]]); // the paper is the brightest thing in most tiles
  }
  const bright = tiles.map((t) => t[2]).sort((a, b) => a - b)[Math.floor(tiles.length * 0.9)];
  let kept = tiles.filter((t) => t[2] > bright * 0.55), plane = [bright, 0, 0];
  for (let round = 0; round < 6 && kept.length > 10; round++) {
    plane = fit(kept);
    const at = plane;
    kept = tiles.filter(([x, y, v]) => Math.abs(v - (at[0] + at[1] * x + at[2] * y)) < bright * [0.08, 0.06, 0.04, 0.03, 0.02, 0.02][round]);
  }
  // Light changes smoothly over the whole page. A shaded panel or a filled map does not.
  const fall = kept.length > tiles.length * 0.7 ? (Math.abs(plane[1]) + Math.abs(plane[2])) / bright : 0;
  known.set(im, fall);
  return fall;
}

/** The best flat plane through the points, by least squares. */
function fit(points: [number, number, number][]): number[] {
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const [x, y, v] of points) [1, x, y].forEach((a, i) => [1, x, y, v].forEach((b, j) => { m[i][j] += a * b; }));
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (k !== i) { const by = m[k][i] / (m[i][i] || 1e-9); for (let j = i; j < 4; j++) m[k][j] -= by * m[i][j]; }
  return m.map((row, i) => row[3] / (row[i] || 1e-9));
}

/** Beyond this, the light alone can make two copies of one colour look different. */
export const MOST_FALL = 0.08;
export const UNEVEN = "The light in this picture is uneven, so one colour comes out in several shades. Use a scan, a screenshot or the original file.";
