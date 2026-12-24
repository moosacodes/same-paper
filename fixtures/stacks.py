"""Random stacked bar charts and strip keys. The right answer comes from the numbers drawn, not from the engine.

usage: python fixtures/stacks.py OUT_DIR COUNT SEED
"""
import colorsys, json, os, random, sys
from PIL import Image, ImageDraw

out, count, rnd = sys.argv[1], int(sys.argv[2]), random.Random(int(sys.argv[3]))
os.makedirs(out, exist_ok=True)
S = 3


def palette(n):
    """Hues spread around the wheel, so the entries are easy to tell apart in colour."""
    start = rnd.random()
    cols = [colorsys.hsv_to_rgb((start + i / n) % 1, rnd.uniform(.5, .95), rnd.uniform(.4, .95)) for i in range(n)]
    rnd.shuffle(cols)
    return [tuple(round(255 * v) for v in c) for c in cols]


def save(im, spec):
    im.resize((640, 520), Image.LANCZOS).save(f"{out}/{spec['name']}.png")
    json.dump(spec, open(f"{out}/{spec['name']}.json", "w"))


for k in range(count):
    im = Image.new("RGB", (640 * S, 520 * S), "white"); d = ImageDraw.Draw(im)
    rect = lambda x, y, w, h, c, o=None: d.rectangle((x * S, y * S, (x + w) * S, (y + h) * S), fill=c, outline=o, width=S)
    n = rnd.randint(3, 6); cols = palette(n); names = [f"Series {chr(65 + i)}" for i in range(n)]
    if k % 2:
        m, w = rnd.randint(2, 5), rnd.randint(34, 64)
        values = [[0 if rnd.random() < .12 else rnd.randint(4, 95 // n) for _ in range(m)] for _ in range(n)]
        at = rnd.randrange(m); order = sorted((v[at] for v in values), reverse=True)
        if order[0] - order[1] < 3: values[rnd.randrange(n)][at] = order[0] + 4
        xs = [80 + 480 * (i + .5) / m for i in range(m)]
        if rnd.random() < .5:
            for g in range(1, 5): rect(80, 380 - 80 * g, 480, .4, (200, 201, 203))
        edge = (34, 34, 34) if rnd.random() < .4 else None
        for i, x in enumerate(xs):
            y = 380
            for v, c in zip(values, cols):
                h = v[i] * 3
                if h: rect(x - w / 2, y - h, w, h, c, edge)
                y -= h
        rect(78, 40, 1, 340, (34, 34, 34)); rect(78, 380, 482, 1, (34, 34, 34))
        for i, c in enumerate(cols): rect(80 + 85 * i, 430, 20, 20, c, (34, 34, 34))
        best = max(range(n), key=lambda s: values[s][at])
        save(im, dict(name=f"stack{k:04d}", note="stacked", kind="bar", plot=[82, 42, 476, 337],
                      series=[dict(label=l, swatch=[76 + 85 * i, 426, 28, 28]) for i, l in enumerate(names)],
                      categories=[dict(label=f"C{i}", x=x, w=w) for i, x in enumerate(xs)], axis=dict(v0=0, y0=380, v1=100, y1=80),
                      question=dict(text="Which is largest?", op=dict(type="argmax", at=f"C{at}")), answer=names[best]))
    else:
        cx, cy, step = rnd.randint(200, 440), rnd.randint(130, 290), rnd.randint(36, 80)
        used = rnd.sample(range(n), rnd.randint(3, n)); quads = [used[i % len(used)] for i in range(4)]
        boxes = [(42, 32, cx - 42, cy - 32), (cx, 32, 598 - cx, cy - 32), (42, cy, cx - 42, 388 - cy), (cx, cy, 598 - cx, 388 - cy)]
        for b, s in zip(boxes, quads): rect(*b, cols[s], (34, 34, 34))
        edge = (34, 34, 34) if rnd.random() < .6 else None
        for i, c in enumerate(cols): rect(80 + step * i, 420, step, 22, c, edge)
        q = rnd.randrange(4); b = boxes[q]
        save(im, dict(name=f"strip{k:04d}", note="strip key", kind="map", plot=[42, 32, 556, 356],
                      series=[dict(label=l, swatch=[84 + step * i, 423, step - 8, 16]) for i, l in enumerate(names)],
                      points=[dict(label="here", x=b[0] + b[2] / 2, y=b[1] + b[3] / 2)],
                      question=dict(text="What is here?", op=dict(type="seriesAt", point="here")), answer=names[quads[q]]))
