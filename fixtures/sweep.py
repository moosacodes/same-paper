"""Random messy figures. The expected verdict is derived here from the drawn data and
the chosen lightness levels, without using any engine code.

usage: python fixtures/sweep.py OUT_DIR COUNT SEED
"""
import colorsys
import itertools
import random
import sys

from draw import bar_chart, line_chart, pie_chart, region_map, write

out, count, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rnd = random.Random(seed)
NAMES = ["Ashby", "Brook", "Calder", "Dunmore", "Elgin", "Foxley", "Garth", "Holm"]
DASHES = [None, (9, 6), (3, 4), (14, 4)]
MARKS = ["circle", "triangle", "square"]


def lightness(y):
    return 116 * y ** (1 / 3) - 16 if y > 0.008856 else 903.3 * y


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def grays(rgb):
    r, g, b = rgb
    return (lightness(0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)),
            lightness(lin(0.299 * r + 0.587 * g + 0.114 * b)))


def palette(n):
    """Colours with obvious differences on screen. In gray each pair is a near match or clearly apart."""
    while True:
        cols = [tuple(round(255 * v) for v in colorsys.hsv_to_rgb(rnd.random(), rnd.uniform(.45, 1), rnd.uniform(.3, .95)))
                for _ in range(n)]
        if any(max(grays(c)) > 82 for c in cols):
            continue
        ok = True
        for a, b in itertools.combinations(cols, 2):
            if sum((p - q) ** 2 for p, q in zip(a, b)) ** .5 < 110:
                ok = False
            d = [abs(p - q) for p, q in zip(grays(a), grays(b))]
            if not (max(d) < 3 or min(d) > 20):
                ok = False
        # Every other figure should contain at least one collision.
        if ok and (WANT is None or WANT == any(same_gray(a, b) for a, b in itertools.combinations(cols, 2))):
            return cols


def same_gray(a, b):
    return max(abs(p - q) for p, q in zip(grays(a), grays(b))) < 3


def apart(vals, gap):
    s = sorted(vals)
    return all(b - a >= gap for a, b in zip(s, s[1:]))


def swap_truth(n, cols, answer, cue, clue):
    """answer(perm) with perm[label] = marks."""
    base = list(range(n))
    hit = False
    for i, j in itertools.combinations(base, 2):
        p = base[:]
        p[i], p[j] = j, i
        if answer(p) != answer(base) and same_gray(cols[i], cols[j]) and not cue:
            hit = True
    return "safe" if not hit else "uncertain" if clue else "broken"


def jitter(spec):
    for s in spec["series"]:
        x, y, w, h = s["swatch"]
        s["swatch"] = [x - rnd.uniform(0, 4), y - rnd.uniform(0, 3), w + rnd.uniform(2, 8), h + rnd.uniform(0, 4)]
    for c in spec.get("categories", []):
        c["x"] += rnd.uniform(-1.5, 1.5)


for num in range(count):
    WANT = rnd.random() < 0.6
    kind = rnd.choice(["line", "line", "bar", "bar", "pie", "map"])
    n = rnd.choice([2, 2, 3, 3, 4])
    names, cols = rnd.sample(NAMES, n), palette(n)
    order = list(range(n))
    if rnd.random() < 0.6:
        rnd.shuffle(order)
    quality = rnd.choice([None, None, 90, 75, 55])
    cue = clue = False

    if kind in ("line", "bar"):
        k = rnd.choice([3, 4, 5, 6]) if kind == "line" else rnd.choice([2, 3, 4])
        cats = [str(2000 + 5 * i) for i in range(k)] if kind == "line" else [f"Site {i + 1}" for i in range(k)]
        while True:
            data = [[rnd.randint(8, 96) for _ in cats] for _ in range(n)]
            if all(apart([row[c] for row in data], 8) for c in range(k)) and apart([max(r) for r in data], 4):
                break
        c = rnd.randrange(k)
        a, b = rnd.sample(range(n), 2)
        q = rnd.choice(["argmax", "argmin", "max", "maxat", "value", "compare", "gap"])
        text, op, ans = {
            "argmax": (f"Which had the highest value in {cats[c]}?", {"type": "argmax", "at": cats[c]},
                       lambda p: max(range(n), key=lambda l: data[p[l]][c])),
            "argmin": (f"Which had the lowest value in {cats[c]}?", {"type": "argmin", "at": cats[c]},
                       lambda p: min(range(n), key=lambda l: data[p[l]][c])),
            "max": ("What was the highest value shown?", {"type": "max"}, lambda p: 0),
            "maxat": (f"What was the highest value in {cats[c]}?", {"type": "max", "at": cats[c]}, lambda p: 0),
            "value": (f"What was the value for {names[a]} in {cats[c]}?", {"type": "value", "series": names[a], "at": cats[c]},
                      lambda p: data[p[a]][c]),
            "compare": (f"Which was higher in {cats[c]}, {names[a]} or {names[b]}?",
                        {"type": "compare", "a": names[a], "b": names[b], "at": cats[c]},
                        lambda p: a if data[p[a]][c] > data[p[b]][c] else b),
            "gap": (f"How far apart were {names[a]} and {names[b]} in {cats[c]}?",
                    {"type": "gap", "a": names[a], "b": names[b], "at": cats[c]}, None),
        }[q]
        if q == "gap":
            ans = lambda p: abs(data[p[a]][c] - data[p[b]][c])
            # Skip near-equal gaps, where "changed" would be a matter of rounding.
            vals = {ans([x if x not in (i, j) else (j if x == i else i) for x in range(n)]) for i in range(n) for j in range(i, n)}
            if any(0 < abs(u - v) < 5 for u in vals for v in vals):
                continue
        if kind == "line":
            style = rnd.choice(["none", "none", "dash", "marker"])
            if n > 3 and style == "marker":
                style = "dash"
            cue = style != "none"
            made = line_chart("Readings by year", cats, [
                (names[i], cols[i], data[i], {"dash": DASHES[i]} if style == "dash" else {"marker": MARKS[i]} if style == "marker" else {})
                for i in range(n)], 100, {"text": text, "op": op}, step=20, width=rnd.choice([2, 3, 4]), legend_order=order, quality=quality)
            note = style
            made[1]["values"] = dict(zip(names, data))
        else:
            made = bar_chart("Readings by site", cats, [(names[i], cols[i], data[i]) for i in range(n)], 100,
                             {"text": text, "op": op}, step=20, legend_order=order, quality=quality)
            note = "bars"
            rank = {s: r for r, s in enumerate(order)}
            # Truth per pair: a pair whose key order contradicts the bars is broken even if another pair agrees.
            base = list(range(n))
            worst = "safe"
            for i, j in itertools.combinations(base, 2):
                p = base[:]
                p[i], p[j] = j, i
                if ans(p) != ans(base) and same_gray(cols[i], cols[j]):
                    worst = "broken" if rank[i] > rank[j] or worst == "broken" else "uncertain"
            made[1]["values"] = dict(zip(names, data))
            jitter(made[1])
            write(out, f"{seed}-{num:04d}-bar-{q}", made, {"gray": worst}, note)
            continue
    elif kind == "pie":
        while True:
            vals = [rnd.randint(8, 60) for _ in range(n)]
            if apart(vals, 5):
                break
        total = sum(vals)
        q = "argmax"
        ans = lambda p: max(range(n), key=lambda l: vals[p[l]])
        made = pie_chart("Share by site", [(names[i], cols[i], vals[i]) for i in range(n)],
                         {"text": "Which has the largest share?", "op": {"type": "argmax"}}, legend_order=order, quality=quality)
        made[1]["values"] = dict(zip(names, vals))
        mids, run = [], 0
        for v in vals:
            mids.append(360 * (run + v / 2) / total)
            run += v
        cw = [mids[i] for i in order]
        ccw = [(90 - mids[i]) % 360 for i in order]
        clue = cw == sorted(cw) or ccw == sorted(ccw)
        note = "pie"
    else:
        cx, cy = 290 + rnd.randint(-50, 50), 210 + rnd.randint(-40, 40)
        polys = [([(80, 60), (cx, 55), (cx, cy), (85, cy)], "P"), ([(cx, 55), (495, 70), (480, cy), (cx, cy)], "Q"),
                 ([(85, cy), (cx, cy), (cx, 380), (95, 370)], "R"), ([(cx, cy), (480, cy), (500, 370), (cx, 380)], "S")]
        own = list(range(n)) + [rnd.randrange(n) for _ in range(4 - n)]
        rnd.shuffle(own)
        regs = [(own[i], poly, nm, (sum(p[0] for p in poly) / 4, sum(p[1] for p in poly) / 4)) for i, (poly, nm) in enumerate(polys)]
        t = rnd.randrange(4)
        q = "at"
        ans = lambda p: p.index(own[t])
        made = region_map("Survey zones", [(names[i], cols[i]) for i in range(n)], regs,
                          {"text": f"Which zone type is {polys[t][1]}?", "op": {"type": "seriesAt", "point": polys[t][1]}},
                          legend_order=order, quality=quality)
        note = "map"
    jitter(made[1])
    write(out, f"{seed}-{num:04d}-{kind}-{q}", made, {"gray": swap_truth(n, cols, ans, cue, clue)}, note)
