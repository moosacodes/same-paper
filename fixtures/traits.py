"""Our own figures with the traits that real exam papers turned out to have. Output: fixtures/traits/"""
import json, math, os
from PIL import Image, ImageDraw, ImageFont
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "traits"); os.makedirs(OUT, exist_ok=True)
F = ImageFont.truetype("arial.ttf", 14 * 4)

class Page:
    """Drawn at four times the size, then reduced, for smooth edges."""
    def __init__(s, w, h): s.im = Image.new("RGB", (w * 4, h * 4), "white"); s.d = ImageDraw.Draw(s.im); s.size = (w, h)
    def text(s, x, y, t): s.d.text((x * 4, y * 4), t, font=F, fill="#222")
    def box(s, x, y, w, h, c): s.d.rectangle((x * 4, y * 4, (x + w) * 4, (y + h) * 4), fill=c, outline="#222", width=4)
    def dot(s, x, y, c, r=5.5): s.d.ellipse(((x - r) * 4, (y - r) * 4, (x + r) * 4, (y + r) * 4), fill=c, outline="#222", width=5)
    def line(s, pts, c, w=2): s.d.line([(x * 4, y * 4) for x, y in pts], fill=c, width=w * 4, joint="curve")
    def poly(s, pts, c, o="#222"): s.d.polygon([(x * 4, y * 4) for x, y in pts], fill=c, outline=o, width=4)
    def save(s, name, **spec):
        s.im.resize(s.size, Image.LANCZOS).save(f"{OUT}/{name}.png")
        json.dump(dict(name=name, **spec), open(f"{OUT}/{name}.json", "w"), indent=1)

key = lambda *a: [dict(label=l, swatch=list(b)) for l, b in a]
ask = lambda text, **op: dict(text=text, op=op)

# Dots with outlines, one series white, and place names full of round letters.
p = Page(640, 520); C = {"North": "#ffffff", "East": "#6cc4bf", "West": "#e2504a"}
places = [("Corby", 90, 80, "East"), ("Cotgrave", 210, 130, "North"), ("Oadby", 330, 90, "West"), ("Cowes", 450, 170, "North"),
          ("Ossett", 120, 250, "West"), ("Goole", 260, 300, "East"), ("Coleford", 400, 290, "North"), ("Ockley", 520, 330, "East")]
p.box(40, 30, 560, 360, None)
for n, x, y, s in places: p.dot(x, y, C[s]); p.text(x + 7, y - 8, n)
for i, (n, c) in enumerate(C.items()): p.dot(60, 420 + 24 * i, c); p.text(74, 412 + 24 * i, n)
p.save("dots", kind="map", plot=[42, 32, 556, 356], series=key(*[(n, (50, 410 + 24 * i, 20, 20)) for i, n in enumerate(C)]),
       points=[dict(label=n, x=x, y=y) for n, x, y, _ in places], question=ask("Which region is Cotgrave in?", type="seriesAt", point="Cotgrave"))

# Three black lines told apart only by their dashes.
p = Page(640, 480); xs = [80, 200, 320, 440, 560]
rows = [("Primary", [350, 356, 360, 364, 366], 16, 8), ("Secondary", [180, 220, 250, 270, 290], 3, 5), ("Service", [140, 110, 90, 75, 60], 1, 0)]
p.box(80, 40, 480, 340, None)
def dash(pts, on, off):
    if not off: return p.line(pts, "#1a1a1a")
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = math.hypot(x1 - x0, y1 - y0); t = 0
        while t < n:
            e = min(n, t + on); p.line([(x0 + (x1 - x0) * v / n, y0 + (y1 - y0) * v / n) for v in (t, e)], "#1a1a1a"); t += on + off
for i, (n, ys, on, off) in enumerate(rows): dash(list(zip(xs, ys)), on, off); dash([(80, 412 + 20 * i), (130, 412 + 20 * i)], on, off); p.text(140, 404 + 20 * i, n)
p.save("dashes", kind="line", plot=[82, 42, 476, 336], series=key(*[(r[0], (76, 405 + 20 * i, 58, 14)) for i, r in enumerate(rows)]),
       categories=[dict(label=str(2000 + 5 * i), x=x) for i, x in enumerate(xs)], axis=dict(v0=0, y0=380, v1=100, y1=40),
       question=ask("Difference between primary and secondary in 2015?", type="gap", a="Primary", b="Secondary", at="2015"))

# An outlined key and a pale gray series close to the white sea around it.
p = Page(640, 520); C = [("Ice", "#dcdde0"), ("Grassland", "#f0ba80"), ("Forest", "#97cfa0")]
A = [(60, 80), (180, 50), (270, 110), (290, 230), (220, 330), (130, 340), (70, 240)]; B = [(370, 90), (500, 60), (580, 150), (570, 280), (460, 340), (380, 240)]
p.box(40, 30, 560, 360, None)
for land, cut in ((A, 200), (B, 160)):
    im = Image.new("L", p.im.size); ImageDraw.Draw(im).polygon([(x * 4, y * 4) for x, y in land], fill=255)
    fill = Image.new("RGB", p.im.size, C[2][1]); fd = ImageDraw.Draw(fill)
    fd.rectangle((0, 0, 2560, 110 * 4), fill=C[0][1]); fd.rectangle((0, cut * 4, 2560, 2080), fill=C[1][1]); p.im.paste(fill, mask=im); p.poly(land, None)
for i, (n, c) in enumerate(C): p.box(60, 404 + 32 * i, 36, 24, c); p.text(106, 408 + 32 * i, n)
p.save("pale", kind="map", plot=[42, 32, 556, 356], series=key(*[(n, (54, 399 + 32 * i, 46, 33)) for i, (n, _) in enumerate(C)]),
       regions=[dict(label="Westland", boxes=[[42, 40, 270, 320]]), dict(label="Eastland", boxes=[[340, 40, 260, 320]])],
       question=ask("Which land has the largest area of forest?", type="mostOf", series="Forest"))

# A stacked chart: one band is far too thin to carry a pattern.
p = Page(640, 520); tops = [("Other", "#9b9d9e"), ("Gas", "#b87033"), ("Wind", "#5a9b3f"), ("Hydro", "#1a96d4")]
xs = list(range(80, 561, 60)); base = [120, 100, 130, 90, 140, 110, 95, 125, 105]; gaps = [[0] * 9, [28] * 9, [31] * 9, [90, 100, 80, 95, 105, 85, 90, 100, 95]]
for i, (n, c) in enumerate(tops): p.poly([(x, b + g) for x, b, g in zip(xs, base, gaps[i])] + [(560, 380), (80, 380)], c, None)
for i, (n, c) in enumerate(tops): p.box(80, 404 + 26 * i, 20, 20, c); p.text(108, 406 + 26 * i, n)
p.save("thin-band", kind="area", plot=[80, 60, 480, 320], series=key(*[(n, (76, 401 + 26 * i, 27, 26)) for i, (n, _) in enumerate(tops)]),
       points=[dict(label="start of year 4", x=260, y=140)], question=ask("Which source is the middle band at the start of year 4?", type="seriesAt", point="start of year 4"))
