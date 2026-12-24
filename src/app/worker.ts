import type { Condition } from "../engine/color.ts";
import type { FigureSpec, Raster } from "../engine/types.ts";
import { inspect, mend } from "./inspect.ts";

export type Job = { id: number; task: "inspect" | "mend"; im: Raster; spec: FigureSpec; condition: Condition; pair?: [string, string] };

self.onmessage = ({ data }: MessageEvent<Job>) => {
  try {
    const value = data.task === "mend" ? mend(data.im, data.spec, data.condition, data.pair!) : inspect(data.im, data.spec, data.condition);
    self.postMessage({ id: data.id, value });
  } catch (e) {
    self.postMessage({ id: data.id, error: (e as Error).message });
  }
};
