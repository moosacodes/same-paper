"""Draws exam-style figures and records the exact geometry of what was drawn.

The geometry stands in for what a vision model would report. Colours are never
written to the spec: the engine has to read those from the pixels itself.
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SS = 4  # supersampling, gives real anti-aliased edges
INK = (38, 38, 38)
GRID = (222, 222, 222)
FONT = "C:/Windows/Fonts/arial.ttf"


def box(b):
    return [round(v, 1) for v in b]


class Fig:
    def __init__(self, w=720, h=460, bg=(255, 255, 255)):
        self.w, self.h = w, h
        self.im = Image.new("RGB", (w * SS, h * SS), bg)
        self.d = ImageDraw.Draw(self.im)

    def rect(self, x, y, w, h, fill):
        self.d.rectangle([x * SS, y * SS, (x + w) * SS - 1, (y + h) * SS - 1], fill=fill)

    def line(self, pts, fill, width=3, dash=None):
        if dash:
            self._dashed(pts, fill, width, dash)
            return
        p = [(x * SS, y * SS) for x, y in pts]
        self.d.line(p, fill=fill, width=int(width * SS), joint="curve")

    def _dashed(self, pts, fill, width, dash):
        on, off = dash
        travelled = 0.0
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            length = math.hypot(x1 - x0, y1 - y0)
            t = 0.0
            while t < length:
                phase = travelled % (on + off)
                step = min((on if phase < on else on + off) - phase, length - t)
                if phase < on:
                    a, b = t / length, (t + step) / length
                    seg = [(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k) for k in (a, b)]
                    self.line(seg, fill, width)
                t += step + 1e-6
                travelled += step + 1e-6

    def marker(self, x, y, shape, r, fill):
        x, y, r = x * SS, y * SS, r * SS
        if shape == "circle":
            self.d.ellipse([x - r, y - r, x + r, y + r], fill=fill)
        elif shape == "square":
            self.d.rectangle([x - r, y - r, x + r, y + r], fill=fill)
        elif shape == "triangle":
            self.d.polygon([(x, y - r), (x + r, y + r), (x - r, y + r)], fill=fill)

    def text(self, x, y, s, size=14, anchor="la", fill=INK):
        self.d.text((x * SS, y * SS), s, font=ImageFont.truetype(FONT, size * SS), fill=fill, anchor=anchor)

    def save(self, path, quality=None):
        out = self.im.resize((self.w, self.h), Image.LANCZOS)
        if quality:  # JPEG artefacts, stored losslessly afterwards so the test reader stays simple
            tmp = Path(path).with_suffix(".jpg")
            out.save(tmp, quality=quality)
            out = Image.open(tmp).convert("RGB")
            out.load()
            tmp.unlink()
        out.save(path)


PLOT = (70, 50, 440, 340)
LEGEND_X = 545


def _axes(f, cats, vmax, step, title, centres):
    x, y, w, h = PLOT
    for v in range(0, vmax + 1, step):
        yy = y + h - h * v / vmax
        f.line([(x, yy), (x + w, yy)], GRID, 1)
        f.text(x - 10, yy, str(v), 13, "rm")
    f.line([(x, y), (x, y + h)], INK, 1.5)
    f.line([(x, y + h), (x + w, y + h)], INK, 1.5)
    for c, cx in zip(cats, centres):
        f.text(cx, y + h + 10, c, 13, "ma")
    f.text(x + w / 2, 16, title, 16, "ma")


def _spec(kind, series, question, **extra):
    return {"kind": kind, "plot": box(PLOT), "series": series, "question": question, **extra}


def line_chart(title, cats, series, vmax, question, step=10, width=3, legend_order=None, quality=None):
    """series: list of (label, colour, values, style) where style may hold dash and marker."""
    f = Fig()
    x, y, w, h = PLOT
    xs = [x + w * (i + 0.5) / len(cats) for i in range(len(cats))]
    _axes(f, cats, vmax, step, title, xs)
    for _, colour, values, style in series:
        pts = [(cx, y + h - h * v / vmax) for cx, v in zip(xs, values)]
        f.line(pts, colour, width, style.get("dash"))
        if style.get("marker"):
            for p in pts:
                f.marker(*p, style["marker"], 5.5, colour)
    order = legend_order or list(range(len(series)))
    out = [None] * len(series)
    for row, i in enumerate(order):
        label, colour, _, style = series[i]
        ly = 90 + row * 30
        f.line([(LEGEND_X, ly), (LEGEND_X + 38, ly)], colour, width, style.get("dash"))
        if style.get("marker"):
            f.marker(LEGEND_X + 19, ly, style["marker"], 5.5, colour)
        f.text(LEGEND_X + 48, ly, label, 14, "lm")
        out[i] = {"label": label, "swatch": box((LEGEND_X - 2, ly - 9, 42, 18))}
    spec = _spec("line", out, question,
                 categories=[{"label": c, "x": round(cx, 1)} for c, cx in zip(cats, xs)],
                 axis={"v0": 0, "y0": y + h, "v1": vmax, "y1": y})
    return f, spec, quality


def bar_chart(title, cats, series, vmax, question, step=10, legend_order=None, quality=None):
    f = Fig()
    x, y, w, h = PLOT
    slot = w / len(cats)
    xs = [x + slot * (i + 0.5) for i in range(len(cats))]
    _axes(f, cats, vmax, step, title, xs)
    bw = slot * 0.74 / len(series)
    for k, (_, colour, values) in enumerate(series):
        for cx, v in zip(xs, values):
            bh = h * v / vmax
            f.rect(cx - slot * 0.37 + k * bw, y + h - bh, bw, bh, colour)
    f.line([(x, y + h), (x + w, y + h)], INK, 1.5)
    out = _box_legend(f, [(s[0], s[1]) for s in series], legend_order)
    spec = _spec("bar", out, question,
                 categories=[{"label": c, "x": round(cx, 1), "w": round(slot * 0.8, 1)} for c, cx in zip(cats, xs)],
                 axis={"v0": 0, "y0": y + h, "v1": vmax, "y1": y})
    return f, spec, quality


def _box_legend(f, items, order=None):
    out = [None] * len(items)
    for row, i in enumerate(order or range(len(items))):
        label, colour = items[i]
        ly = 90 + row * 30
        f.rect(LEGEND_X, ly - 8, 24, 16, colour)
        f.text(LEGEND_X + 34, ly, label, 14, "lm")
        out[i] = {"label": label, "swatch": box((LEGEND_X - 3, ly - 11, 30, 22))}
    return out


def pie_chart(title, slices, question, legend_order=None, start=-90, quality=None):
    f = Fig()
    x, y, w, h = PLOT
    cx, cy, r = x + w / 2, y + h / 2 + 5, 155
    total = sum(v for _, _, v in slices)
    a = start
    for _, colour, v in slices:
        sweep = 360 * v / total
        f.d.pieslice([(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS], a, a + sweep, fill=colour)
        a += sweep
    f.text(cx, 16, title, 16, "ma")
    out = _box_legend(f, [(s[0], s[1]) for s in slices], legend_order)
    return f, _spec("pie", out, question), quality


def region_map(title, items, regions, question, legend_order=None, quality=None):
    """regions: list of (series index, polygon, name, label point)."""
    f = Fig()
    f.text(PLOT[0] + PLOT[2] / 2, 16, title, 16, "ma")
    for i, poly, _, _ in regions:
        f.d.polygon([(px * SS, py * SS) for px, py in poly], fill=items[i][1])
    for _, poly, name, (tx, ty) in regions:
        f.line(poly + [poly[0]], (255, 255, 255), 2)
        f.text(tx, ty, name, 15, "mm")
    out = _box_legend(f, items, legend_order)
    points = [{"label": n, "x": tx + 26, "y": ty} for _, _, n, (tx, ty) in regions]
    return f, _spec("map", out, question, points=points), quality


def write(folder, name, made, expect, note=""):
    folder = Path(folder)
    if not folder.exists():
        folder.mkdir(parents=True, exist_ok=True)
    f, spec, quality = made
    f.save(folder / f"{name}.png", quality)
    spec = {"name": name, "note": note, "expect": expect, **spec}
    (folder / f"{name}.json").write_text(json.dumps(spec, indent=1), encoding="utf-8")
