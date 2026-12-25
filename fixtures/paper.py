"""Draws the sample exam paper shown in the app. All artwork is ours and all data is invented.
Output: src/app/figures/NAME.png and src/app/figures/paper.json"""
import json, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, zoom

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "app", "figures")
OUT, LARGER = os.environ.get("OUT", OUT), int(os.environ.get("LARGER", 1)); os.makedirs(OUT, exist_ok=True)
S, INK = 4, "#1c1c1c"
font = lambda size, bold=False: ImageFont.truetype("arialbd.ttf" if bold else "arial.ttf", size * S)

class Page:
    """Drawn at four times the size, then reduced, for smooth edges."""
    def __init__(s, w, h):
        s.size = (w, h); s.im = Image.new("RGB", (w * S, h * S), "white"); s.d = ImageDraw.Draw(s.im)
    def text(s, x, y, t, size=16, bold=False, anchor="lm", fill=INK): s.d.text((x * S, y * S), t, font=font(size, bold), fill=fill, anchor=anchor)
    def line(s, pts, c=INK, w=1.2): s.d.line([(x * S, y * S) for x, y in pts], fill=c, width=round(w * S), joint="curve")
    def box(s, x, y, w, h, c=None, o=INK, lw=1.2): s.d.rectangle((x * S, y * S, (x + w) * S, (y + h) * S), fill=c, outline=o, width=round(lw * S))
    def dot(s, x, y, c, r=6.5): s.d.ellipse(((x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S), fill=c, outline=INK, width=round(1.2 * S))
    def poly(s, pts, c): s.d.polygon([(x * S, y * S) for x, y in pts], fill=c)
    def dashed(s, pts, c, w, on, off):
        t, total = 0.0, 0.0
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = math.hypot(x1 - x0, y1 - y0); steps = max(1, int(n * 2))
            for i in range(steps):
                if (total + n * i / steps) % (on + off) < on:
                    a, b = i / steps, (i + 1) / steps
                    s.line([(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a), (x0 + (x1 - x0) * b, y0 + (y1 - y0) * b)], c, w)
            total += n
    def save(s, name): s.im.resize((s.size[0] * LARGER, s.size[1] * LARGER), Image.LANCZOS).save(f"{OUT}/{name}.png", optimize=True)

def smooth(xs, ys, n=160):
    """A curve through every point that never overshoots (monotone cubic)."""
    from scipy.interpolate import PchipInterpolator
    x = np.linspace(xs[0], xs[-1], n); return list(zip(x, PchipInterpolator(xs, ys)(x)))

FIG, PAPER = {}, []
def figure(name, title, **spec): FIG[name] = dict(title=title, **spec)
def ask(number, short, name, text, unit="", marks=1, **op): PAPER.append(dict(number=number, short=short, figure=name, unit=unit, marks=marks, text=text, op=op))

# ---- 1: ecosystems of three invented islands
W, H = 760, 560
p = Page(W, H); p.box(1, 1, W - 2, H - 2); p.line([(1, 424), (W - 1, 424)])
KEY = [("Tundra", (92, 100, 172)), ("Temperate forest", (32, 128, 82)), ("Grassland", (201, 96, 82)),
       ("Desert", (252, 228, 60)), ("Savanna", (226, 160, 110)), ("Tropical forest", (134, 200, 136))]
rng = np.random.default_rng(11)
yy, xx = np.mgrid[0:424 * S, 0:W * S] / S
def noise(cell, seed):
    r = np.random.default_rng(seed); g = r.standard_normal((424 // cell + 4, W // cell + 4))
    f = zoom(g, cell * S, order=3)[:424 * S, :W * S]; return f / f.std()
wobble = noise(46, 3) * 0.6 + noise(20, 4) * 0.12
canvas = np.asarray(p.im).copy()
islands = [("Ostra", 142, 214, 104, 150, 5, [.14, .30, .40, .50, .86]), ("Velland", 384, 208, 112, 158, 9, [.12, .26, .36, .46, .60]), ("Mirren", 624, 214, 100, 146, 14, [.12, .24, .36, .72, .86])]
regions = []
for name, cx, cy, rx, ry, seed, bands in islands:
    t = np.arctan2((yy - cy) / ry, (xx - cx) / rx); r = np.hypot((xx - cx) / rx, (yy - cy) / ry)
    q = np.random.default_rng(seed); edge = 1.0
    for k in range(2, 13): edge = edge + q.normal(0, .17 / k ** .85) * np.cos(k * t + q.uniform(0, 6.28))
    land = r < edge
    v = (yy - (cy - ry)) / (2 * ry) + wobble * .055 + (xx - cx) / rx * .05
    kind = np.digitize(v, bands)
    for k, (_, c) in enumerate(KEY): canvas[:424 * S][land & (kind == k)] = c
    rim = gaussian_filter(land.astype(np.float32), 2.0); canvas[:424 * S][(rim > .14) & (rim < .86)] = (28, 28, 28)
    regions.append(dict(label=name, boxes=[[cx - 122, 34, 244, 376]]))
p.im = Image.fromarray(canvas); p.d = ImageDraw.Draw(p.im)
p.dashed([(8, 300), (W - 8, 300)], "#444444", 1, 7, 5)
for name, cx, *_ in islands: p.text(cx, 24, name, 18, True, "mm")
p.text(W - 10, 314, "Equator", 13, anchor="rm")
series = []
for i, (n, c) in enumerate(KEY):
    x, y = 24 + 250 * (i % 3), 466 + 44 * (i // 3); p.box(x, y, 40, 26, c); p.text(x + 52, y + 13, n, 17); series.append(dict(label=n, swatch=[x - 5, y - 5, 50, 36]))
p.text(24, 444, "Key", 17, True); p.save("islands")
figure("islands", "Ecosystems of three islands", kind="map", plot=[2, 34, 756, 388], series=series, regions=regions)
ask("01.1", "Islands", "islands", "Name the island with the largest area of savanna.", type="mostOf", series="Savanna")

# ---- shared axes
def axes(p, x0, x1, y0, y1, xt, yt, xlabel, ylabel, grid=True):
    for v, y in yt:
        if grid: p.line([(x0, y), (x1, y)], "#c9c9c9", 1)
        p.line([(x0 - 6, y), (x0, y)]); p.text(x0 - 11, y, str(v), 16, anchor="rm")
    for v, x in xt: p.line([(x, y0), (x, y0 + 6)]); p.text(x, y0 + 19, str(v), 16, anchor="mm")
    p.line([(x0, y1), (x0, y0), (x1, y0)], INK, 1.8); p.text((x0 + x1) / 2, y0 + 46, xlabel, 16, anchor="mm")
    for i, t in enumerate(ylabel): p.text(18, (y0 + y1) / 2 - 10 * len(ylabel) + 20 * i + 10, t, 16)

# ---- 2: two enzymes
p = Page(W, H); X = lambda v: 160 + (v - 2) * 70; Y = lambda v: 420 - v * 7.6
axes(p, 160, 720, 420, 40, [(v, X(v)) for v in range(2, 11)], [(v, Y(v)) for v in range(0, 51, 10)], "pH", ["Rate of", "reaction", "(units per", "minute)"])
GREEN, CRIMSON = (46, 139, 87), (205, 60, 90); ph = list(range(2, 11))
A, B = [30, 41, 46, 40, 27, 16, 9, 5, 3], [4, 6, 10, 17, 27, 36, 41, 33, 18]
A[4], B[4] = 25, 28
for ys, c in ((A, GREEN), (B, CRIMSON)): p.line(smooth([X(v) for v in ph], [Y(v) for v in ys]), c, 3)
p.text(160, 500, "Key", 17, True)
series = []
for i, (n, c) in enumerate((("Enzyme P", GREEN), ("Enzyme Q", CRIMSON))):
    x = 160 + 230 * i; p.line([(x, 530), (x + 54, 530)], c, 3); p.text(x + 66, 530, n, 17); series.append(dict(label=n, swatch=[x - 5, 519, 64, 22]))
p.save("enzymes")
figure("enzymes", "Rate of reaction of two enzymes", kind="line", plot=[162, 38, 560, 380], series=series, categories=[dict(label=str(v), x=X(v)) for v in ph], axis=dict(v0=0, y0=420, v1=50, y1=40))
ask("02.1", "Enzymes", "enzymes", "Which enzyme works faster at pH 8?", type="argmax", at="8")
ask("02.2", "Enzymes, same graph", "enzymes", "What is the highest rate of reaction shown on the graph?", unit=" units per minute", type="max")

# ---- 3: pie
p = Page(W, H); parts = [("Heating", 38, (246, 214, 120)), ("Appliances", 27, (190, 92, 88)), ("Lighting", 16, (62, 62, 78)), ("Hot water", 19, (70, 130, 200))]
a = -90; cx, cy, r = 270, 280, 220
for n, v, c in parts: p.d.pieslice(((cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S), a, a + v * 3.6, fill=c); a += v * 3.6
a = -90
for n, v, c in parts: p.line([(cx, cy), (cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a)))], "white", 2.5); a += v * 3.6
p.text(560, 186, "Key", 17, True); series = []
for i, n in enumerate(["Hot water", "Heating", "Lighting", "Appliances"]):
    c = next(q[2] for q in parts if q[0] == n); y = 206 + 42 * i; p.box(560, y, 32, 26, c, None); p.text(604, y + 13, n, 17); series.append(dict(label=n, swatch=[555, y - 5, 42, 36]))
p.save("energy")
figure("energy", "How one home uses electricity", kind="pie", plot=[40, 50, 470, 460], series=series)
ask("03.1", "Electricity", "energy", "Which uses more electricity, hot water or appliances?", type="compare", a="Hot water", b="Appliances")

# ---- 4: dots on a county map
p = Page(W, H); p.box(1, 1, W - 2, H - 2)
q = np.random.default_rng(23); th = np.linspace(0, 2 * np.pi, 400, endpoint=False); e = 1 + sum(q.normal(0, .15 / k ** .9) * np.cos(k * th + q.uniform(0, 6.28)) for k in range(2, 16))
coast = [(300 + 262 * k * math.cos(t), 280 + 240 * k * math.sin(t)) for k, t in zip(e, th)]
p.poly(coast, (232, 236, 224)); p.line(coast + coast[:2], "#6b6b6b", 1.4)
UP, DOWN = (46, 106, 189), (222, 62, 98)
towns = [("Harrow Bay", 170, 170, UP), ("Penmoor", 330, 118, DOWN), ("Stanwick", 250, 236, DOWN), ("Lydcote", 420, 210, UP), ("Marsh End", 150, 300, DOWN), ("Tarrow", 330, 318, UP), ("Eastlow", 452, 322, DOWN), ("Quill", 230, 400, UP), ("Dunmere", 370, 430, DOWN)]
for n, x, y, c in towns: p.dot(x, y, c); p.text(x + 13, y, n, 15)
p.box(560, 22, 178, 120, "white"); p.text(574, 44, "Population", 17, True); series = []
for i, (n, c) in enumerate((("Growing", UP), ("Shrinking", DOWN))): y = 78 + 34 * i; p.dot(586, y, c); p.text(606, y, n, 17); series.append(dict(label=n, swatch=[575, y - 11, 22, 22]))
p.save("towns")
figure("towns", "Population change in nine towns", kind="map", plot=[4, 4, 550, 552], series=series, points=[dict(label=n, x=x, y=y) for n, x, y, _ in towns])
ask("04.1", "Towns", "towns", "Is the population of Stanwick growing or shrinking?", type="seriesAt", point="Stanwick")

# ---- 5: well made: colour and dashes
p = Page(W, H); X = lambda v: 160 + v * 56; Y = lambda v: 420 - v * 15.2
axes(p, 160, 720, 420, 40, [(v, X(v)) for v in range(0, 11, 2)], [(v, Y(v)) for v in range(0, 26, 5)], "Time (s)", ["Speed", "(m/s)"])
BLUE, ORANGE = (28, 96, 168), (226, 120, 30); ts = [0, 2, 4, 6, 8, 10]; R, C = [3, 11, 17, 20, 21, 21], [0, 4, 9, 14, 18.5, 23.5]
p.line(smooth([X(v) for v in ts], [Y(v) for v in R]), BLUE, 3); p.dashed(smooth([X(v) for v in ts], [Y(v) for v in C]), ORANGE, 3, 13, 8)
p.text(160, 500, "Key", 17, True); series = []
for i, (n, c) in enumerate((("Runner", BLUE), ("Cyclist", ORANGE))):
    x = 160 + 230 * i; (p.line([(x, 530), (x + 54, 530)], c, 3) if i == 0 else p.dashed([(x, 530), (x + 55, 530)], c, 3, 13, 8)); p.text(x + 66, 530, n, 17); series.append(dict(label=n, swatch=[x - 5, 519, 66, 22]))
p.save("motion")
figure("motion", "Speed of a runner and a cyclist", kind="line", plot=[162, 38, 560, 380], series=series, categories=[dict(label=str(v), x=X(v)) for v in ts], axis=dict(v0=0, y0=420, v1=25, y1=40))
ask("05.1", "Motion", "motion", "Who is moving faster after 4 seconds?", type="argmax", at="4")

# ---- 6: a stacked chart with a band too thin to mark
p = Page(W, H); xs = [160 + 70 * i for i in range(9)]; Y = lambda v: 420 - v * 3.8
hydro, wind, gas, other = [30, 36, 33, 41, 28, 38, 42, 35, 40], [22, 18, 26, 20, 25, 21, 24, 27, 23], [0.8] * 9, [14, 12, 15, 11, 16, 13, 12, 14, 13]
layers = [("Hydro", hydro, (60, 150, 205)), ("Wind", wind, (120, 168, 84)), ("Gas", gas, (186, 116, 60)), ("Other", other, (158, 160, 162))]
low = [0] * 9
for n, v, c in layers: high = [a + b for a, b in zip(low, v)]; p.poly([(x, Y(b)) for x, b in zip(xs, high)] + [(x, Y(b)) for x, b in reversed(list(zip(xs, low)))], c); low = high
axes(p, 160, 720, 420, 40, [(2016 + i, x) for i, x in enumerate(xs)], [(v, Y(v)) for v in range(0, 101, 20)], "Year", ["Electricity", "(units)"], grid=False)
p.text(160, 500, "Key", 17, True); series = []
for i, n in enumerate(["Other", "Gas", "Wind", "Hydro"]): c = next(l[2] for l in layers if l[0] == n); x = 160 + 140 * i; p.box(x, 517, 32, 26, c, None); p.text(x + 42, 530, n, 17); series.append(dict(label=n, swatch=[x - 5, 512, 42, 36]))
p.save("supply")
figure("supply", "Electricity supply, 2016 to 2024", kind="area", plot=[161, 40, 558, 379], series=series, points=[dict(label="above hydro, 2020", x=xs[4], y=Y(hydro[4] + 12))])
ask("06.1", "Supply", "supply", "Which source is shown directly above hydro in 2020?", type="seriesAt", point="above hydro, 2020")

json.dump(dict(figures=FIG, questions=PAPER), open(f"{OUT}/paper.json", "w"), indent=1)
