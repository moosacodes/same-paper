// Readings this visitor has already had, so the same figure is never sent to the AI twice.
// Kept in memory until the page closes, and on this computer only if the visitor asks for that.
// The picture is never stored. It and the question are kept as SHA-256 fingerprints, and only an exact match counts.
import type { Raster } from "../engine/types.ts";

/** Change this whenever the prompt, the schema or the way pictures are prepared changes. Older readings are then ignored. */
export const VERSION = "2026-12-24.2";
const LIFE = 30 * 86_400_000, MOST = 60;

export interface Saved { id: string; figure: string; version: string; at: number; reading: any }
export interface Disk { all(): Promise<Saved[]>; put(s: Saved): Promise<void>; drop(ids: string[]): Promise<void>; clear(): Promise<void> }

const digest = async (parts: BlobPart[]) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const figureId = (im: Raster) => digest([`${im.width}x${im.height}:`, im.data as BlobPart]);
const questionId = (figure: string, question: string) => digest([`${VERSION}:${figure}:${question.trim().replace(/\s+/g, " ")}`]);

export class Readings {
  private kept = new Map<string, Saved>();
  private disk?: Disk;
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  /** Starts keeping readings on this computer, and brings in the ones already there. */
  async remember(disk: Disk): Promise<void> {
    const old: string[] = [];
    for (const s of await disk.all()) if (s.version !== VERSION || s.at < this.now() - LIFE) old.push(s.id); else if (!this.kept.has(s.id)) this.kept.set(s.id, s);
    await disk.drop(old);
    this.disk = disk;
    for (const s of this.kept.values()) await disk.put(s);
  }
  /** Deletes everything, here and on disk. */
  async forget(disk = this.disk): Promise<void> { this.kept.clear(); this.disk = undefined; await disk?.clear(); }
  get size() { return this.kept.size; }

  async find(figure: string, question: string): Promise<any | undefined> {
    const s = this.kept.get(await questionId(figure, question));
    return s && s.at >= this.now() - LIFE ? structuredClone(s.reading) : undefined;
  }
  /** The parts of a figure read for another question. Places on maps depend on the question, so those are read again. */
  parts(figure: string): any | undefined {
    const s = [...this.kept.values()].findLast((x) => x.figure === figure && ["line", "bar", "pie"].includes(x.reading.kind) && x.at >= this.now() - LIFE);
    return s && structuredClone(s.reading);
  }
  async keep(figure: string, question: string, reading: unknown): Promise<void> {
    const s: Saved = { id: await questionId(figure, question), figure, version: VERSION, at: this.now(), reading: structuredClone(reading) };
    this.kept.delete(s.id);
    this.kept.set(s.id, s);
    const extra = [...this.kept.keys()].slice(0, Math.max(0, this.kept.size - MOST));
    for (const id of extra) this.kept.delete(id);
    await this.disk?.put(s);
    if (extra.length) await this.disk?.drop(extra);
  }
}

/** This computer's own database. */
export function browserDisk(): Disk {
  const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const open = () => { const r = indexedDB.open("same-paper", 1); r.onupgradeneeded = () => r.result.createObjectStore("readings", { keyPath: "id" }); return wait(r); };
  const use = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => Promise<T>) => { const db = await open(); try { return await f(db.transaction("readings", mode).objectStore("readings")); } finally { db.close(); } };
  return {
    all: async () => (await use("readonly", (s) => wait(s.getAll() as IDBRequest<Saved[]>))).sort((a, b) => a.at - b.at),
    put: (x) => use("readwrite", async (s) => { await wait(s.put(x)); }),
    drop: (ids) => use("readwrite", async (s) => { await Promise.all(ids.map((id) => wait(s.delete(id)))); }),
    clear: () => use("readwrite", async (s) => { await wait(s.clear()); }),
  };
}
