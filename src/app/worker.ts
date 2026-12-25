import type { Condition } from "../engine/color.ts";
import { look, type Words } from "../engine/paper.ts";
import type { FigureSpec, Raster } from "../engine/types.ts";
import { inspect, mend } from "./inspect.ts";

export type Job = { id: number; im: Raster } & (
  { task: "inspect" | "mend"; spec: FigureSpec; condition: Condition; pair?: [string, string] }
  | { task: "look"; page: { width: number; height: number; words: Words[] }; index: number });

self.onmessage = ({ data }: MessageEvent<Job>) => {
  try {
    const value = data.task === "look" ? look({ ...data.page, image: data.im }, data.index) : data.task === "mend" ? mend(data.im, data.spec, data.condition, data.pair!) : inspect(data.im, data.spec, data.condition);
    self.postMessage({ id: data.id, value });
  } catch (e) {
    self.postMessage({ id: data.id, error: (e as Error).message });
  }
};
