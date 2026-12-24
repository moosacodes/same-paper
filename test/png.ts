// Minimal PNG reader and writer for tests: 8-bit RGB or RGBA, not interlaced.
import { readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Raster } from "../src/engine/types.ts";

export function readPng(path: string): Raster {
  const file = readFileSync(path);
  let width = 0, height = 0, channels = 0;
  const parts: Buffer[] = [];
  for (let p = 8; p < file.length;) {
    const size = file.readUInt32BE(p), type = file.toString("latin1", p + 4, p + 8), body = file.subarray(p + 8, p + 8 + size);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      channels = ({ 2: 3, 6: 4 } as Record<number, number>)[body[9]] ?? 0;
      if (body[8] !== 8 || !channels || body[12]) throw new Error(`Unsupported PNG: ${path}`);
    } else if (type === "IDAT") parts.push(body);
    p += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), stride = width * channels;
  const rows = new Uint8Array(stride * height), data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? rows[y * stride + i - channels] : 0;
      const b = y ? rows[(y - 1) * stride + i] : 0;
      const c = y && i >= channels ? rows[(y - 1) * stride + i - channels] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      rows[y * stride + i] = raw[y * (stride + 1) + 1 + i] + guess;
    }
    for (let x = 0; x < width; x++) {
      const s = y * stride + x * channels, d = (y * width + x) * 4;
      data[d] = rows[s]; data[d + 1] = rows[s + 1]; data[d + 2] = rows[s + 2]; data[d + 3] = channels === 4 ? rows[s + 3] : 255;
    }
  }
  return { width, height, data };
}

export const writePng = (path: string, im: Raster) => writeFileSync(path, encodePng(im));
export function encodePng(im: Raster): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0); out.write(type, 4, "latin1"); body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(im.width, 0); head.writeUInt32BE(im.height, 4); head.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((im.width * 4 + 1) * im.height);
  for (let y = 0; y < im.height; y++) raw.set(im.data.subarray(y * im.width * 4, (y + 1) * im.width * 4), y * (im.width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Places images side by side with a gap, for looking at results. */
export function strip(images: Raster[], gap = 12): Raster {
  const width = images.reduce((n, i) => n + i.width + gap, -gap), height = Math.max(...images.map((i) => i.height));
  const data = new Uint8ClampedArray(width * height * 4).fill(120);
  let x = 0;
  for (const im of images) {
    for (let y = 0; y < im.height; y++) data.set(im.data.subarray(y * im.width * 4, (y + 1) * im.width * 4), (y * width + x) * 4);
    x += im.width + gap;
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
}
