"""Hand-made attacks on the engine. Expected verdicts written before running."""
from pathlib import Path

from PIL import Image

import draw
from draw import bar_chart, line_chart, write
from gate1 import AMBER, BLUE, PAPERS, Q_BAR, RED, RIVER_A, RIVER_B, SCORES, WHICH, YEARS, rivers

OUT = Path(__file__).parent / "hard"
GRAY, BLACK = (128, 128, 128), (20, 20, 20)


def scaled(name, k, made, expect, note):
    write(OUT, name, made, expect, note)
    import json
    p = OUT / f"{name}.png"
    im = Image.open(p)
    im.resize((round(im.width * k), round(im.height * k)), Image.BICUBIC).save(p)
    s = json.loads((OUT / f"{name}.json").read_text(encoding="utf-8"))
    m = lambda b: [v * k for v in b]
    s["plot"] = m(s["plot"])
    for e in s["series"]: e["swatch"] = m(e["swatch"])
    for c in s["categories"]: c.update({q: c[q] * k for q in ("x", "w") if q in c})
    s["axis"]["y0"] *= k; s["axis"]["y1"] *= k
    (OUT / f"{name}.json").write_text(json.dumps(s, indent=1), encoding="utf-8")


def tinted(made, colour):
    f, spec, q = made
    from PIL import ImageChops
    f.im = ImageChops.multiply(f.im, Image.new("RGB", f.im.size, colour))
    f.d = draw.ImageDraw.Draw(f.im)
    return f, spec, q


write(OUT, "a-tinted-paper", tinted(rivers(RED, BLUE, WHICH), (250, 240, 214)), {"gray": "broken"}, "cream paper")
scaled("b-half-size", 0.5, rivers(RED, BLUE, WHICH), {"gray": "broken"}, "small web image")
scaled("c-double-size", 2, rivers(RED, BLUE, WHICH, {}, {"marker": "circle"}), {"gray": "safe"}, "large scan with one marked line")
write(OUT, "d-black-and-red", rivers(BLACK, (120, 0, 0), WHICH), {"gray": "uncertain"}, "black and very dark red")
write(OUT, "e-gray-and-red", rivers(GRAY, (226, 74, 66), WHICH), {"gray": "broken"}, "one series is already gray")
f, spec, q = bar_chart("Mean score by paper", PAPERS, SCORES, 80, Q_BAR, legend_order=[1, 0])
for c, a, b in zip(spec["categories"], SCORES[0][2], SCORES[1][2]):
    for v, dx in ((a, -27), (b, 27)):
        f.text(c["x"] + dx, 390 - 340 * v / 80 + 14, str(v), 13, "mm", (255, 255, 255))
write(OUT, "f-values-on-bars", (f, spec, q), {"gray": "broken"}, "numbers printed on the bars")
f, spec, q = rivers(RED, BLUE, WHICH)
for s in spec["series"]:
    x, y, w, h = s["swatch"]; s["swatch"] = [x - 12, y - 5, w + 60, h + 10]
write(OUT, "g-box-includes-label", (f, spec, q), {"gray": "broken"}, "the box wrongly covers the label text")
f, spec, q = rivers(RED, BLUE, WHICH)
spec["series"][1]["swatch"] = [600, 300, 40, 18]
write(OUT, "h-box-on-nothing", (f, spec, q), {"gray": "uncertain"}, "the box misses the key: must not invent a verdict")
f, spec, q = rivers(RED, BLUE, WHICH)
spec["series"][1]["swatch"] = spec["series"][0]["swatch"]
write(OUT, "i-same-box-twice", (f, spec, q), {"gray": "uncertain"}, "both names point at one key entry")
write(OUT, "j-tie", line_chart("Tie", YEARS, [("River Ashe", RED, [20, 30, 34, 27, 18], {}), ("River Brock", BLUE, [14, 19, 28, 27.3, 46], {})], 50, WHICH),
      {"gray": "uncertain"}, "too close to rank even in colour")
f, spec, q = rivers(RED, BLUE, WHICH)
f.text(500, 50 + 340 - 340 * 18 / 50, "Ashe", 13, "lm"); f.text(500, 50 + 340 - 340 * 46 / 50, "Brock", 13, "lm")
for s in spec["series"]: s["directLabel"] = True
write(OUT, "k-labels-on-lines", (f, spec, q), {"gray": "safe"}, "names printed beside the lines")
write(OUT, "l-other-paper", line_chart("Mean discharge of two rivers (m³/s)", YEARS,
      [("River Ashe", BLUE, RIVER_B, {}), ("River Brock", RED, RIVER_A, {})], 50, WHICH), {"gray": "broken"},
      "the twin of 01, drawn from scratch with exchanged data")
