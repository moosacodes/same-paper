// Asks the AI where things are on a figure. The engine decides whether its reading is good enough to measure from.
import { fromReading, gaps, toSpec, type Draft } from "../engine/locate.ts";
import type { FigureSpec, Raster } from "../engine/types.ts";
import { figureId, Readings } from "./readings.ts";

export const readings = new Readings();
export type Measures = (im: Raster, spec: FigureSpec) => Promise<boolean>;
export interface Picture { im: Raster; png: string }
export interface Read { draft: Draft; problem?: string; note?: string; /** The question can be measured from this reading, in full colour. */ good: boolean }

export interface Service { ready: boolean; reason?: string }
export async function service(): Promise<Service> {
  try { const r = await fetch("/api/read", { cache: "no-store" }), reply = await r.json(); return { ready: r.ok && reply.ready === true, reason: reply.reason }; } catch { return { ready: false }; }
}
export const whyNot = (reason?: string) => (reason === "place" ? "Google’s free AI plan doesn’t cover your country" : reason === "spent" ? "Today’s free AI readings are used up until midnight Pacific time" : "AI reading is not switched on here");

const SENT_SIDE = 1024;
export const asText = (blob: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(",")[1]); r.readAsDataURL(blob); });
/** The copy that goes to the AI. The original stays here, and the engine measures that one. */
async function forSending({ im, png }: Picture): Promise<string> {
  const scale = SENT_SIDE / Math.max(im.width, im.height);
  if (scale >= 1) return png;
  const from = new OffscreenCanvas(im.width, im.height), to = new OffscreenCanvas(Math.round(im.width * scale), Math.round(im.height * scale));
  from.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), 0, 0);
  const c = to.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.drawImage(from, 0, 0, to.width, to.height);
  return asText(await to.convertToBlob({ type: "image/png" }));
}

export async function readFigure(picture: Picture, text: string, measures: Measures, signal: AbortSignal): Promise<Read> {
  const { im } = picture;
  const post = async (body: object) => {
    const response = await fetch("/api/read", { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, question: text, adult: true }) });
    const reply = await response.json().catch(() => undefined);
    if (!response.ok || !reply) throw Object.assign(new Error(reply?.error ?? (response.status === 429 ? "You have used AI reading a lot in the last few minutes. Wait ten minutes, or mark the figure by hand." : "The figure could not be read. Try again, or mark it by hand.")), { status: response.status });
    return reply;
  };
  const figure = await figureId(im);
  const usable = async (r: unknown) => { const { draft } = fromReading(r, im, text); try { return !gaps(draft).length && await measures(im, toSpec(im, draft)); } catch { return false; } };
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
    const sent = { image: await forSending(picture), width: im.width, height: im.height };
    reply = await post(sent);
    if (!(good = await usable(reply))) {
      // One more try, by a stronger model. If that is no better, the visitor starts from the first reading.
      const second = await post({ ...sent, again: true }).catch((e) => { if (signal.aborted) throw e; });
      if (second && await usable(second)) { reply = second; good = true; }
    }
  }
  if (good) await readings.keep(figure, text, reply!).catch(() => { /* only a convenience */ });
  return { ...fromReading(reply, im, text), note, good };
}
