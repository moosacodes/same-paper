import type { Condition } from "./color.ts";

export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

export type Box = [x: number, y: number, w: number, h: number];

/** What the answer depends on. Values are never stated here: the engine measures them. */
export type Op =
  | { type: "argmax" | "argmin"; at?: string } // which series is highest or lowest
  | { type: "max" | "min"; at?: string } // the value itself, whichever series it belongs to
  | { type: "value"; series: string; at: string }
  | { type: "compare"; a: string; b: string; at?: string } // which of two is larger
  | { type: "gap"; a: string; b: string; at: string } // size of the difference
  | { type: "peak" | "trough"; series: string } // when a series is highest or lowest
  | { type: "change"; series: string; from: string; to: string }
  | { type: "mostChange"; from: string; to: string } // which series rose the most
  | { type: "seriesAt"; point: string } // what does this place on the map show
  | { type: "mostOf"; series: string } // which region has the largest area of this
  | { type: "present"; series: string; region: string }; // does this region contain any of this

export interface FigureSpec {
  /** "area" is a stacked area chart. Like a map, it is read by place, not by height. */
  kind: "line" | "bar" | "pie" | "map" | "area";
  plot: Box;
  series: { label: string; swatch: Box; directLabel?: boolean }[];
  categories?: { label: string; x: number; w?: number }[];
  axis?: { v0: number; y0: number; v1: number; y1: number };
  points?: { label: string; x: number; y: number }[];
  /** Named parts of a map, such as continents. Rough boxes are enough. */
  regions?: { label: string; boxes: Box[] }[];
  question: { text: string; op: Op };
}

export type Verdict = "broken" | "uncertain" | "safe";

export type Reason =
  | "indistinguishable" // the twins look the same
  | "close" // different, but not reliably
  | "order-clue" // layout order hints at the identity
  | "legend-not-needed" // no swap changes the answer
  | "still-distinct" // swaps matter, but remain visible
  | "labelled-directly"
  | "no-colour-used" // the key relies on line style or shade
  | "twin-unclear" // the exchanged paper has no clear answer
  | "series-not-found"
  | "unreadable"
  | "too-close-to-call";

export type Answer = { kind: "series" | "category"; text: string } | { kind: "number"; value: number };

export interface Twin {
  pair: [number, number];
  image: Raster;
  answer: Answer;
  /** Share of the key that still looks different, 0 to 1, at the strict threshold. */
  visible: number;
  deltaE: number;
}

export interface Result {
  condition: Condition;
  verdict: Verdict;
  reason: Reason;
  detail: string;
  answer?: Answer;
  twin?: Twin;
}
