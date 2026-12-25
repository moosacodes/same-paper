// Finds the coloured figures in a whole exam paper and the questions that need them.
// It uses the words and pixels of each page. No AI is involved, and nothing leaves the computer.
import { chroma, deltaE76, toLab, type Lab } from "./color.ts";
import type { Box, Raster } from "./types.ts";

/** A run of words. x and y mark the start of its baseline, from the top left of the page, in points. */
export interface Words { text: string; x: number; y: number; w: number; h: number; /** Degrees the words are turned clockwise. */ turned: number }
export interface Page { width: number; height: number; words: Words[]; /** The page drawn at any size. */ image: Raster }

export interface PaperFigure {
  page: number;
  box: Box;
  /** "figure 7", when the paper names it. */
  name?: string;
  /** Degrees clockwise that the page must be turned for the figure to be upright. */
  turn: 0 | 90 | 270;
}
export interface PaperQuestion {
  number: string;
  text: string;
  marks?: number;
  page: number;
  y: number;
  /** Indexes of the coloured figures it needs. */
  figures: number[];
}
export interface Paper { figures: PaperFigure[]; questions: PaperQuestion[]; /** Pictures left out because they are photographs. */ photos: number }

/** What is kept of a page once its pixels have been looked at. */
export interface Seen { width: number; height: number; words: Words[]; figures: PaperFigure[]; photos: number }

interface Line { text: string; x: number; y: number; w: number; h: number }

const NAME = /\b(figures?|figs?\.?|maps?|graphs?|charts?|diagrams?|sources?|resources?|items?)\s*(\d+[a-z]?)\b/gi;
const nameOf = (kind: string, number: string) => `${/^fig/i.test(kind) ? "figure" : kind.toLowerCase().replace(/s$/, "")} ${number.toLowerCase()}`;

/** Joins words that sit on one baseline. A wide gap starts a new line, so columns stay apart. */
export function linesOf(page: Pick<Page, "width" | "words">, gap = 22): Line[] {
  const upright = page.words.filter((w) => w.turned === 0 && w.text.trim() && !(w.h < 9 && w.x > page.width * 0.88)); // "Do not write outside the box"
  const rows: Words[][] = [];
  for (const w of [...upright].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && w.y - row[0].y < 3) row.push(w); else rows.push([w]);
  }
  const lines: Line[] = [];
  for (const row of rows) {
    let line: Line | undefined;
    for (const w of row.sort((a, b) => a.x - b.x)) {
      const space = line ? w.x - (line.x + line.w) : 0;
      if (!line || space > gap) { line = { text: w.text, x: w.x, y: w.y, w: w.w, h: w.h }; lines.push(line); continue; }
      line.text += (space > w.h * 0.12 && !/\s$/.test(line.text) && !/^\s/.test(w.text) ? " " : "") + w.text;
      line.w = w.x + w.w - line.x;
      line.h = Math.max(line.h, w.h);
    }
  }
  for (const l of lines) l.text = l.text.replace(/\s+/g, " ").trim();
  return lines;
}

/** Openings of a question that stands alone unless it names a figure. */
const ALONE = /^(suggest|explain|outline|give|state|define|describe)\b/i;
const RULE = /^[_.…\s-]{8,}$/;
const caption = (l: Line) => {
  const m = /^(figure|fig\.?|map|graph|chart|diagram|source|resource|item)\s*(\d+[a-z]?)\b[.:]?\s*(.*)$/i.exec(l.text);
  return m && l.text.length < 90 && !/^(,|and\b|or\b|shows?\b|is\b|are\b|gives?\b|to\b|on\b|below\b|opposite\b)/i.test(m[3]) ? nameOf(m[1], m[2]) : undefined;
};
const MARKS = /[[(]\s*(\d{1,2})(?:\s*marks?)?\s*[\])]\s*$/i;

/** The question number a line starts with, and what follows it. */
function numbered(text: string): { main?: number; part: string; rest: string; label: (main: number) => string } | undefined {
  let m = /^(\d) ?(\d)(?: ?\. ?(\d(?: ?\d(?!\S))?))?(?=\s+\D|\s*$)\s*(.*)$/.exec(text);
  if (m && (m[1] === "0" || m[3])) { const [, a, b, c, rest] = m; return { main: +(a + b), part: c ?? "", rest, label: () => a + b + (c ? `.${c.replace(" ", "")}` : "") }; }
  m = /^(?:Q(?:uestion)?\.? ?)?(\d{1,2})[.):]?(?:\s*\(?([a-h])\)|(?=[a-h]\b)([a-h]))?(?:\s*\((i{1,3}|iv|v)\))?(?=\s|$)\s*(.*)$/i.exec(text);
  if (m) { const part = (m[2] ?? m[3] ?? "").toLowerCase() + (m[4] ?? ""); return { main: +m[1], part, rest: m[5], label: (n) => n + part }; }
  m = /^\(([a-h]|i{1,3}|iv|v)\)(?:\s*\((i{1,3}|iv|v)\))?\s+(.*)$/.exec(text);
  if (m) { const part = m[1] + (m[2] ?? ""); return { part, rest: m[3], label: (n) => n + part }; }
  return undefined;
}

const CELL = 4; // points
/** What the pixels of a page look like on a coarse grid. */
function gridOf({ width, height, image }: Page) {
  const W = Math.ceil(width / CELL), H = Math.ceil(height / CELL), k = image.width / width;
  const ink = new Uint8Array(W * H), colour = new Uint16Array(W * H);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const i = (y * image.width + x) * 4, r = image.data[i], g = image.data[i + 1], b = image.data[i + 2], most = Math.max(r, g, b), least = Math.min(r, g, b);
    if (least > 236) continue;
    const c = Math.min(H - 1, Math.floor(y / k / CELL)) * W + Math.min(W - 1, Math.floor(x / k / CELL));
    ink[c] = 1;
    if (most - least > 28) colour[c]++;
  }
  const full = (CELL * k) ** 2;
  return { W, H, ink, colour: colour.map((v) => (v > full * 0.06 ? 1 : 0)) };
}

const hull = (a: Box, b: Box): Box => { const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]); return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y]; };
const apart = (a: Box, b: Box) => Math.max(a[0] - b[0] - b[2], b[0] - a[0] - a[2], a[1] - b[1] - b[3], b[1] - a[1] - a[3]);

/** Groups of ink cells no more than two cells apart. */
function blobs(ink: Uint8Array, colour: Uint8Array | Uint16Array, W: number, H: number): { box: Box; coloured: number }[] {
  const seen = new Uint8Array(ink.length), out: { box: Box; coloured: number }[] = [];
  for (let s = 0; s < ink.length; s++) {
    if (!ink[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let l = W, t = H, r = 0, b = 0, coloured = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p - x) / W;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
      coloured += colour[p];
      for (let v = Math.max(0, y - 2); v <= Math.min(H - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(W - 1, x + 2); u++) {
        const q = v * W + u;
        if (ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    out.push({ box: [l * CELL, t * CELL, (r - l + 1) * CELL, (b - t + 1) * CELL], coloured });
  }
  return out;
}

/**
 * Whether a picture is a drawing whose colours can carry meaning. A photograph has no flat colours,
 * and a figure in shades of a single ink is not at risk from losing its colour.
 */
export function coloursOf(im: Raster, [x0, y0, w, h]: Box): "drawing" | "photo" | "plain" {
  let marked = 0, flat = 0;
  const found: { lab: Lab; n: number }[] = [];
  const L = Math.max(0, Math.floor(x0)), T = Math.max(0, Math.floor(y0)), R = Math.min(im.width - 1, Math.floor(x0 + w)), B = Math.min(im.height - 1, Math.floor(y0 + h));
  const seen = new Map<number, number>(), hues = new Float64Array(36);
  const exact = new Map<number, number>();
  let grey = 0;
  for (let y = T; y < B; y++) for (let x = L; x < R; x++) {
    const i = (y * im.width + x) * 4, d = im.data;
    const most = Math.max(d[i], d[i + 1], d[i + 2]), least = Math.min(d[i], d[i + 1], d[i + 2]);
    if (least > 236) continue;
    if (most - least <= 28) { if (least > 60 && least < 225 && Math.abs(d[i] - d[i + 4]) < 4 && Math.abs(d[i] - d[i + im.width * 4]) < 4) grey++; continue; }
    marked++;
    const rgb = d[i] << 16 | d[i + 1] << 8 | d[i + 2];
    exact.set(rgb, (exact.get(rgb) ?? 0) + 1);
    const hue = most === d[i] ? (d[i + 1] - d[i + 2]) / (most - least) : most === d[i + 1] ? 2 + (d[i + 2] - d[i]) / (most - least) : 4 + (d[i] - d[i + 1]) / (most - least);
    hues[Math.floor((hue + 6) % 6 * 6)]++;
    let step = 0;
    for (const j of [i + 4, i + im.width * 4]) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(d[i + c] - d[j + c]));
    if (step > 5) continue;
    flat++;
    const key = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  if (!marked) return "plain";
  for (const [key, n] of [...seen].sort((a, b) => b[1] - a[1])) {
    const lab = toLab((key >> 10) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4);
    const near = found.find((f) => deltaE76(f.lab, lab) < 11);
    if (near) near.n += n; else if (chroma(lab) > 8) found.push({ lab, n });
  }
  // Thin lines are all edge and have no flat middle, so only their hues are counted.
  const area = (R - L) * (B - T), peaks = [...hues.keys()].filter((h) => hues[h] + hues[(h + 1) % 36] + hues[(h + 35) % 36] > marked * 0.1 && hues[h] >= hues[(h + 1) % 36] && hues[h] > hues[(h + 35) % 36]);
  if (flat < marked * 0.25 && marked < area * 0.08) return peaks.length ? "drawing" : "plain";
  const strong = found.sort((a, b) => b.n - a.n).filter((f) => f.n > flat * 0.01 && f.n >= 12), covered = strong.slice(0, 16).reduce((n, f) => n + f.n, 0);
  // Print fills an area with one exact colour. A camera never does.
  const inks = [...exact.values()].sort((a, b) => b - a).slice(0, 16).reduce((n, v) => n + v, 0);
  if (inks < marked * 0.16 || flat < marked * 0.025 || covered < flat * 0.86 || strong.length > 18) return "photo";
  return strong.length + +(grey > area * 0.01) > 1 ? "drawing" : "plain";
}

/** The coloured figures on one page. Printed sentences and captions keep neighbouring figures apart. */
export function figuresOn(page: Page, index: number, lines: Line[]): { figures: PaperFigure[]; photos: number } {
  const { W, H, ink, colour } = gridOf(page), k = page.image.width / page.width;
  // Page frames and margin rules run most of the way across or down. They would tie everything together.
  const lone = (long: boolean[], i: number) => long[i] && !(long[i - 1] && long[i + 1]) && !(long[i - 1] && long[i - 2]) && !(long[i + 1] && long[i + 2]);
  const count = (n: number, at: (i: number) => number) => { let c = 0; for (let i = 0; i < n; i++) c += ink[at(i)]; return c; };
  const tall = Array.from({ length: W }, (_, x) => count(H, (y) => y * W + x) > H * 0.8), wide = Array.from({ length: H }, (_, y) => count(W, (x) => y * W + x) > W * 0.8);
  tall.forEach((_, x) => { if (lone(tall, x)) for (let y = 0; y < H; y++) ink[y * W + x] = 0; });
  wide.forEach((_, y) => { if (lone(wide, y)) for (let x = 0; x < W; x++) ink[y * W + x] = 0; });
  // From a question's number to its marks, every line belongs to the question.
  const asked = new Set<Line>(), rows = [...lines].sort((a, b) => a.y - b.y || a.x - b.x);
  let until = -1;
  for (const l of rows) {
    if (l.x < page.width * 0.12 && /^[\d(Q]/i.test(l.text) && numbered(l.text)) { const near = rows.find((o) => o.y >= l.y - 3 && o.y < l.y + 70 && MARKS.test(o.text)); if (near) until = Math.max(until, near.y); for (const o of rows) if (near && Math.abs(o.y - l.y) < 3) asked.add(o); }
    if (l.y <= until + 3) asked.add(l);
  }
  const prose = lines.filter((l) => asked.has(l) || l.w > page.width * 0.42 || RULE.test(l.text) || caption(l) || /\bmarks?\s*[\])]$/i.test(l.text) || l.y < 46 || l.y > page.height - 30);
  for (const l of asked) for (let y = Math.max(0, Math.floor((l.y - l.h - 5) / CELL)); y <= Math.min(H - 1, (l.y + 7) / CELL); y++) for (let x = 0; x < W; x++) ink[y * W + x] = colour[y * W + x] = 0; // and the boxes round its number
  for (const l of prose) for (let y = Math.floor((l.y - l.h) / CELL); y <= (l.y + 3) / CELL; y++) for (let x = Math.floor(l.x / CELL); x <= (l.x + l.w) / CELL; x++) if (y >= 0 && y < H && x >= 0 && x < W) ink[y * W + x] = colour[y * W + x] = 0;
  const parts = blobs(ink, colour, W, H), walls = prose.map((l) => l.y - l.h / 2).sort((a, b) => a - b);
  const between = (a: Box, b: Box) => { const [low, high] = a[1] < b[1] ? [a, b] : [b, a]; return walls.some((y) => y > low[1] + low[3] - 2 && y < high[1] + 2); };
  const groups: { box: Box; coloured: number }[] = [];
  for (const p of parts.filter((p) => p.coloured >= 2)) groups.push({ ...p });
  for (let again = true; again;) {
    again = false;
    outer: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) if (apart(groups[i].box, groups[j].box) < 90 && !between(groups[i].box, groups[j].box)) {
      groups[i] = { box: hull(groups[i].box, groups[j].box), coloured: groups[i].coloured + groups[j].coloured };
      groups.splice(j, 1);
      again = true;
      break outer;
    }
  }
  // One line of print, such as a long row of axis labels, does not part a figure from its key.
  const firm = prose.filter((l) => asked.has(l) || caption(l) || MARKS.test(l.text) || RULE.test(l.text) || l.x < page.width * 0.12 && numbered(l.text)?.main !== undefined).map((l) => l.y);
  groups.sort((a, b) => a.box[1] - b.box[1]);
  for (let i = 0; i + 1 < groups.length;) {
    const end = groups[i].box[1] + groups[i].box[3], next = groups[i + 1].box[1], inside = walls.filter((y) => y > end - 6 && y < next + 6);
    if (next - end < 60 && inside.length < 3 && !firm.some((y) => y > end - 6 && y < next + 12)) groups.splice(i, 2, { box: hull(groups[i].box, groups[i + 1].box), coloured: groups[i].coloured + groups[i + 1].coloured }); else i++;
  }
  let photos = 0;
  const figures: PaperFigure[] = [];
  for (const g of groups) {
    if (g.coloured < 6 || g.box[2] < 60 || g.box[3] < 40) continue;
    // Labels, axes and plain key entries belong to the figure too.
    for (let grew = true; grew;) {
      grew = false;
      for (const p of parts) if (apart(g.box, p.box) < 26 && !between(g.box, p.box)) { const next = hull(g.box, p.box); if (next[2] > g.box[2] || next[3] > g.box[3]) { g.box = next; grew = true; } }
    }
    const kind = coloursOf(page.image, g.box.map((v) => v * k) as Box);
    if (kind === "photo") photos++;
    if (kind !== "drawing") continue;
    const [x, y, w, h] = g.box, inside = page.words.filter((t) => t.text.trim().length > 2 && t.x >= x - 4 && t.x <= x + w + 4 && t.y >= y - 4 && t.y <= y + h + 4);
    const letters = (turned: number) => inside.filter((t) => t.turned === turned).reduce((n, t) => n + t.text.length, 0);
    const [up, right, left] = [letters(0), letters(90), letters(270)];
    // An edge must not run through a word. A title just above stays out; a label that belongs is taken in whole.
    let [l, t, r, b] = [Math.max(0, x - 4), Math.max(0, y - 4), Math.min(page.width, x + w + 4), Math.min(page.height, y + h + 4)];
    for (const p of page.words) {
      if (p.turned || !p.text.trim() || p.x > r || p.x + p.w < l) continue;
      const top = p.y - p.h * 0.8, foot = p.y + p.h * 0.25;
      if (top < t && foot > t) t = (top + foot) / 2 < t + 3 ? Math.min(foot + 0.5, y + 8) : Math.max(0, top - 1);
      else if (top < b && foot > b && foot < b + 8) b = foot + 1;
    }
    figures.push({ page: index, box: [l, t, r - l, b - t], turn: right > up && right > left ? 270 : left > up && left > right ? 90 : 0 });
  }
  return { figures: figures.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]), photos };
}

export const look = (page: Page, index: number): Seen => ({ width: page.width, height: page.height, words: page.words, ...figuresOn(page, index, linesOf(page)) });

/** Reads the whole paper. An insert can follow the question paper: figures are matched by name across both. */
export function readPaper(pages: Seen[]): Paper {
  const figures: PaperFigure[] = [], questions: (PaperQuestion & { end: number })[] = [], captions: { page: number; y: number; name: string }[] = [];
  let photos = 0, main = 0, open: (PaperQuestion & { end: number }) | undefined, chapter = "";
  const studied: { page: number; y: number; names: string[] }[] = []; // "Study Figure 5", printed above a set of questions
  pages.forEach((page, index) => {
    const lines = linesOf(page), here = page;
    photos += here.photos;
    for (const l of lines) { const name = caption(l); if (name) captions.push({ page: index, y: l.y, name }); }
    const sideways = new Map<number, Words[]>();
    for (const w of page.words) if (w.turned % 180) sideways.set(Math.round(w.x / 3), [...sideways.get(Math.round(w.x / 3)) ?? [], w]);
    for (const ws of sideways.values()) { const text = ws.sort((a, b) => (ws[0].turned === 90 ? a.y - b.y : b.y - a.y)).map((w) => w.text).join(" ").replace(/\s+/g, " ").trim(), name = caption({ text, x: 0, y: 0, w: 0, h: 0 }); if (name) captions.push({ page: index, y: 0, name }); }
    const named = captions.filter((c) => c.page === index).sort((a, b) => a.y - b.y);
    here.figures.forEach((f, i) => {
      const above = i ? here.figures[i - 1].box[1] + here.figures[i - 1].box[3] : 0;
      f.name = (named.findLast((c) => c.y <= f.box[1] + 14 && c.y >= above - 6) ?? named.find((c) => c.y > f.box[1] + 14 && c.y < f.box[1] + f.box[3] + 34))?.name;
    });
    figures.push(...here.figures);

    // Words inside a figure are not part of any question.
    const written = lines.filter((l) => l.y > 46 && l.y < page.height - 30 && !here.figures.some(({ box: [x, y, w, h] }) => l.x >= x - 2 && l.x <= x + w && l.y >= y && l.y <= y + h + 2));
    const margin = Math.min(...written.filter((l) => l.text.length > 1 || /\d/.test(l.text)).map((l) => l.x));
    // A question's number and its words may be printed far apart, so each row is read whole.
    const rows: Line[] = [];
    for (const l of written) { const r = rows.at(-1); if (r && Math.abs(r.y - l.y) < 3) { r.text += ` ${l.text}`; r.w = l.x + l.w - r.x; } else rows.push({ ...l }); }
    open = undefined; // a question's words do not run over the page
    for (const l of rows) {
      const n = l.x < margin + 40 ? numbered(l.text) : undefined;
      const next = n && (n.main === undefined ? main > 0 : n.main === main || n.main > main && n.main <= main + 3 || !main && n.main <= 3);
      let text = l.text;
      if (n && next) {
        main = n.main ?? main;
        let part = n.part;
        if (/^[a-h]/.test(part)) chapter = part[0]; else if (n.main !== undefined && !part) chapter = ""; else if (n.main === undefined && /^i|^v/.test(part)) part = chapter + part;
        open = { number: /^\d+$/.test(n.label(main)) || n.main !== undefined ? n.label(main) : main + part, text: "", page: index, y: l.y, end: l.y, figures: [] };
        questions.push(open);
        text = n.rest;
      }
      if (!open) {
        const names = [...text.matchAll(NAME)].map((m) => nameOf(m[1], m[2]));
        if (names.length && !caption(l)) studied.push({ page: index, y: l.y, names });
        continue;
      }
      if (RULE.test(text) || /_{6,}|\.{12,}/.test(text) || caption(l) || /^turn over/i.test(text)) { if (open.text) open = undefined; continue; }
      const m = MARKS.exec(text);
      if (m) text = text.slice(0, m.index).trim();
      open.text = `${open.text} ${text}`.trim().slice(0, 1000);
      open.end = l.y;
      if (m) { open.marks = +m[1]; open = undefined; }
    }
  });

  // "03 Coastal landscapes. Study Figure 8" opens a set of questions and is not one itself.
  for (let i = questions.length - 1; i >= 0; i--) {
    const q = questions[i], next = questions[i + 1];
    if (q.marks !== undefined || !next || !/^\d+$/.test(q.number) || /^\d+$/.test(next.number) || parseInt(next.number, 10) !== +q.number) continue;
    studied.push({ page: q.page, y: q.y, names: [...q.text.matchAll(NAME)].map((m) => nameOf(m[1], m[2])) });
    questions.splice(i, 1);
  }
  questions.forEach((q) => {
    const said = [...q.text.matchAll(NAME)].map((m) => nameOf(m[1], m[2]));
    // "Figures 3a and 3b" names the second one without its kind.
    for (const m of q.text.matchAll(/\bfigures?\s*\d+[a-z]?\s*(?:,|and|or)\s*(\d+[a-z]?)\b/gi)) said.push(nameOf("figure", m[1]));
    for (const name of new Set(said)) {
      const exact = figures.flatMap((f, i) => (f.name === name ? [i] : []));
      q.figures.push(...exact.length ? exact : figures.flatMap((f, i) => (f.name?.startsWith(name) && /^[a-z]$/.test(f.name.slice(name.length)) ? [i] : [])));
    }
    if (!said.length && (q.marks ?? 1) <= 3 && !ALONE.test(q.text)) {
      const about = studied.filter((s) => s.page === q.page && s.y < q.y).sort((a, b) => a.y - b.y).at(-1);
      figures.forEach((f, i) => { if (f.page === q.page && f.name && about?.names.includes(f.name) && f.box[1] < q.y) q.figures.push(i); });
    }
    // A question that names no figure uses an unnamed one printed with it.
    if (!said.length) {
      const next = questions.find((o) => o.page === q.page && o.y > q.y)?.y ?? Infinity;
      figures.forEach((f, i) => { if (!f.name && f.page === q.page && f.box[1] >= q.y - 20 && f.box[1] < next) q.figures.push(i); });
      if (!q.figures.length && /\b(graph|map|chart|diagram|key|shown)\b/i.test(q.text)) {
        const above = figures.findLastIndex((f) => !f.name && f.page === q.page && f.box[1] < q.y);
        if (above >= 0) q.figures.push(above);
      }
    }
    q.figures = [...new Set(q.figures)];
  });
  return { figures, photos, questions: questions.map(({ end: _, ...q }) => q) };
}
