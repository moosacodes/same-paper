// Checking a whole exam paper: find the figures that use colour and the questions that need them,
// read each figure, let a person confirm it, and put the repaired figures back into the original file.
import type { Condition } from "../engine/color.ts";
import { fromReading, toSpec, type Draft } from "../engine/locate.ts";
import type { Paper, PaperFigure, PaperQuestion, Seen } from "../engine/paper.ts";
import type { Box, Raster, Verdict } from "../engine/types.ts";
import type { Papers, Repaired } from "./inspect.ts";
import { openPicture, type Finished } from "./own.ts";
import { canvasOf, openPdf, turned, type Pdf, type Stamp } from "./pdf.ts";
import { readFigure, service, whyNot, type Measures, type Picture } from "./reading.ts";

/** What the rest of the app does for this screen. */
export interface Host {
  look(image: Raster, page: { width: number; height: number; words: Seen["words"] }, index: number): Promise<Seen>;
  measures: Measures;
  /** Registers a figure with the checker. It joins the list of questions once it is confirmed. */
  add(id: string, number: string, marks: number, f: Finished, confirmed: boolean): void;
  check(id: string, condition: Condition): Promise<Papers>;
  mend(id: string): Promise<Repaired>;
  mark(v: Verdict): SVGElement;
  boxed(number: string): HTMLElement;
  open(id: string): void;
  /** Opens the marking screen on what the AI found. */
  review(id: string, f: Picture & { draft: Draft; byAI: boolean; problem?: string; note?: string }): void;
  /** Opens the screen for a new figure, already filled in. */
  start(p: Picture, text: string, id?: string): void;
  show(): void;
  clear(): void;
}

type State = "waiting" | "reading" | "read" | "confirmed" | "cannot";
interface Item { id: string; q: PaperQuestion; figure: number; state: State; picture?: Picture; draft?: Draft; byAI: boolean; problem?: string; note?: string; why?: string; verdicts?: Partial<Record<Condition, Verdict>> }

const $ = <T extends Element>(s: string, from: ParentNode = document) => from.querySelector(s) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => { const e = document.createElement(tag); e.className = className; e.textContent = text; return e; };
const VIEWS: [Condition, string][] = [["gray", "gray print"], ["protan", "red-blind"], ["deutan", "green-blind"], ["tritan", "blue-blind"]];
const LOOK = 1.5, THUMB = 0.62, SHORT = 3, MOST_PAGES = 120, MOST_BYTES = 80_000_000;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Questions with no single right answer to read off the figure. Asking the AI about them would be a waste. */
const OPEN = /(^|[,.] ?)(using [^,]*, ?)?(suggest|explain|outline|describe|assess|evaluate|discuss|analyse|analyze|justify|compare the|complete|draw|sketch|define)\b/i;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const title = (name?: string) => (name ? name[0].toUpperCase() + name.slice(1) : "This figure");
const worst = (i: Item): Verdict | undefined => { const v = Object.values(i.verdicts ?? {}); return v.length ? (v.includes("broken") ? "broken" : v.includes("uncertain") ? "uncertain" : "safe") : undefined; };

export function setupWhole(host: Host) {
  const section = $<HTMLElement>("#whole"), intake = $<HTMLElement>("#whole-intake"), result = $<HTMLElement>("#whole-result"), drop = $<HTMLElement>("#whole-drop"), file = $<HTMLInputElement>("#whole-file");
  const heading = $<HTMLElement>("#whole-title"), detail = $<HTMLElement>("#whole-detail"), trouble = $<HTMLElement>("#whole-trouble"), pagesBox = $<HTMLElement>("#pages"), rows = $<HTMLElement>("#needs");
  const readAll = $<HTMLButtonElement>("#read-all"), saveButton = $<HTMLButtonElement>("#save-paper"), privacy = $<HTMLElement>("#whole-privacy"), adultLine = $<HTMLElement>("#whole-adult-line"), adult = $<HTMLInputElement>("#whole-adult"), saved = $<HTMLElement>("#whole-saved");
  let pdfs: Pdf[] = [], places: { pdf: Pdf; page: number }[] = [], paper: Paper | undefined, items: Item[] = [], sample = false, ai = { ready: false, reason: undefined as string | undefined };
  let turn = 0, stop: AbortController | undefined, saving = false;

  const complain = (text = "") => { trouble.textContent = text; };
  const at = (f: PaperFigure) => places[f.page];

  // ---- opening the files
  async function take(files: { name: string; data: Uint8Array }[], ours?: Sample[]) {
    const mine = ++turn;
    stop?.abort();
    complain();
    heading.textContent = "Reading the paper.";
    detail.textContent = "";
    intake.hidden = true; result.hidden = true;
    const progress = $<HTMLElement>("#whole-progress");
    progress.hidden = false;
    const opened: Pdf[] = [], canvases: HTMLCanvasElement[] = [], seen: Seen[] = [], where: typeof places = [];
    try {
      for (const f of files) opened.push(await openPdf(f.data, f.name));
      const total = opened.reduce((n, p) => n + p.count, 0);
      if (total > MOST_PAGES) throw new Error(`That is ${total} pages. Use up to ${MOST_PAGES} at a time.`);
      for (const pdf of opened) for (let i = 0; i < pdf.count; i++) {
        if (mine !== turn) return;
        $("p", progress).textContent = `Looking for colour on page ${where.length + 1} of ${total}. Nothing leaves your browser.`;
        const [{ width, height }, words, canvas] = await Promise.all([pdf.size(i), pdf.words(i), pdf.draw(i, LOOK)]);
        const image = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        seen.push(await host.look({ width: image.width, height: image.height, data: image.data }, { width, height, words }, where.length));
        const small = make("canvas");
        small.width = Math.round(width * THUMB * 1.5); small.height = Math.round(height * THUMB * 1.5);
        const c = small.getContext("2d")!; c.imageSmoothingQuality = "high"; c.drawImage(canvas, 0, 0, small.width, small.height);
        canvases.push(small); where.push({ pdf, page: i });
      }
      if (mine !== turn) return;
      host.clear();
      for (const p of pdfs) p.close();
      pdfs = opened; places = where; sample = !!ours;
      paper = await findQuestions(seen);
      items = paper.questions.flatMap((q): Item[] => {
        if (!q.figures.length) return [];
        const why = (q.marks ?? 1) > SHORT ? `${count(q.marks!, "mark")}. Answers this long aren’t checked.` : OPEN.test(q.text) ? "It asks for a written answer, not something read off the figure." : q.figures.length > 1 ? "It needs more than one figure, and only one can be checked at a time." : undefined;
        return [{ id: `paper ${q.number}`, q, figure: q.figures[0], byAI: false, state: why ? "cannot" : "waiting", why }];
      });
      showPages(canvases);
      progress.hidden = true;
      result.hidden = false;
      if (ours) await useSample(ours, mine); else ai = await service() as typeof ai;
      if (mine !== turn) return;
      update();
      heading.focus({ preventScroll: true });
      scrollTo({ top: 0 });
    } catch (e) {
      for (const p of opened) p.close();
      if (mine !== turn) return;
      progress.hidden = true;
      if (pdfs.length && paper) { result.hidden = false; update(); } else blankPage();
      complain((e as Error).message);
    }
  }
  const findQuestions = async (seen: Seen[]) => (await import("../engine/paper.ts")).readPaper(seen);

  interface Sample { number: string; box: Box; read: string; reading: unknown }
  /** Our own paper, with what Gemini said about it earlier and positions we have already confirmed. */
  async function useSample(ours: Sample[], mine: number) {
    await Promise.all(ours.map(async (s) => {
      const i = items.find((i) => i.q.number === s.number);
      if (!i || mine !== turn) return;
      // Browsers draw a page slightly differently. The saved positions belong to the saved box.
      paper!.figures[i.figure].box = s.box;
      i.picture = await crop(paper!.figures[i.figure]);
      const { draft, problem } = fromReading(s.reading, i.picture.im, i.q.text);
      Object.assign(i, { draft, problem, byAI: true, note: `This is our own paper. Gemini read it on ${s.read}, and that reading was saved. Nothing was sent just now.` });
      await judge(i, true);
      if (mine === turn) update();
    }));
  }

  /** The figure at a size the engine can measure, the right way up. */
  async function crop(f: PaperFigure): Promise<Picture> {
    const { pdf, page } = at(f), scale = Math.min(3, 1600 / Math.max(f.box[2], f.box[3]));
    const canvas = turned(await pdf.draw(page, scale, f.box), f.turn);
    return openPicture(await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("This figure could not be drawn."))), "image/png")));
  }
  const finished = (i: Item): Finished => ({ im: i.picture!.im, draft: i.draft!, spec: toSpec(i.picture!.im, i.draft!), byAI: i.byAI });
  async function judge(i: Item, confirmed: boolean) {
    host.add(i.id, i.q.number, i.q.marks ?? 1, finished(i), confirmed);
    i.verdicts = Object.fromEntries(await Promise.all(VIEWS.map(async ([c]) => [c, (await host.check(i.id, c)).verdict])));
    i.state = confirmed ? "confirmed" : "read";
  }

  // ---- the paper on the desk
  function showPages(canvases: HTMLCanvasElement[]) {
    pagesBox.replaceChildren(...canvases.map((canvas, page) => {
      const sheet = make("figure", "page"), inside = make("div", "leaf");
      canvas.setAttribute("aria-hidden", "true");
      inside.append(canvas);
      const figures = paper!.figures.flatMap((f, n) => (f.page === page ? [n] : []));
      const w = canvas.width / (THUMB * 1.5), h = canvas.height / (THUMB * 1.5);
      for (const n of figures) {
        const [x, y, fw, fh] = paper!.figures[n].box, b = make("button", "spotted");
        b.type = "button"; b.dataset.figure = String(n);
        b.style.cssText = `left:${x / w * 100}%;top:${y / h * 100}%;width:${fw / w * 100}%;height:${fh / h * 100}%`;
        b.onclick = () => void openFigure(n);
        inside.append(b);
      }
      sheet.append(inside, make("figcaption", "", String(page + 1)));
      if (!figures.length) sheet.classList.add("idle");
      return sheet;
    }));
  }
  function update() {
    const figures = paper!.figures.filter((_, n) => paper!.questions.some((q) => q.figures.includes(n))).length, asked = paper!.questions.length;
    const judged = items.filter((i) => i.verdicts), bad = judged.filter((i) => worst(i) !== "safe"), waiting = items.filter((i) => i.state === "waiting"), open = items.filter((i) => i.state === "read");
    const reading = new Set(items.filter((i) => i.state === "reading" || i.state === "waiting").map((i) => i.figure)).size;
    if (stop) heading.textContent = `Reading ${count(reading, "figure")}.`;
    else if (!items.length) heading.textContent = paper!.figures.length ? "No question could be matched to a colour figure." : "Nothing here depends on colour.";
    else if (!judged.length) heading.textContent = `${count(items.length, "question")} ${items.length === 1 ? "uses" : "use"} a colour figure.`;
    else heading.textContent = bad.length ? `${count(bad.length, "question")} can’t be relied on without colour.` : `The ${count(judged.length, "question")} checked so far still work${judged.length === 1 ? "s" : ""} without colour.`;
    const words = [`${count(places.length, "page")}, ${count(asked, "question")}, ${count(items.length, "question")} matched to ${count(figures, "colour figure")}.`];
    if (!asked) words[0] = `${count(places.length, "page")} with no question numbers that could be read. If this is a scan, click a figure to check it yourself.`;
    if (paper!.photos) words.push(`${count(paper!.photos, "photograph or shaded picture", "photographs or shaded pictures")} left out.`);
    if (open.length && !stop) words.push(`${open.length === 1 ? "One result is" : `${open.length} results are`} waiting for you to confirm what the AI marked.`);
    detail.textContent = words.join(" ");

    rows.replaceChildren(...items.map(row));
    for (const b of pagesBox.querySelectorAll<HTMLElement>(".spotted")) {
      const n = Number(b.dataset.figure), here = items.filter((i) => i.q.figures.includes(n)), verdicts = here.map(worst).filter(Boolean) as Verdict[];
      const v = (["broken", "uncertain", "safe"] as Verdict[]).find((v) => verdicts.includes(v));
      b.classList.toggle("unused", !here.length);
      // Drawn once, so a mark does not redraw itself each time another question finishes.
      if (b.dataset.verdict !== (v ?? "")) { b.dataset.verdict = v ?? ""; b.replaceChildren(...v ? [host.mark(v)] : []); }
      b.setAttribute("aria-label", `${title(paper!.figures[n].name)}, page ${paper!.figures[n].page + 1}${here.length ? `, question ${list(here.map((i) => i.q.number))}` : ", not matched to a question"}${v ? `, ${v === "safe" ? "works" : v}` : ""}. Open it.`);
    }
    readAll.hidden = !stop && (!waiting.length || !ai.ready);
    readAll.textContent = stop ? "Stop reading" : `Read ${count(new Set(waiting.map((i) => i.figure)).size, "figure")} with AI`;
    readAll.className = stop ? "" : "main";
    adultLine.hidden = !waiting.length || !ai.ready || !!stop;
    const ready = items.filter((i) => i.state === "confirmed" && worst(i) !== "safe");
    saveButton.hidden = !ready.length;
    saveButton.className = waiting.length && ai.ready ? "" : "main";
    saveButton.disabled = saving;
    saveButton.textContent = saving ? "Repairing" : "Save the repaired paper";
    privacy.textContent = sample ? "We wrote this paper and drew its figures. Gemini’s readings of it were saved, and we confirmed them, so nothing is sent."
      : !items.length ? "" : ai.ready ? "Reading sends each figure above, and its question, to Google’s Gemini on its free plan. The rest of the paper stays in your browser. Google may use what is sent to improve its products, and its reviewers may see it, so don’t send unreleased papers. Marking by hand sends nothing."
      : `${whyNot(ai.reason)}, so open each question and mark its key and axes yourself. Nothing leaves your browser.`;
  }
  function verdictWords(i: Item) {
    const of = (v: Verdict) => VIEWS.filter(([c]) => i.verdicts![c] === v).map(([, n]) => n), broken = of("broken"), unsure = of("uncertain");
    return [broken.length ? `Broken: ${broken.join(", ")}.` : "", unsure.length ? `Uncertain: ${unsure.join(", ")}.` : "", !broken.length && !unsure.length ? "Works in gray print and for colour-blind students." : ""].filter(Boolean).join(" ");
  }
  function row(i: Item) {
    const li = make("li"), b = make("button", "need"), slot = make("span", "slot"), text = make("span", "said"), v = worst(i);
    b.type = "button";
    text.append(make("span", "quote", i.q.text), make("span", "state", {
      waiting: `${title(paper!.figures[i.figure].name)}. Not checked yet.`, reading: "Reading the figure.", cannot: i.why ?? "This can’t be checked.",
      read: i.verdicts ? `${verdictWords(i)} Confirm the marks to use this.` : "", confirmed: i.verdicts ? verdictWords(i) : "",
    }[i.state]));
    if (v) slot.append(host.mark(v));
    if (i.state === "read") b.classList.add("open");
    b.append(host.boxed(i.q.number), text, slot);
    b.onclick = () => void openItem(i);
    li.append(b);
    return li;
  }

  // ---- opening one question
  async function openItem(i: Item) {
    if (i.state === "confirmed") return host.open(i.id);
    if (i.state === "reading") return;
    complain();
    try {
      i.picture ??= await crop(paper!.figures[i.figure]);
      if (i.draft) host.review(i.id, { ...i.picture, draft: structuredClone(i.draft), byAI: i.byAI, problem: i.problem, note: i.note });
      else host.start(i.picture, i.q.text, i.id);
    } catch (e) { complain((e as Error).message); }
  }
  async function openFigure(n: number) {
    const here = items.filter((i) => i.figure === n), first = here.find((i) => worst(i) && worst(i) !== "safe") ?? here[0];
    if (first) return openItem(first);
    complain();
    try { host.start(await crop(paper!.figures[n]), ""); } catch (e) { complain((e as Error).message); }
  }

  // ---- reading every figure
  readAll.onclick = async () => {
    if (stop) { stop.abort(); return; }
    if (!adult.checked) { complain("AI reading is only for people aged 18 or over. Tick the box, or open a question and mark its figure by hand."); adult.focus(); return; }
    complain();
    const mine = turn, control = stop = new AbortController();
    // Questions about one figure go one after another, so its second question needs no second picture.
    const groups = [...new Set(items.filter((i) => i.state === "waiting").map((i) => i.figure))].map((f) => items.filter((i) => i.figure === f && i.state === "waiting"));
    update();
    let failed = 0;
    const pause = (ms: number) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); control.signal.addEventListener("abort", () => { clearTimeout(t); ok(); }); });
    const next = async (): Promise<void> => {
      const group = groups.shift();
      if (!group) return;
      for (const i of group) {
        if (control.signal.aborted || mine !== turn) return;
        i.state = "reading"; update();
        try {
          i.picture ??= await crop(paper!.figures[i.figure]);
          const ask = () => readFigure(i.picture!, i.q.text, host.measures, control.signal);
          // The free service is often busy for a moment. One short wait usually gets through.
          const r = await ask().catch(async (e) => { if (control.signal.aborted || (e as { status?: number }).status !== 503) throw e; await pause(9000); return ask(); });
          failed = 0;
          Object.assign(i, { draft: r.draft, problem: r.problem, note: r.note, byAI: true });
          if (r.good) await judge(i, false);
          else { i.state = "cannot"; i.why = r.draft.ask.type ? "The AI’s marks can’t be measured. Open it to correct them." : "It doesn’t ask for something Same Paper can measure."; }
        } catch (e) {
          if (mine !== turn) return;
          i.state = "waiting";
          if (control.signal.aborted) return;
          complain(e instanceof TypeError ? "The connection was lost. Try again." : (e as Error).message);
          // One bad figure should not stop the rest. A service that is down should.
          if (++failed > 1 || (e as { status?: number }).status !== 503) control.abort();
        }
        if (mine === turn) update();
      }
      return next();
    };
    await Promise.all([next(), next(), next()]);
    if (stop === control) stop = undefined;
    if (mine === turn) { update(); heading.focus({ preventScroll: true }); }
  };

  // ---- the repaired paper
  saveButton.onclick = async () => {
    const mine = turn;
    saving = true; saved.textContent = ""; complain(); update();
    try {
      const failing = items.filter((i) => i.state === "confirmed" && worst(i) !== "safe"), done: number[] = [], not: string[] = [], stamps = new Map<Pdf, Stamp[]>();
      const repaired = await Promise.all([...new Set(failing.map((i) => i.figure))].map(async (n) => ({ n, repairs: await Promise.all(failing.filter((i) => i.figure === n).map((i) => host.mend(i.id))) })));
      if (mine !== turn) return;
      for (const { n, repairs } of repaired) {
        const f = paper!.figures[n];
        if (!repairs.every((r) => r.passed)) { not.push(title(f.name)); continue; }
        done.push(n);
        stamps.set(at(f).pdf, [...stamps.get(at(f).pdf) ?? [], { page: at(f).page, box: f.box, image: turned(canvasOf(repairs[0].papers.a), f.turn === 90 ? 270 : f.turn === 270 ? 90 : 0) }]);
      }
      let missing = 0;
      for (const [pdf, put] of stamps) {
        const bytes = await pdf.stamped(put), name = pdf.name.replace(/\.pdf$/i, "");
        // Open the finished file again, as a printer would, and look for every repair in it.
        const again = await openPdf(bytes, pdf.name);
        for (const s of put) if (await differs(again, s) > 6) missing++;
        again.close();
        if (mine !== turn) return;
        if (missing) continue;
        const a = make("a"), url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        a.href = url; a.download = `${name}-repaired.pdf`; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      const names = done.map((n) => title(paper!.figures[n].name));
      saved.textContent = [missing ? "The repairs did not show up in the finished file, so it was not saved. Open each question and save its figure instead." : names.length ? `Saved with ${count(names.length, "repaired figure")}: ${list(names)}. The finished file was opened again, and every repair was in place.` : "Nothing was saved, because no repair passed its retest.",
        not.length ? `${list(not)} ${not.length === 1 ? "needs" : "need"} redrawing by hand.` : ""].filter(Boolean).join(" ");
    } catch (e) { if (mine === turn) complain((e as Error).message || "The paper could not be saved."); } finally { saving = false; if (mine === turn) update(); }
  };
  async function differs(pdf: Pdf, s: Stamp) {
    const canvas = await pdf.draw(s.page, s.image.width / s.box[2], s.box), w = 200, h = Math.round(200 * canvas.height / canvas.width);
    const small = (from: HTMLCanvasElement) => { const c = make("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(from, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
    const a = small(canvas), b = small(s.image);
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / (w * h * 3);
  }

  // ---- choosing files
  const fromFiles = async (files: File[]) => {
    const good = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!good.length) return complain("That isn’t a PDF. For a single picture, use Check your own figure.");
    if (good.reduce((n, f) => n + f.size, 0) > MOST_BYTES) return complain("These files are too large. Use up to 80 MB at a time.");
    // The question paper comes first, so an insert's figures are found by name.
    good.sort((a, b) => +/insert|\bins\b|-ins-|resource/i.test(a.name) - +/insert|\bins\b|-ins-|resource/i.test(b.name));
    await take(await Promise.all(good.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
  };
  $<HTMLButtonElement>("#whole-choose").onclick = $<HTMLButtonElement>("#another").onclick = () => file.click();
  file.onchange = () => { const files = [...file.files ?? []]; file.value = ""; void fromFiles(files); };
  section.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  section.addEventListener("dragleave", (e) => { if (!section.contains(e.relatedTarget as Node)) drop.classList.remove("over"); });
  section.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); void fromFiles([...e.dataTransfer?.files ?? []]); });
  $<HTMLButtonElement>("#whole-sample").onclick = async () => {
    complain();
    try {
      const get = async (name: string) => { const r = await fetch(new URL(`./sample/${name}`, import.meta.url)); if (!r.ok) throw new Error(); return r; };
      const [data, readings] = await Promise.all([get("paper.pdf").then((r) => r.arrayBuffer()), get("readings.json").then((r) => r.json())]);
      await take([{ name: "sample-paper.pdf", data: new Uint8Array(data) }], readings);
    } catch { complain("The sample paper could not be loaded. Check the connection and try again."); }
  };
  function blankPage() {
    intake.hidden = false; result.hidden = true;
    heading.textContent = "Check a whole exam paper.";
    detail.textContent = "Every figure that uses colour is found, matched to its questions, checked, and repaired in the original file.";
  }

  return {
    open() { section.hidden = false; if (!paper) blankPage(); else update(); heading.focus({ preventScroll: true }); },
    close() { section.hidden = true; },
    take: fromFiles,
    /** A person has checked the marks. */
    async confirmed(id: string, f: Finished) {
      const i = items.find((i) => i.id === id);
      if (!i) return;
      Object.assign(i, { draft: f.draft, byAI: f.byAI });
      await judge(i, true);
      saved.textContent = "";
      if (!section.hidden) update();
    },
  };
}
