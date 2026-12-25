import type { Condition } from "../engine/color.ts";
import type { Answer, FigureSpec, Raster, Verdict } from "../engine/types.ts";
import type { Papers, Repaired } from "./inspect.ts";
import { setupOwn, type Finished } from "./own.ts";
import { setupWhole } from "./whole.ts";
import type { Job } from "./worker.ts";

interface Question { /** Different for every question on the page. Numbers can repeat between papers. */ id: string; number: string; short: string; figure: string; text: string; unit: string; marks: number; op: FigureSpec["question"]["op"]; own?: Finished }
interface Paper { figures: Record<string, Omit<FigureSpec, "question"> & { title: string }>; questions: Question[] }

const $ = <T extends HTMLElement>(s: string, from: ParentNode = document) => from.querySelector(s) as T;
const root = document.documentElement, desk = $("#desk"), handle = $("#handle"), lay = $<HTMLButtonElement>("#lay");
const repairButton = $<HTMLButtonElement>("#repair"), save = $<HTMLButtonElement>("#save"), print = $<HTMLButtonElement>("#print");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const SEEN: Record<Condition, string> = { color: "in colour", gray: "in gray", protan: "to a red-blind student", deutan: "to a green-blind student", tritan: "to a blue-blind student" };
const VIEW: Record<Condition, string> = { color: "colour", gray: "gray print", protan: "red-blind", deutan: "green-blind", tritan: "blue-blind" };

// ---- engine, off the main thread, with every result kept
// A whole paper needs dozens of checks, so a few run at once. Extra workers start only when there is a queue.
type Work = Job extends infer J ? J extends Job ? Omit<J, "id"> : never : never;
interface Waiting { job: Work; ok: (v: never) => void; no: (e: Error) => void }
const MOST = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const queue: Waiting[] = [], idle: Worker[] = [];
let hired = 0, dead: Error | undefined;
function hire() {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let now: Waiting | undefined;
  hired++;
  worker.onmessage = ({ data }) => {
    const w = now!;
    now = undefined;
    data.error ? w.no(new Error(data.error)) : w.ok(data.value as never);
    idle.push(worker); hand();
  };
  worker.onerror = () => { dead = new Error("The checker stopped. Reload the page."); now?.no(dead); for (const w of queue.splice(0)) w.no(dead); };
  take.set(worker, (w) => { now = w; worker.postMessage({ ...w.job, id: 0 }); });
  idle.push(worker);
}
const take = new Map<Worker, (w: Waiting) => void>();
function hand() {
  while (queue.length) {
    if (!idle.length && hired < MOST) hire();
    const worker = idle.pop();
    if (!worker) return;
    take.get(worker)!(queue.shift()!);
  }
}
const run = <T>(job: Work) => new Promise<T>((ok, no) => { if (dead) return no(dead); queue.push({ job, ok, no }); hand(); });
const kept = new Map<string, Promise<unknown>>();
const once = <T>(key: string, make: () => Promise<T>) => {
  if (!kept.has(key)) kept.set(key, make().catch((e) => { kept.delete(key); throw e; }));
  return kept.get(key) as Promise<T>;
};

let paper: Paper;
const own: Question[] = [], pictures = new Map<string, Raster>();
const specOf = (q: Question) => ({ ...paper.figures[q.figure], question: { text: q.text, op: q.op } }) as FigureSpec;
const picture = (name: string) => once<Raster>(`picture ${name}`, async () => {
  const mine = pictures.get(name);
  if (mine) return mine;
  const response = await fetch(new URL(`./figures/${name}.png`, import.meta.url));
  if (!response.ok) throw new Error("The figure did not load. Reload the page.");
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(bitmap, 0, 0);
  const { width, height, data } = c.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data };
});
const check = (q: Question, condition: Condition) => once<Papers>(`check ${q.figure} ${q.number} ${condition}`, async () =>
  run<Papers>({ task: "inspect", im: await picture(q.figure), spec: specOf(q), condition }));
const mended = (q: Question, condition: Condition, pair: [string, string]) => once<Repaired>(`mend ${q.figure} ${q.number} ${condition} ${pair}`, async () =>
  run<Repaired>({ task: "mend", im: await picture(q.figure), spec: specOf(q), condition, pair }));

// ---- state
let question: Question, condition: Condition = "gray";
/** What the results on screen belong to. The choice above can be ahead of it while a check runs. */
let shown: { question: Question; condition: Condition };
let papers: Papers | undefined, fixed: Repaired | undefined;
let printed = 0, laid = false, request = 0, moving = 0;

// ---- drawing
const paint = (canvas: HTMLCanvasElement, im: Raster) => {
  canvas.width = im.width; canvas.height = im.height;
  canvas.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), 0, 0);
};
/** What is left when equal pixels cancel: white where the papers match, darker the more they differ. */
const cancel = (a: Raster, b: Raster): Raster => {
  const data = new Uint8ClampedArray(a.data.length);
  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < 3; k++) data[i + k] = 255 - Math.abs(a.data[i + k] - b.data[i + k]);
    data[i + 3] = 255;
  }
  return { width: a.width, height: a.height, data };
};
const boxed = (n: string) => {
  const span = document.createElement("span");
  span.className = "number";
  for (const c of n) { const e = document.createElement(c === "." ? "i" : "b"); e.textContent = c; span.append(e); }
  return span;
};
/** The engine could not measure what the question needs, so there is no result to describe. */
const unread = (p: Papers) => ["unreadable", "series-not-found", "too-close-to-call"].includes(p.reason) || !p.answerA;
const element = (tag: string, className: string, text = "") => { const e = document.createElement(tag); e.className = className; e.textContent = text; return e; };
const say = (a?: Answer) => !a ? "No clear answer" : a.kind === "number" ? `About ${Math.round(a.value)}${shown.question.unit}` : a.text;

const MARKS: Record<Verdict, [string, string]> = {
  broken: ["broken", "M5 5.5 C10 11 15 16 21 20.5 M20.5 5 C15 10 10 15.5 5.5 21"],
  uncertain: ["uncertain", "M8.5 9 C8.5 3.5 18 3.5 18 9 C18 13 13 12.5 13 17 M13 21.6 L13 21.8"],
  safe: ["works", "M4.5 14 C7 16 8.5 18 10 21 C12.5 14.5 16 9 22 4.5"],
};
const mark = (verdict: Verdict) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path") as SVGPathElement;
  svg.setAttribute("viewBox", "0 0 26 26"); svg.setAttribute("class", "mark"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", MARKS[verdict][0]); path.setAttribute("d", MARKS[verdict][1]);
  svg.append(path);
  return svg;
};

function setPrinted(v: number) {
  printed = Math.min(1, Math.max(0, v));
  root.style.setProperty("--print", String(printed));
  handle.setAttribute("aria-valuenow", String(Math.round(printed * 100)));
  handle.setAttribute("aria-valuetext", `${Math.round(printed * 100)} percent`);
  $("span", handle).textContent = printed > .5 ? "Drag up" : "Drag down";
  placeHandle();
  speak();
}
function placeHandle() {
  const figure = $("#sheet-a .figure"), box = figure.getBoundingClientRect(), d = desk.getBoundingClientRect();
  handle.style.top = `${box.top - d.top + box.height * printed}px`;
}
function printTo(target: number, ms: number) {
  cancelAnimationFrame(moving);
  if (calm.matches) return setPrinted(target);
  const from = printed, start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    setPrinted(from + (target - from) * (t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2));
    if (t < 1) moving = requestAnimationFrame(step);
  };
  moving = requestAnimationFrame(step);
}

/** What the visitor hears straight after trying the question. Any later action puts the usual text back. */
let reveal: [string, string] | undefined;

function headline(p: Papers): [string, string] {
  if (reveal) return reveal;
  const [a, b] = p.pair, seen = SEEN[shown.condition], swap = `Paper B is paper A with ${a} and ${b} swapped in the key.`;
  const differ = say(p.answerA) !== say(p.answerB), done = printed > .985;
  if (unread(p)) return ["This question couldn’t be checked.", p.detail];
  if (laid) {
    if (!done) return ["Everything identical has cancelled out.", "What is left is the only difference between the papers. Drag the bar down to take the colour away."];
    if (p.verdict === "broken") return ["Almost nothing left, and two right answers.", `Laid together ${seen}, the papers all but cancel out. Any faint marks are the two swapped key entries.`];
    if (!differ) return ["The key changed. The answer didn’t.", "The papers differ only in their key, and this question doesn’t need it."];
    return [p.verdict === "uncertain" ? "Only a trace is left." : "The difference survives.", p.verdict === "uncertain" ? `This faint mark is all that separates the two answers ${seen}.` : `${a} and ${b} can still be told apart ${seen}.`];
  }
  if (fixed && !fixed.passed) return ["This figure needs redrawing by hand.", `${fixed.unmarked.join(" and ") || "A marking"} can’t carry a pattern at this size, so the repair did not pass its own retest.`];
  if (fixed) return [done ? "Repaired. They’re different papers again." : "Repaired, without giving the answer away.", "Entries that looked alike now differ by shape or pattern, in the key and on the figure."];
  if (!done) return differ
    ? ["Two papers. Two different right answers.", swap]
    : ["Two papers. The same right answer.", swap];
  if (p.reason === "legend-not-needed") return [shown.condition === "gray" ? "Printed in gray, this one still works." : "This one still works.", "Swapping the key leaves the answer alone, so the question never depended on colour."];
  if (p.verdict === "broken") return [shown.condition === "gray" ? "Printed in gray, they look like the same paper." : "To this student, they look like the same paper.", `${a} and ${b} look the same ${seen}, but the right answer is different on each.`];
  if (p.verdict === "uncertain") return [shown.condition === "gray" ? "Printed in gray, you’d be guessing." : "This student would be guessing.", p.reason === "order-clue" ? `${a} and ${b} look the same ${seen}. Only the order of the key hints at which is which.` : p.reason === "close" ? `${a} and ${b} differ only slightly ${seen}. Some students won’t match them to the key.` : p.detail];
  return [shown.condition === "gray" ? "Printed in gray, this one still works." : "This one still works.", `${a} and ${b} can still be told apart ${seen}.`];
}

let spoken = "";
function speak() {
  const p = fixed?.papers ?? papers;
  if (!p) return;
  const [title, detail] = headline(p);
  if (title + detail === spoken) return;
  spoken = title + detail;
  $("#headline").textContent = title;
  $("#detail").textContent = detail;
}

function show() {
  $(".bench").classList.remove("failed");
  const p = fixed?.papers ?? papers!;
  const views: [string, Raster, Raster, Answer | undefined][] = [["#sheet-a", p.a, p.seenA, p.answerA], ["#sheet-b", p.b, p.seenB, p.answerB]];
  for (const [id, full, seen, answer] of views) {
    const sheet = $(id), ask = $(".ask", sheet);
    paint($(".full", sheet), full); paint($(".seen", sheet), seen);
    $(".full", sheet).setAttribute("role", "img");
    $(".full", sheet).setAttribute("aria-label", `${paper.figures[shown.question.figure].title}, ${id === "#sheet-a" ? "original" : `with ${p.pair.join(" and ")} swapped in the key`}`);
    ask.replaceChildren(boxed(shown.question.number), element("p", "question", shown.question.text), element("p", "marks", shown.question.own && !shown.question.id.startsWith("paper") ? "" : `[${shown.question.marks} mark${shown.question.marks > 1 ? "s" : ""}]`), element("p", "answer", say(answer)));
  }
  const left = $("#sheet-c");
  paint($(".full", left), cancel(p.a, p.b)); paint($(".seen", left), cancel(p.seenA, p.seenB));
  const lines = say(p.answerA) === say(p.answerB) ? [["Both papers", p.answerA]] : [["Paper A", p.answerA], ["Paper B", p.answerB]];
  $(".ask", left).replaceChildren(...lines.map(([who, a]) => {
    const row = element("p", "answer both", say(a as Answer));
    row.append(element("small", "", who as string));
    return row;
  }));
  desk.style.setProperty("--shape", String(p.a.width / p.a.height));
  $("#edit").hidden = !shown.question.own;
  const bad = papers!.verdict !== "safe" && !unread(papers!);
  repairButton.hidden = !bad && !fixed;
  repairButton.textContent = fixed ? "Show the original" : "Repair the figure";
  save.hidden = !fixed?.passed;
  print.hidden = !fixed;
  $("#retest").textContent = !fixed ? "" : fixed.passed
    ? "Retested in colour, gray print, red-blind, green-blind and blue-blind. The answer is unchanged and the key can be read in all five."
    : `Retest failed: ${[...fixed.unmarked.map((u) => `${u} is too thin or small to mark`), ...Object.entries(fixed.verdicts).filter(([, v]) => v !== "safe").map(([c, v]) => `${v} in ${VIEW[c as Condition]}`)].join("; ") || "the answer could not be confirmed"}.`;
  spoken = "";
  speak();
  placeHandle();
}

const busy = (text = "") => { $("#busy").hidden = !text; $("#busy").textContent = text; desk.setAttribute("aria-busy", String(!!text)); };
const lock = (on: boolean) => { for (const b of [repairButton, save, print, lay]) b.disabled = on; };
function fail(e: unknown) {
  busy();
  $(".bench").classList.add("failed");
  $("#headline").textContent = "This figure couldn’t be checked.";
  $("#detail").textContent = (e as Error).message;
  $("#edit").hidden = !question?.own;
}

function setLaid(on: boolean) {
  reveal = undefined;
  laid = on;
  lay.setAttribute("aria-pressed", String(on));
  lay.textContent = on ? "Separate the papers" : "Lay B on A";
  $("#sheet-c").setAttribute("aria-hidden", String(!on));
  clearTimeout(landing);
  if (on) {
    desk.classList.add("laid");
    // On a phone the button is below the papers, so bring the result into view.
    if (innerWidth <= 640) $("#sheet-a").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth" });
    landing = window.setTimeout(() => { desk.classList.add("landed"); speak(); }, calm.matches ? 0 : 540);
  } else {
    desk.classList.remove("landed");
    landing = window.setTimeout(() => desk.classList.remove("laid"), calm.matches ? 0 : 260);
  }
  speak();
}
let landing = 0;

/** Shows the chosen question in the chosen view. A newer choice always wins over a slower, older one. */
async function open(keepRepair = false) {
  reveal = undefined;
  const mine = ++request, q = question, c = condition, pair = keepRepair && fixed ? fixed.papers.pair : undefined;
  const slow = setTimeout(() => mine === request && busy("Checking"), 160);
  lock(true);
  try {
    const p = await check(q, c);
    const f = pair ? await mended(q, c, pair) : undefined;
    if (mine !== request) return;
    papers = p; fixed = f; shown = { question: q, condition: c };
    busy();
    show();
  } catch (e) { if (mine === request) fail(e); } finally { clearTimeout(slow); if (mine === request && papers) lock(false); }
}

const current = (on?: HTMLElement) => { for (const o of document.querySelectorAll("nav [aria-current]")) o.setAttribute("aria-current", String(o === on)); };
const row = (q: Question) => $(`nav [data-id="${q.id}"]`);
function pick(q: Question) {
  question = q;
  current(row(q) ?? openWhole);
  within(q.id);
  yours.close(); whole.close();
  $(".bench").hidden = false;
  if (laid) setLaid(false);
  void open();
}
function list() {
  const line = (q: Question) => {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    b.dataset.id = q.id;
    b.append(boxed(q.number), element("span", "", q.short), element("span", "slot"));
    b.setAttribute("aria-current", String(q === question && !$(".bench").hidden));
    b.onclick = () => pick(q);
    li.append(b);
    return li;
  };
  $("#questions").replaceChildren(...paper.questions.map(line));
  $("#own-questions").replaceChildren(...own.filter((q) => !fromPaper(q.id)).map(line));
  $("#own-heading").hidden = !own.some((q) => !fromPaper(q.id));
}
const fromPaper = (id?: string) => !!id?.startsWith("paper");
/** Questions from a whole paper are listed there, so the button leads back to it. */
const within = (id?: string) => { openWhole.textContent = fromPaper(id) ? "Back to the whole paper" : "Check a whole paper"; };

// ---- your own figures
let revision = 0;
const measures = async (im: Raster, spec: FigureSpec) => !unread(await run<Papers>({ task: "inspect", im, spec, condition: "color" }));
function register(id: string, number: string, marks: number, f: Finished): Question {
  const figure = `${id} ${++revision}`;
  pictures.set(figure, f.im);
  paper.figures[figure] = { ...f.spec, title: f.draft.title };
  return { id, number, marks, figure, short: f.draft.title, unit: f.draft.unit, text: f.draft.text, op: f.spec.question.op, own: f };
}
function keep(q: Question) {
  const before = own.findIndex((o) => o.id === q.id);
  before < 0 ? own.push(q) : own.splice(before, 1, q);
  own.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  list();
}
const yours = setupOwn(async (finished, given) => {
  // In colour the question has to be answerable from these marks. If not, a mark is wrong or the figure is unsupported.
  const inColour = await run<Papers>({ task: "inspect", im: finished.im, spec: finished.spec, condition: "color" });
  if (unread(inColour)) return `This can’t be measured from these marks, even in colour. ${inColour.detail}`;
  const before = own.find((o) => o.id === given) ?? found.get(given ?? ""), id = given ?? `own ${revision + 1}`;
  const q = register(id, before?.number ?? (given ? given.replace("paper ", "") : String(own.filter((o) => o.id.startsWith("own")).length + 1)), before?.marks ?? 1, finished);
  keep(q);
  if (fromPaper(id)) await whole.confirmed(id, finished);
  pick(own.find((o) => o.id === id)!);
  void markAll();
  cancelAnimationFrame(moving);
  setPrinted(0);
  setTimeout(() => { if (question.id === id && printed === 0) printTo(1, 1900); }, 1500);
  return undefined;
}, (id) => { if (fromPaper(id)) openWhole.click(); else pick(question); }, measures, (files) => { openWhole.click(); void whole.take(files); });
const openOwn = $<HTMLButtonElement>("#open-own"), openWhole = $<HTMLButtonElement>("#open-whole");
const showOwn = () => { ++request; busy(); $(".bench").hidden = true; };
openOwn.onclick = () => { showOwn(); whole.close(); within(); current(openOwn); yours.open(); };
$<HTMLButtonElement>("#edit").onclick = () => { showOwn(); yours.edit(question.own!, question.id); };

// ---- a whole paper
/** Questions the AI has read and nobody has confirmed. They are checked but not listed. */
const found = new Map<string, Question>();
const byId = (id: string) => found.get(id) ?? own.find((o) => o.id === id)!;
const whole = setupWhole({
  look: (im, page, index) => run({ task: "look", im, page, index }),
  measures, mark, boxed,
  add(id, number, marks, f, confirmed) {
    const known = own.find((o) => o.id === id && o.own === f), q = known ?? register(id, number, marks, f);
    if (!confirmed) return void found.set(id, q);
    found.delete(id);
    if (!known) keep(q);
  },
  check: (id, c) => check(byId(id), c),
  async mend(id) { const q = byId(id), p = await check(q, "gray"); return mended(q, "gray", p.pair); },
  open: (id) => pick(byId(id)),
  review(id, f) { whole.close(); within(id); yours.review(f, id); },
  start(p, text, id) { whole.close(); within("paper"); if (!id) current(openOwn); yours.start(p, text, id); },
  show: () => openWhole.click(),
  clear() { found.clear(); for (let i = own.length - 1; i >= 0; i--) if (fromPaper(own[i].id)) own.splice(i, 1); list(); },
});
openWhole.onclick = () => { showOwn(); yours.close(); within(); current(openWhole); whole.open(); };
/** Marks the whole paper in the margin, one question at a time. */
async function markAll() {
  const c = condition;
  for (const b of document.querySelectorAll<HTMLElement>("nav li button")) $(".slot", b).replaceChildren();
  for (const q of [...paper.questions, ...own.filter((q) => !fromPaper(q.id))]) {
    const p = await check(q, c).catch(() => undefined);
    if (c !== condition) return;
    if (p) row(q)?.querySelector(".slot")!.replaceChildren(mark(p.verdict));
  }
}

// ---- controls
handle.onpointerdown = (e) => {
  e.preventDefault();
  handle.focus({ preventScroll: true });
  reveal = undefined;
  handle.setPointerCapture(e.pointerId);
  cancelAnimationFrame(moving);
  const box = $("#sheet-a .figure").getBoundingClientRect(), grab = e.clientY - (box.top + box.height * printed);
  const from = e.clientY;
  let dragged = false;
  handle.onpointermove = (m) => {
    dragged ||= Math.abs(m.clientY - from) > 4;
    const now = $("#sheet-a .figure").getBoundingClientRect();
    if (dragged) setPrinted((m.clientY - grab - now.top) / now.height);
  };
  handle.onpointerup = handle.onpointercancel = () => {
    handle.onpointermove = null;
    if (!dragged) printTo(printed > .5 ? 0 : 1, 900);
  };
};
handle.onkeydown = (e) => {
  const to = { ArrowDown: printed + .05, ArrowRight: printed + .05, ArrowUp: printed - .05, ArrowLeft: printed - .05, PageDown: printed + .25, PageUp: printed - .25, Home: 0, End: 1 }[e.key];
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); printTo(printed > .5 ? 0 : 1, 900); }
  if (to === undefined) return;
  e.preventDefault();
  reveal = undefined;
  cancelAnimationFrame(moving);
  setPrinted(to);
};
lay.onclick = () => setLaid(!laid);
$("#conditions").onchange = (e) => {
  condition = (e.target as HTMLInputElement).value as Condition;
  void open(true);
  if (printed < .985) printTo(1, 900);
  void markAll();
};
repairButton.onclick = async () => {
  reveal = undefined;
  if (fixed) { fixed = undefined; return show(); }
  const mine = ++request;
  lock(true);
  busy("Repairing and retesting");
  try {
    const f = await mended(question, condition, papers!.pair);
    if (mine === request) { fixed = f; show(); }
  } catch (e) { if (mine === request) fail(e); } finally { if (mine === request) { lock(false); busy(); } }
};
save.onclick = () => {
  const canvas = document.createElement("canvas");
  paint(canvas, fixed!.papers.a);
  canvas.toBlob((blob) => {
    const a = document.createElement("a"), url = URL.createObjectURL(blob!);
    a.href = url; a.download = `${shown.question.own ? `figure-${shown.question.number.replace(".", "-")}` : shown.question.figure}-repaired.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
};
/** One page of evidence: both papers as seen, before and after, and the verdict in every view. */
print.onclick = async () => {
  const f = fixed!, before = papers!, q = shown.question, views = (["gray", "protan", "deutan", "tritan"] as Condition[]);
  const verdicts = await Promise.all(views.map((c) => check(q, c)));
  const pair = (p: Papers) => {
    const row = element("div", "pair");
    for (const [name, im, a] of [["Paper A", p.seenA, p.answerA], ["Paper B", p.seenB, p.answerB]] as const) {
      const cell = element("div", ""), canvas = document.createElement("canvas"), img = new Image();
      paint(canvas, im); img.src = canvas.toDataURL(); img.alt = name;
      cell.append(img, element("p", "", `${name}: ${say(a)}`)); row.append(cell);
    }
    return row;
  };
  const table = document.createElement("table");
  for (const cells of [["View", "Original", "Repaired"], ...views.map((c, i) => [VIEW[c], MARKS[verdicts[i].verdict][0], MARKS[f.verdicts[c]!][0]])]) {
    const tr = table.insertRow();
    for (const text of cells) tr.append(element(cells[0] === "View" ? "th" : "td", "", text[0].toUpperCase() + text.slice(1)));
  }
  $("#report").replaceChildren(
    element("h1", "", `Question ${q.number}: ${f.passed ? "repaired" : "needs redrawing by hand"}`), element("p", "", q.text),
    element("p", "", `Paper B is paper A with ${before.pair.join(" and ")} swapped in the key. Both are shown as seen ${SEEN[shown.condition]}.`),
    element("h2", "", "Original"), pair(before), element("h2", "", "Repaired"), pair(f.papers),
    element("h2", "", "Verdict in each view"), table, element("p", "", $("#retest").textContent!),
    element("p", "limits", (q.own ? `${q.own.byAI ? "An AI located the key and axes, and a person confirmed them. " : "A person marked the key and axes. "}` : "") + "Checked with Same Paper. Broken: both papers look the same but have different answers. Uncertain: the difference is slight, or the layout hints at the answer. Cutoffs are design choices and have not been tested with students. Colour-blind views simulate complete loss of one cone type."));
  await Promise.all([...document.querySelectorAll<HTMLImageElement>("#report img")].map((i) => i.decode()));
  window.print();
};
const how = $<HTMLDialogElement>("#how");
$("#open-how").onclick = () => how.showModal();
how.onclick = (e) => { if (e.target === how) how.close(); };
new ResizeObserver(placeHandle).observe(desk);

// A report left behind would be printed again for a different question.
addEventListener("afterprint", () => $("#report").replaceChildren());

// ---- start: open on a working example, then print it once
try {
  const response = await fetch(new URL("./figures/paper.json", import.meta.url));
  if (!response.ok) throw new Error("The sample paper did not load. Reload the page.");
  paper = await response.json();
  for (const q of paper.questions) q.id = `sample ${q.number}`;
  question = paper.questions[0];
  list();
  setPrinted(1);
  await open();
  void markAll();
  attempt();
} catch (e) { document.body.classList.remove("trial"); fail(e); }

/** The visitor sits the question first: one gray printout, nothing said about what is wrong with it. */
function attempt() {
  const p = papers!, q = question, choices = paper.figures[q.figure].regions!.map((r) => r.label);
  const end = (said?: [string, string]) => {
    document.body.classList.remove("trial");
    $("#attempt").replaceChildren();
    reveal = said;
    spoken = "";
    speak(); placeHandle();
    if (said) { $("#headline").focus({ preventScroll: true }); scrollTo({ top: 0 }); setTimeout(() => { if (reveal) printTo(0, 1700); }, calm.matches ? 0 : 900); }
  };
  const [a, b] = [say(p.answerA), say(p.answerB)], why = `These are two different papers, and in gray they look the same. ${p.pair[0]} and ${p.pair[1]} have traded places in the key.`;
  const choice = (text: string, said: [string, string]) => { const e = element("button", "", text) as HTMLButtonElement; e.type = "button"; e.onclick = () => end(said); return e; };
  const skip = element("button", "plain", "Skip to the sample paper") as HTMLButtonElement;
  skip.type = "button"; skip.onclick = () => { end(); printTo(0, 900); };
  $("#attempt").replaceChildren(
    ...choices.map((c) => choice(c, c === a || c === b ? [`${c} is right on one of these, and wrong on the other.`, why] : [`It isn’t ${c}. It’s ${a} on one paper and ${b} on the other.`, why])),
    choice("I can’t tell", ["Nobody could.", why]), skip);
  $("#headline").textContent = "Try this one. It’s worth one mark.";
  $("#detail").textContent = "This is question 1 of our sample paper, printed in gray.";
}
