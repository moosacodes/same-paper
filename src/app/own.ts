// Checking your own figure: add it, have it read or mark it by hand, confirm every position, then check.
import { lightFall, MOST_FALL, UNEVEN } from "../engine/light.ts";
import { ASKABLE, blank, fromReading, gaps, NEEDS, snapSwatch, toSpec, type Draft, type Kind } from "../engine/locate.ts";
import type { Box, FigureSpec, Op, Raster } from "../engine/types.ts";
import { browserDisk, figureId, Readings } from "./readings.ts";

export interface Finished { im: Raster; spec: FigureSpec; draft: Draft; byAI: boolean }
interface Work { im: Raster; png: string; draft: Draft; byAI: boolean; problem?: string; note?: string; id?: string }

const $ = <T extends Element>(s: string, from: ParentNode = document) => from.querySelector(s) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => { const e = document.createElement(tag); e.className = className; e.textContent = text; return e; };
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  return e;
};

const MAX_SIDE = 1600, MAX_FILE = 3_200_000; // as text it must stay under the host's 4.5 MB limit
/** The picture is decoded once. The same pixels go to the reader, the screen and the engine, so positions always agree. */
export async function openPicture(file: Blob): Promise<{ im: Raster; png: string }> {
  if (file.type === "application/pdf") throw new Error("PDF files can’t be opened here. Take a screenshot of the figure and paste it.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { colorSpaceConversion: "none" }); } catch { throw new Error("That file isn’t a picture this browser can open. Use a PNG or JPG."); }
  if (Math.min(bitmap.width, bitmap.height) < 120) throw new Error("This picture is too small to measure. Use one at least 120 pixels on each side.");
  let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  for (;;) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    if (Math.min(canvas.width, canvas.height) < 60) throw new Error("This picture is too long and thin to check. Crop it to the figure and its key.");
    const c = canvas.getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = "#fff"; c.fillRect(0, 0, canvas.width, canvas.height);
    c.imageSmoothingQuality = "high";
    c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
    if (!blob) throw new Error("This picture could not be prepared. Try a smaller one.");
    if (blob.size > MAX_FILE) { scale *= 0.85; continue; }
    const { width, height, data } = c.getImageData(0, 0, canvas.width, canvas.height);
    if (lightFall({ width, height, data }) > MOST_FALL) throw new Error(UNEVEN);
    const png = await asText(blob);
    return { im: { width, height, data }, png };
  }
}

type Group = "series" | "categories" | "ticks" | "points" | "regions";
const GROUPS: Record<Group, { title: string; add: string; place: string; kinds: Kind[]; name: string }> = {
  series: { title: "Key", add: "Add a key entry", place: "Click the colour sample in the key.", kinds: ["line", "bar", "pie", "map", "area"], name: "Key entry" },
  ticks: { title: "Numbers on the vertical axis", add: "Add a number", place: "Click level with the number’s tick mark.", kinds: ["line", "bar"], name: "Axis number" },
  categories: { title: "Positions along the horizontal axis", add: "Add a position", place: "Click above the position’s tick mark, or on the middle of its bars.", kinds: ["line", "bar"], name: "Axis position" },
  points: { title: "Places", add: "Add a place", place: "Click the colour that the question asks about.", kinds: ["map", "area"], name: "Place" },
  regions: { title: "Parts of the map", add: "Add a part", place: "Drag a box around it.", kinds: ["map"], name: "Part of the map" },
};
const KINDS: Record<Kind, string> = { line: "Line graph", bar: "Bar chart", pie: "Pie chart", map: "Map", area: "Stacked area chart" };
const SENTENCES: Record<Op["type"], string> = {
  argmax: "Which entry is highest|at?", argmin: "Which entry is lowest|at?", max: "The highest value|at?", min: "The lowest value|at?",
  value: "The value of|entry|at", compare: "Which is larger|entry|second|at?", gap: "The difference between|entry|second|at", peak: "Where this is highest|entry", trough: "Where this is lowest|entry",
  change: "How much this changes|entry|at|to", mostChange: "Which entry rises the most|at|to", seriesAt: "Which entry is found here|point", mostOf: "Where there is most|entry", present: "Whether a part of the map has any|entry|region",
};
const WORDS: Record<string, string> = { entry: "", second: "or", at: "at", to: "to", point: "", region: "in" };
const NUMERIC = ["value", "max", "min", "gap", "change"];

const SENT_SIDE = 1024;
/** The copy that goes to the AI. The original stays here, and the engine measures that one. */
async function forSending(im: Raster, png: string): Promise<string> {
  const scale = SENT_SIDE / Math.max(im.width, im.height);
  if (scale >= 1) return png;
  const from = new OffscreenCanvas(im.width, im.height), to = new OffscreenCanvas(Math.round(im.width * scale), Math.round(im.height * scale));
  from.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), 0, 0);
  const c = to.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.drawImage(from, 0, 0, to.width, to.height);
  return asText(await to.convertToBlob({ type: "image/png" }));
}
const asText = (blob: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(",")[1]); r.readAsDataURL(blob); });

export function setupOwn(done: (f: Finished, id?: string) => Promise<string | undefined>, leave: () => void, measures: (im: Raster, spec: FigureSpec) => Promise<boolean>) {
  const section = $<HTMLElement>("#own"), intake = $<HTMLFormElement>("#intake"), marking = $<HTMLElement>("#marking");
  const drop = $<HTMLElement>("#drop"), file = $<HTMLInputElement>("#file"), question = $<HTMLTextAreaElement>("#own-question");
  const readButton = $<HTMLButtonElement>("#read"), handButton = $<HTMLButtonElement>("#by-hand"), privacy = $<HTMLElement>("#privacy"), trouble = $<HTMLElement>("#trouble");
  const wait = $<HTMLElement>("#reading"), groups = $<HTMLElement>("#groups"), overlay = $<SVGSVGElement>("#overlay"), problems = $<HTMLElement>("#problems"), go = $<HTMLButtonElement>("#go");
  const adult = $<HTMLInputElement>("#adult"), adultLine = $<HTMLElement>("#adult-line");
  const remember = $<HTMLInputElement>("#remember"), forget = $<HTMLButtonElement>("#forget"), readings = new Readings();
  const title = $<HTMLElement>("#own-title"), detail = $<HTMLElement>("#own-detail");
  let picture: { im: Raster; png: string } | undefined, work: Work | undefined, ready = false, stop: AbortController | undefined;
  let placing: Group | undefined, chosen: { group: Group | "plot"; i: number } | undefined, opening = 0, opened: Promise<void> = Promise.resolve();

  const complain = (text = "") => { trouble.textContent = text; };
  const paintPicture = (canvas: HTMLCanvasElement, im: Raster) => { canvas.width = im.width; canvas.height = im.height; canvas.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), 0, 0); };

  // ---- adding a figure
  function view(which: "intake" | "marking") {
    intake.hidden = which !== "intake"; marking.hidden = which !== "marking";
    title.textContent = which === "intake" ? "Check your own figure." : work!.byAI ? "Is everything where it should be?" : "Mark the key and the data.";
    detail.textContent = which === "intake" ? "Use one figure with its key, and one question about it."
      : work!.byAI ? "The AI only says where things are. Fix anything it got wrong: the pixels under these marks decide the result."
      : "Fit the dotted box around the data, then add the marks. The pixels under them decide the result.";
  }
  /** Large pictures take a moment to open. Whatever is pressed meanwhile waits for them. */
  const take = (blob?: Blob | null) => { if (blob) opened = load(blob); };
  async function load(blob: Blob) {
    const mine = ++opening;
    complain();
    try {
      const next = await openPicture(blob);
      if (mine !== opening) return;
      picture = next;
      paintPicture($("canvas", drop), next.im);
      drop.classList.add("filled");
      $("#choose").textContent = "Use a different picture";
      if (!question.value) question.focus();
    } catch (e) { if (mine === opening) complain((e as Error).message); }
  }
  $<HTMLButtonElement>("#choose").onclick = () => file.click();
  file.onchange = () => { take(file.files?.[0]); file.value = ""; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = (e) => { if (!drop.contains(e.relatedTarget as Node)) drop.classList.remove("over"); };
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); take(e.dataTransfer?.files[0]); };
  // A picture dropped beside the target would otherwise replace the page.
  for (const type of ["dragover", "drop"]) window.addEventListener(type, (e) => e.preventDefault());
  document.addEventListener("paste", (e) => {
    if (section.hidden || intake.hidden || stop) return;
    const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (image) { e.preventDefault(); take(image); }
  });

  const complete = async () => {
    await opened;
    if (!picture) { complain("Add a picture of the figure first."); $<HTMLElement>("#choose").focus(); return false; }
    if (!question.value.trim()) { complain("Type the question first."); question.focus(); return false; }
    complain();
    return true;
  };
  async function askReady() {
    let reason: string | undefined;
    try { const r = await fetch("/api/read", { cache: "no-store" }), reply = await r.json(); ready = r.ok && reply.ready === true; reason = reply.reason; } catch { ready = false; }
    readButton.hidden = adultLine.hidden = !ready;
    $<HTMLElement>("#remember-line").hidden = !ready && !remember.checked;
    handButton.className = ready ? "" : "main";
    privacy.textContent = ready
      ? "Reading sends the picture and question to Google’s Gemini on its free plan. Google may use them to improve its products, and its reviewers may see them, so don’t send unreleased papers. Marking by hand sends nothing. Your work lasts until you close or reload this page."
      : `${reason === "place" ? "Google’s free AI plan doesn’t cover your country" : reason === "spent" ? "Today’s free AI readings are used up until midnight Pacific time" : "AI reading is not switched on here"}, so you mark the key and axes yourself. Nothing leaves your browser, and your work lasts until you close or reload this page.`;
  }
  const reading = (on: boolean) => {
    wait.hidden = !on;
    intake.setAttribute("aria-busy", String(on));
    for (const e of intake.querySelectorAll<HTMLButtonElement>("button, textarea, input")) if (e.id !== "cancel") e.disabled = on;
    if (on) $<HTMLElement>("#cancel").focus();
  };
  intake.onsubmit = (e) => { e.preventDefault(); if (!stop) void (ready ? read() : byHand()); };
  async function byHand() {
    if (!await complete()) return;
    work = { ...picture!, draft: blank(picture!.im, question.value.trim()), byAI: false };
    showMarking();
  }
  handButton.onclick = () => void byHand();

  // ---- readings kept on this computer
  const showKept = () => { forget.hidden = !remember.checked; };
  remember.onchange = async () => {
    try {
      if (remember.checked) { await readings.remember(browserDisk()); localStorage.setItem("remember", "yes"); }
      else { localStorage.removeItem("remember"); await readings.forget(browserDisk()); }
    } catch { remember.checked = false; complain("This browser doesn’t let the page save anything."); }
    showKept();
  };
  forget.onclick = async () => { try { await readings.forget(browserDisk()); await readings.remember(browserDisk()); forget.textContent = "Forgotten"; setTimeout(() => { forget.textContent = "Forget them now"; }, 2000); } catch { complain("The saved readings could not be deleted. Clear this site’s data in your browser instead."); } };
  void (async () => { try { if (localStorage.getItem("remember") === "yes") { await readings.remember(browserDisk()); remember.checked = true; } } catch { /* nothing is saved then */ } showKept(); })();

  /** One of our figures, with what Gemini said about it earlier. It works without the AI. */
  $<HTMLButtonElement>("#example").onclick = async () => {
    if (stop) return;
    complain();
    try {
      const example = await (await fetch(new URL("./figures/example.json", import.meta.url))).json();
      const next = await openPicture(await (await fetch(new URL(`./figures/${example.figure}.png`, import.meta.url))).blob());
      opening++;
      picture = next; question.value = example.question;
      paintPicture($("canvas", drop), next.im); drop.classList.add("filled");
      const { draft, problem } = fromReading(example.reading, next.im, example.question);
      work = { ...next, draft, problem, byAI: true, note: `This is our own figure. Gemini read it on ${example.read}, and that reading was saved. Nothing was sent just now.` };
      showMarking();
    } catch { complain("The example could not be loaded. Check the connection and try again."); }
  };
  $<HTMLButtonElement>("#cancel").onclick = () => stop?.abort();
  async function read() {
    if (!await complete() || stop) return;
    if (!adult.checked) { complain("AI reading is only for people aged 18 or over. Tick the box, or mark the figure by hand."); adult.focus(); return; }
    const { im, png } = picture!, text = question.value.trim(), mine = stop = new AbortController();
    reading(true);
    try {
      const post = async (body: object) => {
        const response = await fetch("/api/read", { method: "POST", signal: mine.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, question: text, adult: true }) });
        const reply = await response.json().catch(() => undefined);
        if (!response.ok || !reply) throw new Error(reply?.error ?? (response.status === 429 ? "You have used AI reading a lot in the last few minutes. Wait ten minutes, or mark the figure by hand." : "The figure could not be read. Try again, or mark it by hand."));
        return reply;
      };
      const figure = await figureId(im);
      // The engine is the judge of a reading: it is good enough when the question can be measured from it, in full colour.
      const usable = async (r: unknown) => { const { draft } = fromReading(r as never, im, text); try { return !gaps(draft).length && await measures(im, toSpec(im, draft)); } catch { return false; } };
      let reply = await readings.find(figure, text), note = reply && "You had this read before, so nothing was sent this time.";
      const parts = reply ? undefined : readings.parts(figure);
      if (parts) {
        // The figure is known, so only the new question and the names go out.
        const names = (xs: any[]) => (xs ?? []).map((x) => x.label).filter(Boolean);
        reply = { ...parts, ...await post({ names: { kind: parts.kind, key: names(parts.key), categories: names(parts.categories) } }) };
        if (!await usable(reply)) reply = undefined; else note = "This figure was read before, so only the new question was sent.";
      }
      let good = !!reply;
      if (!reply) {
        const sent = { image: await forSending(im, png), width: im.width, height: im.height };
        reply = await post(sent);
        if (!(good = await usable(reply))) {
          // One more try, by a stronger model. If that is no better, the visitor starts from the first reading.
          const second = await post({ ...sent, again: true }).catch((e) => { if (mine.signal.aborted) throw e; });
          if (second && await usable(second)) { reply = second; good = true; }
        }
      }
      const { draft, problem } = fromReading(reply, im, text);
      if (good) await readings.keep(figure, text, reply).catch(() => { /* only a convenience */ });
      work = { im, png, draft, problem, note, byAI: true };
      reading(false);
      showMarking();
    } catch (e) {
      reading(false);
      if (!mine.signal.aborted) complain(e instanceof TypeError ? "The connection was lost. Try again, or mark the figure by hand." : (e as Error).message);
      readButton.focus();
    } finally { stop = undefined; }
  }

  // ---- checking the reading
  function showMarking() {
    placing = undefined; chosen = undefined;
    paintPicture($("#marked"), work!.im);
    $<HTMLElement>("#stage").style.aspectRatio = `${work!.im.width} / ${work!.im.height}`;
    $<HTMLElement>("#stage").style.setProperty("--shape", String(work!.im.width / work!.im.height));
    overlay.setAttribute("viewBox", `0 0 ${work!.im.width} ${work!.im.height}`);
    view("marking");
    const notes = [...work!.note ? [work!.note] : [], ...work!.problem ? [`The AI noted: ${work!.problem}`] : []];
    if (work!.byAI && !work!.draft.ask.type) notes.push("The AI could not match this question to something Same Paper can measure. Choose the closest one, or try another question.");
    tell(notes);
    fill();
    draw();
    title.focus();
    scrollTo({ top: 0 });
  }
  const tell = (lines: string[]) => problems.replaceChildren(...lines.map((l) => make("p", "", l)));

  const unit = () => work!.im.width / Math.max(1, overlay.getBoundingClientRect().width || 700); // image pixels per screen pixel
  function draw() {
    const d = work!.draft, u = unit(), [px, py, pw, ph] = d.plot, shapes: SVGElement[] = [];
    const mark = (group: Group | "plot", i: number, label: string, body: (on: boolean) => SVGElement[], corner?: [number, number]) => {
      const on = chosen?.group === group && chosen.i === i;
      const g = svg("g", { class: `spot ${group}${on ? " on" : ""}`, tabindex: 0, role: "button", "aria-label": `${group === "plot" ? "Area with the data" : `${GROUPS[group].name} ${label}`}. Arrow keys move it${corner ? ", Control and arrow keys resize it" : ""}.`, "data-group": group, "data-i": i });
      for (const s of body(on)) {
        const halo = s.cloneNode() as SVGElement;
        halo.classList.add("halo");
        g.append(halo, s);
      }
      if (corner && on) g.append(svg("rect", { class: "corner", x: corner[0] - 5 * u, y: corner[1] - 5 * u, width: 10 * u, height: 10 * u }));
      if (on && label) {
        const t = svg("text", { x: 0, y: 0, "font-size": 13 * u, "stroke-width": 4 * u }); // placed once its size is known
        t.textContent = label; g.append(t);
      }
      g.onpointerdown = (e) => grab(e, group, i, (e.target as Element).classList.contains("corner"));
      g.onkeydown = (e) => nudge(e, group, i);
      g.onfocus = () => choose(group, i, false);
      shapes.push(g);
    };
    const rect = ([x, y, w, h]: Box) => svg("rect", { x, y, width: Math.max(1, w), height: Math.max(1, h) });
    mark("plot", 0, "", () => [rect(d.plot)], [px + pw, py + ph]);
    for (const group of Object.keys(GROUPS) as Group[]) if (GROUPS[group].kinds.includes(d.kind)) {
      if (group === "regions") d.regions.forEach((r, i) => mark(group, i, r.label, () => [rect(r.box)], [r.box[0] + r.box[2], r.box[1] + r.box[3]]));
      if (group === "series") d.series.forEach((s, i) => mark(group, i, s.label, () => [rect(s.swatch)], [s.swatch[0] + s.swatch[2], s.swatch[1] + s.swatch[3]]));
      if (group === "ticks") d.ticks.forEach((t, i) => mark(group, i, String(t.value), (on) => [svg("line", { x1: px - 6 * u, x2: on ? px + pw : px + 9 * u, y1: t.y, y2: t.y })]));
      if (group === "categories") d.categories.forEach((c, i) => mark(group, i, c.label, (on) => [svg("line", { x1: c.x, x2: c.x, y1: on ? py : py + ph - 9 * u, y2: py + ph + 6 * u })]));
      if (group === "points") d.points.forEach((p, i) => mark(group, i, p.label, () => [svg("circle", { cx: p.x, cy: p.y, r: 9 * u }), svg("path", { d: `M${p.x - 3 * u} ${p.y}h${6 * u}M${p.x} ${p.y - 3 * u}v${6 * u}` })]));
    }
    overlay.replaceChildren(...shapes);
    const named = overlay.querySelector<SVGTextElement>(".on text");
    if (named) {
      const own = (named.parentNode as SVGGElement).querySelector(".halo")!.getBoundingClientRect(), all = overlay.getBoundingClientRect(), size = named.getBBox();
      const left = (own.left - all.left) * u, top = (own.top - all.top) * u;
      named.setAttribute("x", String(Math.max(2 * u, Math.min(work!.im.width - size.width - 2 * u, left))));
      named.setAttribute("y", String(top > 20 * u ? top - 6 * u : (own.bottom - all.top) * u + 16 * u));
    }
  }
  function choose(group: Group | "plot", i: number, focus: boolean) {
    if (chosen?.group !== group || chosen.i !== i) { chosen = { group, i }; draw(); }
    for (const row of groups.querySelectorAll<HTMLElement>("[data-group]")) row.classList.toggle("on", row.dataset.group === group && Number(row.dataset.i) === i);
    if (focus || document.activeElement === document.body) $<SVGElement>(`[data-group="${group}"][data-i="${i}"]`, overlay)?.focus({ preventScroll: true });
  }
  const clampBox = ([x, y, w, h]: Box): Box => {
    const { width, height } = work!.im;
    w = Math.min(width, Math.max(4, w)); h = Math.min(height, Math.max(4, h));
    return [Math.min(width - w, Math.max(0, x)), Math.min(height - h, Math.max(0, y)), w, h];
  };
  /** Reads or writes the place of one mark, whatever kind it is. */
  function place(group: Group | "plot", i: number, change?: (at: Box) => Box): Box {
    const d = work!.draft, { width, height } = work!.im, x = (v: number) => Math.min(width - 1, Math.max(0, v)), y = (v: number) => Math.min(height - 1, Math.max(0, v));
    if (group === "plot") { if (change) d.plot = clampBox(change(d.plot)); return d.plot; }
    if (group === "series") { const s = d.series[i]; if (change) s.swatch = clampBox(change(s.swatch)); return s.swatch; }
    if (group === "regions") { const r = d.regions[i]; if (change) r.box = clampBox(change(r.box)); return r.box; }
    if (group === "ticks") { const t = d.ticks[i], at: Box = [0, t.y, 0, 0]; if (change) t.y = y(change(at)[1]); return at; }
    const p = d[group][i], at: Box = [p.x, "y" in p ? p.y : 0, 0, 0];
    if (change) { const to = change(at); p.x = x(to[0]); if ("y" in p) p.y = y(to[1]); }
    return at;
  }
  const settle = (group: Group | "plot", i: number) => { // a hand is as imprecise as a model, so fit the box to the ink
    if (group !== "series") return;
    const s = work!.draft.series[i];
    s.swatch = snapSwatch(work!.im, s.swatch);
    sample(i);
  };
  const point = (e: PointerEvent): [number, number] => { const b = overlay.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * work!.im.width, (e.clientY - b.top) / b.height * work!.im.height]; };
  function grab(e: PointerEvent, group: Group | "plot", i: number, corner: boolean) {
    if (placing || e.button) return;
    e.preventDefault(); e.stopPropagation();
    choose(group, i, true);
    const [sx, sy] = point(e), start = [...place(group, i)] as Box;
    let moved = false;
    overlay.setPointerCapture(e.pointerId);
    overlay.onpointermove = (m) => {
      const [x, y] = point(m), dx = x - sx, dy = y - sy;
      moved ||= Math.hypot(dx, dy) > 2 * unit();
      if (!moved) return;
      place(group, i, () => (corner ? [start[0], start[1], start[2] + dx, start[3] + dy] : [start[0] + dx, start[1] + dy, start[2], start[3]]));
      draw();
    };
    overlay.onpointerup = overlay.onpointercancel = () => { overlay.onpointermove = overlay.onpointerup = overlay.onpointercancel = null; if (moved) settle(group, i); draw(); choose(group, i, true); };
  }
  function nudge(e: KeyboardEvent, group: Group | "plot", i: number) {
    if ((e.key === "Delete" || e.key === "Backspace") && group !== "plot") { e.preventDefault(); return remove(group, i); }
    const step = e.shiftKey ? 10 : 1, by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (!by) return;
    e.preventDefault();
    place(group, i, ([x, y, w, h]) => (e.ctrlKey ? [x, y, w + by[0], h + by[1]] : [x + by[0], y + by[1], w, h]));
    if (group === "series") sample(i);
    draw();
    $<SVGElement>(`[data-group="${group}"][data-i="${i}"]`, overlay).focus({ preventScroll: true });
  }

  // ---- adding and removing marks
  const setPlacing = (group?: Group) => {
    placing = group;
    overlay.classList.toggle("placing", !!group);
    $("#hint").textContent = group ? `${GROUPS[group].place} Press Escape to stop.` : "Drag a mark to move it. Click a box to resize it by its corner.";
    for (const b of groups.querySelectorAll<HTMLElement>("[data-add]")) b.setAttribute("aria-pressed", String(b.dataset.add === group));
  };
  function add(group: Group, [x, y]: [number, number], w = 0, h = 0) {
    const d = work!.draft, { im } = work!, u = unit();
    if (group === "series") d.series.push({ label: "", directLabel: false, swatch: snapSwatch(im, clampBox([x - 14 * u, y - 9 * u, 28 * u, 18 * u])) });
    if (group === "ticks") d.ticks.push({ value: NaN, y });
    if (group === "categories") d.categories.push({ label: "", x, w: 0 });
    if (group === "points") d.points.push({ label: "", x, y });
    if (group === "regions") d.regions.push({ label: "", box: clampBox(w > 6 && h > 6 ? [x, y, w, h] : [x - im.width * .1, y - im.height * .1, im.width * .2, im.height * .2]) });
    const i = d[group].length - 1;
    setPlacing();
    fill(); draw(); choose(group, i, false);
    $<HTMLInputElement>(`[data-group="${group}"][data-i="${i}"] input`, groups).focus();
  }
  function remove(group: Group, i: number) {
    work!.draft[group].splice(i, 1);
    chosen = undefined;
    fill(); draw();
    $<HTMLElement>(`[data-add="${group}"]`, groups).focus();
  }
  overlay.addEventListener("pointerdown", (e) => {
    if (!placing || e.button) return;
    e.preventDefault();
    const group = placing, from = point(e);
    overlay.setPointerCapture(e.pointerId);
    overlay.onpointerup = (m) => {
      overlay.onpointerup = null;
      const to = point(m);
      if (group === "regions") add(group, [Math.min(from[0], to[0]), Math.min(from[1], to[1])], Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
      else add(group, to);
    };
  });
  section.addEventListener("keydown", (e) => { if (e.key === "Escape" && placing) { e.preventDefault(); setPlacing(); } });

  /** The colour the engine will take from this key entry, shown as the pixels themselves. */
  function sample(i: number) {
    const c = groups.querySelector<HTMLCanvasElement>(`[data-group="series"][data-i="${i}"] canvas`), { im, draft } = work!;
    if (!c) return;
    const [x, y, w, h] = draft.series[i].swatch.map(Math.round) as Box, context = c.getContext("2d")!, k = Math.min(c.width / w, c.height / h);
    context.fillStyle = "#fff"; context.fillRect(0, 0, c.width, c.height);
    const part = document.createElement("canvas");
    part.width = Math.max(1, w); part.height = Math.max(1, h);
    part.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), -x, -y);
    context.drawImage(part, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k);
  }
  function select(label: string, options: [string, string][], value: string, change: (v: string) => void) {
    const s = make("select");
    s.setAttribute("aria-label", label);
    s.append(...options.map(([v, t]) => { const o = make("option", "", t); o.value = v; return o; }));
    s.value = options.some(([v]) => v === value) ? value : options[0]?.[0] ?? "";
    s.onchange = () => change(s.value);
    return s;
  }
  function fill() {
    const d = work!.draft, parts: HTMLElement[] = [];
    const kind = make("div", "group"), kindTitle = make("h2", "", "Kind of figure");
    kind.append(kindTitle, select("Kind of figure", Object.entries(KINDS), d.kind, (v) => { d.kind = v as Kind; d.ask = { ...blank(work!.im, "").ask }; chosen = undefined; fill(); draw(); }));
    const ask = make("div", "group sentence");
    ask.append(make("h2", "", "What the question asks for"), make("p", "quoted", d.text));
    fillAsk(ask);
    parts.push(ask, kind);
    for (const group of Object.keys(GROUPS) as Group[]) {
      const g = GROUPS[group];
      if (!g.kinds.includes(d.kind)) continue;
      const block = make("div", "group");
      block.append(make("h2", "", g.title));
      const rows = make("div", `rows ${group}`);
      d[group].forEach((x, i) => {
        const row = make("div", "row"), input = make("input"), away = make("button", "plain", "Remove");
        row.dataset.group = group; row.dataset.i = String(i);
        if (group === "series") { const c = make("canvas"); c.width = 60; c.height = 32; c.setAttribute("aria-hidden", "true"); row.append(c); }
        input.type = "text"; input.maxLength = 120; input.autocomplete = "off";
        if ("value" in x) { input.inputMode = "decimal"; input.value = Number.isFinite(x.value) ? String(x.value) : ""; } else input.value = x.label;
        input.setAttribute("aria-label", `${g.name} ${i + 1}`);
        input.onfocus = () => choose(group, i, false);
        input.oninput = () => {
          if ("value" in x) x.value = input.value.trim() ? Number(input.value.trim().replace(/,/g, "").replace(/[−–]/g, "-")) : NaN;
          else {
            // The question refers to marks by name, so a corrected name carries over.
            const used = d[group as "series"], alone = used.filter((o) => o.label === x.label).length === 1;
            if (alone && x.label) for (const [field, from] of Object.entries({ entry: "series", second: "series", at: "categories", to: "categories", point: "points", region: "regions" })) if (from === group && d.ask[field as "entry"] === x.label) d.ask[field as "entry"] = input.value.trim();
            x.label = input.value.trim();
            fillAsk(ask);
          }
          draw();
        };
        away.type = "button"; away.setAttribute("aria-label", `Remove ${g.name.toLowerCase()} ${i + 1}`); away.onclick = () => remove(group, i);
        row.append(input, away);
        rows.append(row);
      });
      const more = make("button", "plain", g.add);
      more.type = "button"; more.dataset.add = group; more.setAttribute("aria-pressed", "false");
      // From the keyboard there is no click to follow, so the mark starts in the middle and is moved with the arrow keys.
      more.onclick = (e) => {
        if (e.detail === 0) return add(group, [d.plot[0] + d.plot[2] / 2, d.plot[1] + d.plot[3] / 2]);
        setPlacing(placing === group ? undefined : group);
        if (placing && innerWidth <= 1020) $("#stage").scrollIntoView({ block: "center" });
      };
      block.append(rows, more);
      parts.push(block);
    }
    groups.replaceChildren(...parts);
    d.series.forEach((_, i) => sample(i));
    setPlacing(placing);
  }
  function fillAsk(box: HTMLElement) {
    const d = work!.draft, line = box.querySelector(".blanks") ?? make("div", "blanks"), focused = line.contains(document.activeElement);
    const lists: Record<string, string[]> = { entry: d.series.map((s) => s.label), second: d.series.map((s) => s.label), at: d.categories.map((c) => c.label), to: d.categories.map((c) => c.label), point: d.points.map((p) => p.label), region: [...new Set(d.regions.map((r) => r.label))] };
    const names: Record<string, string> = { entry: "Key entry", second: "Second key entry", at: "Position", to: "End position", point: "Place", region: "Part of the map" };
    const type = select("What the question asks for", [["", "Choose one"], ...ASKABLE[d.kind].map((t) => [t, SENTENCES[t].split("|")[0]] as [string, string])], d.ask.type, (v) => { d.ask = { ...d.ask, type: v as Op["type"] }; fillAsk(box); });
    const cells: Element[] = [type];
    for (const need of d.ask.type ? SENTENCES[d.ask.type].split("|").slice(1) : []) {
      const field = need.replace("?", "") as "entry", open = NEEDS[d.ask.type as Op["type"]].includes(`${field}?`);
      if (d.kind === "pie" && field === ("at" as string)) continue;
      const cell = make("label", "blank", WORDS[field]);
      cell.append(select(names[field], [["", open ? "any position" : "Choose one"], ...lists[field].filter(Boolean).map((l) => [l, l] as [string, string])], d.ask[field], (v) => { d.ask[field] = v; }));
      cells.push(cell);
    }
    if (NUMERIC.includes(d.ask.type)) {
      const cell = make("label", "blank", "in"), input = make("input");
      input.type = "text"; input.placeholder = "unit"; input.maxLength = 40; input.value = d.unit.trim(); input.setAttribute("aria-label", "Unit of the answer");
      input.oninput = () => { const v = input.value.trim(); d.unit = v && !/^[%°]/.test(v) ? ` ${v}` : v; };
      cell.append(input); cells.push(cell);
    }
    line.replaceChildren(...cells);
    if (!line.parentNode) box.append(line);
    if (focused) type.focus();
  }

  go.onclick = async () => {
    const w = work!, missing = gaps(w.draft);
    if (w.draft.ticks.some((t) => !Number.isFinite(t.value)) && GROUPS.ticks.kinds.includes(w.draft.kind)) missing.unshift("Give every mark on the vertical axis its number.");
    if (GROUPS.categories.kinds.includes(w.draft.kind) && w.draft.categories.some((c) => !c.label) || GROUPS.points.kinds.includes(w.draft.kind) && w.draft.points.some((p) => !p.label) || w.draft.kind === "map" && w.draft.regions.some((r) => !r.label)) missing.unshift("Name every mark, or remove it.");
    tell(missing);
    if (missing.length) { problems.focus(); return; }
    go.disabled = true; go.textContent = "Checking";
    try {
      const draft = structuredClone(w.draft), wrong = await done({ im: w.im, spec: toSpec(w.im, draft), draft, byAI: w.byAI }, w.id);
      if (wrong) { tell([wrong]); problems.focus(); } else { work = undefined; picture = undefined; reset(); }
    } catch (e) { tell([(e as Error).message]); problems.focus(); } finally { go.disabled = false; go.textContent = "Check this question"; }
  };
  function reset() { drop.classList.remove("filled"); question.value = ""; $("#choose").textContent = "Choose a picture"; complain(); }
  $<HTMLButtonElement>("#back").onclick = () => { const w = work!; if (w.id) return leave(); picture = { im: w.im, png: w.png }; question.value = w.draft.text; paintPicture($("canvas", drop), w.im); drop.classList.add("filled"); work = undefined; view("intake"); question.focus(); };
  new ResizeObserver(() => { if (work && !marking.hidden && !section.hidden) draw(); }).observe(overlay);

  return {
    open() { section.hidden = false; void askReady(); if (work && !work.id) view("marking"); else { work = undefined; view("intake"); } title.focus(); if (work) draw(); },
    edit(f: Finished, id: string) { section.hidden = false; void askReady(); work = { im: f.im, png: "", draft: structuredClone(f.draft), byAI: f.byAI, id }; showMarking(); },
    close() { section.hidden = true; },
  };
}
