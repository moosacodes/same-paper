export type RGB = [number, number, number];
export type Lab = [number, number, number];

const LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const encode = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};

export type Transform = (r: number, g: number, b: number) => RGB;

/** Machado, Oliveira & Fernandes (2009), severity 1.0, applied in linear RGB. */
const matrix = (m: number[]): Transform => (r, g, b) => {
  const R = LINEAR[r], G = LINEAR[g], B = LINEAR[b];
  return [
    encode(m[0] * R + m[1] * G + m[2] * B),
    encode(m[3] * R + m[4] * G + m[5] * B),
    encode(m[6] * R + m[7] * G + m[8] * B),
  ];
};

const luminance: Transform = (r, g, b) => {
  const v = encode(0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b]);
  return [v, v, v];
};
const luma: Transform = (r, g, b) => {
  const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  return [v, v, v];
};

export type Condition = "color" | "gray" | "protan" | "deutan" | "tritan";

/**
 * Printers and software do not agree on one grayscale formula, so gray is tested
 * with both common ones. A verdict only counts when they agree.
 */
export const CONDITIONS: Record<Condition, Transform[]> = {
  color: [(r, g, b) => [r, g, b]],
  gray: [luminance, luma],
  protan: [matrix([0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998])],
  deutan: [matrix([0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881])],
  tritan: [matrix([1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039])],
};

const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);

export function toLab(r: number, g: number, b: number): Lab {
  const R = LINEAR[r], G = LINEAR[g], B = LINEAR[b];
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047);
  const y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B);
  const z = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const chroma = (c: Lab) => Math.hypot(c[1], c[2]);

/** Plain Lab distance. Used only to decide which pixels belong to which colour. */
export const deltaE76 = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** CIEDE2000. Used to decide whether a person could tell two colours apart. */
export function deltaE00(p: Lab, q: Lab): number {
  const rad = Math.PI / 180;
  const cBar7 = ((chroma(p) + chroma(q)) / 2) ** 7;
  const g = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)));
  const a1 = p[1] * (1 + g), a2 = q[1] * (1 + g);
  const c1 = Math.hypot(a1, p[2]), c2 = Math.hypot(a2, q[2]);
  const hue = (b: number, a: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const h1 = hue(p[2], a1), h2 = hue(q[2], a2);
  const dL = q[0] - p[0], dC = c2 - c1;
  let dh = c1 * c2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * rad);
  const L = (p[0] + q[0]) / 2, C = (c1 + c2) / 2;
  let H = h1 + h2;
  if (c1 * c2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) H /= 2;
    else H = H < 360 ? (H + 360) / 2 : (H - 360) / 2;
  }
  const T = 1 - 0.17 * Math.cos((H - 30) * rad) + 0.24 * Math.cos(2 * H * rad)
    + 0.32 * Math.cos((3 * H + 6) * rad) - 0.2 * Math.cos((4 * H - 63) * rad);
  const sL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2);
  const sC = 1 + 0.045 * C, sH = 1 + 0.015 * C * T;
  const rT = -Math.sin(60 * Math.exp(-(((H - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7));
  return Math.sqrt((dL / sL) ** 2 + (dC / sC) ** 2 + (dH / sH) ** 2 + rT * (dC / sC) * (dH / sH));
}
