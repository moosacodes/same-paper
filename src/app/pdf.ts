// Opens an exam PDF in the browser, draws parts of it, and puts repaired figures back into the original file.
// The library is only loaded when somebody opens a PDF.
import type { Words } from "../engine/paper.ts";
import type { Box, Raster } from "../engine/types.ts";

const at = (path: string) => new URL(`../pdf/${path}`, import.meta.url).href;
let library: Promise<any> | undefined;
const load = () => library ??= import(at("pdf.min.mjs")).then((l) => { l.GlobalWorkerOptions.workerSrc = at("pdf.worker.min.mjs"); return l; }, (e) => { library = undefined; throw e; });

export type Turn = 0 | 90 | 270;
/** Turns a picture clockwise. */
export function turned(from: HTMLCanvasElement, by: Turn): HTMLCanvasElement {
  if (!by) return from;
  const to = document.createElement("canvas"), c = (to.width = from.height, to.height = from.width, to.getContext("2d", { willReadFrequently: true })!);
  c.translate(by === 90 ? to.width : 0, by === 90 ? 0 : to.height);
  c.rotate(by * Math.PI / 180);
  c.drawImage(from, 0, 0);
  return to;
}
export const canvasOf = (im: Raster) => { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; c.getContext("2d")!.putImageData(new ImageData(im.data as never, im.width, im.height), 0, 0); return c; };

export interface Stamp { page: number; box: Box; image: HTMLCanvasElement }
export interface Pdf {
  name: string;
  count: number;
  size(page: number): Promise<{ width: number; height: number }>;
  words(page: number): Promise<Words[]>;
  /** Draws a page, or one box on it. Sizes are in points from the top left. */
  draw(page: number, scale: number, box?: Box): Promise<HTMLCanvasElement>;
  /** The original file with pictures laid over it. Its text stays text. */
  stamped(stamps: Stamp[]): Promise<Uint8Array<ArrayBuffer>>;
  close(): void;
}

export async function openPdf(data: Uint8Array, name: string): Promise<Pdf> {
  let l: any, doc: any;
  try { l = await load(); } catch { throw new Error("The PDF reader did not load. Check the connection and try again."); }
  try {
    doc = await l.getDocument({ data: data.slice(), verbosity: 0, useWasm: false, wasmUrl: at("wasm/"), cMapUrl: at("cmaps/"), cMapPacked: true, standardFontDataUrl: at("standard_fonts/") }).promise;
  } catch (e) {
    throw new Error((e as Error).name === "PasswordException" ? `${name} is locked with a password. Save an unlocked copy and use that.` : `${name} could not be opened. It may be damaged, or not a PDF.`);
  }
  const page = (i: number) => doc.getPage(i + 1);
  return {
    name, count: doc.numPages,
    async size(i) { const { width, height } = (await page(i)).getViewport({ scale: 1 }); return { width, height }; },
    async words(i) {
      const p = await page(i), view = p.getViewport({ scale: 1 }), { items } = await p.getTextContent();
      return items.filter((t: any) => t.str).map((t: any): Words => {
        const m = l.Util.transform(view.transform, t.transform);
        return { text: t.str, x: m[4], y: m[5], w: t.width, h: t.height, turned: (Math.round(Math.atan2(m[1], m[0]) / Math.PI * 2) * 90 + 360) % 360 };
      });
    },
    async draw(i, scale, box) {
      const p = await page(i), all = p.getViewport({ scale: 1 }), [x, y, w, h] = box ?? [0, 0, all.width, all.height], canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      const canvasContext = canvas.getContext("2d", { willReadFrequently: true })!;
      await p.render({ canvas, canvasContext, viewport: p.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale }) }).promise;
      return canvas;
    },
    async stamped(stamps) {
      doc.annotationStorage.resetModified?.();
      for (const [n, { page: i, box: [x, y, w, h], image }] of stamps.entries()) {
        const p = await page(i), view = p.getViewport({ scale: 1 }), [ax, ay] = view.convertToPdfPoint(x, y), [bx, by] = view.convertToPdfPoint(x + w, y + h);
        doc.annotationStorage.setValue(`${l.AnnotationEditorPrefix ?? "pdfjs_internal_editor_"}${n}`, {
          annotationType: l.AnnotationEditorType.STAMP, bitmapId: `repair ${n}`, bitmap: await createImageBitmap(image), isSvg: false,
          pageIndex: i, rect: [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)], rotation: view.rotation, structTreeParentId: null,
        });
      }
      return new Uint8Array(await doc.saveDocument());
    },
    close() { void doc.destroy?.(); },
  };
}
