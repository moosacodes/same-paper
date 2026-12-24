"""Hand-designed cases. Expected verdicts were written before the engine ran on them."""
from pathlib import Path

from draw import bar_chart, line_chart, pie_chart, region_map, write

OUT = Path(__file__).parent / "gate1"

RED, BLUE = (214, 39, 40), (31, 119, 180)      # almost the same lightness
NAVY, AMBER = (24, 48, 110), (250, 196, 70)    # far apart in lightness
GREEN, CLAY = (92, 128, 52), (176, 98, 60)     # red/green pair chosen to collapse for deuteranopia
YEARS = ["2016", "2018", "2020", "2022", "2024"]
RIVER_A, RIVER_B = [22, 30, 34, 27, 18], [14, 19, 28, 39, 46]


def rivers(ca, cb, question, sa=None, sb=None, **kw):
    return line_chart("Mean discharge of two rivers (m³/s)", YEARS,
                      [("River Ashe", ca, RIVER_A, sa or {}), ("River Brock", cb, RIVER_B, sb or {})],
                      50, question, **kw)


WHICH = {"text": "Which river had the higher discharge in 2022?", "op": {"type": "argmax", "at": "2022"}}
HIGHEST = {"text": "What was the highest discharge recorded?", "op": {"type": "max"}}

write(OUT, "01-lines-which", rivers(RED, BLUE, WHICH), {"gray": "broken"}, "identity carried only by colour")
write(OUT, "02-lines-value", rivers(RED, BLUE, HIGHEST), {"gray": "safe", "deutan": "safe"},
      "same figure, but the question never needs the legend")
write(OUT, "03-lines-dashed", rivers(RED, BLUE, WHICH, {}, {"dash": (9, 6)}), {"gray": "safe"}, "dash repeats the identity")
write(OUT, "04-lines-markers", rivers(RED, BLUE, WHICH, {"marker": "circle"}, {"marker": "triangle"}), {"gray": "safe"},
      "marker repeats the identity")
write(OUT, "05-lines-lightness", rivers(NAVY, AMBER, WHICH), {"gray": "safe"}, "colours stay apart in gray")

SCORES = [("Class 9A", RED, [42, 55, 61]), ("Class 9B", BLUE, [51, 48, 70])]
Q_BAR = {"text": "Which class scored higher in Paper 1?", "op": {"type": "argmax", "at": "Paper 1"}}
PAPERS = ["Paper 1", "Paper 2", "Paper 3"]
write(OUT, "06-bars-order-matches", bar_chart("Mean score by paper", PAPERS, SCORES, 80, Q_BAR), {"gray": "uncertain"},
      "legend order matches bar order, so a student could guess")
write(OUT, "07-bars-order-reversed", bar_chart("Mean score by paper", PAPERS, SCORES, 80, Q_BAR, legend_order=[1, 0]),
      {"gray": "broken"}, "legend order contradicts bar order")

LAND = [("Woodland", GREEN), ("Farmland", CLAY), ("Urban", (70, 70, 84))]
REGIONS = [
    (0, [(80, 60), (260, 50), (290, 190), (120, 220)], "P", (175, 130)),
    (1, [(260, 50), (490, 70), (470, 210), (290, 190)], "Q", (375, 130)),
    (2, [(120, 220), (290, 190), (310, 380), (90, 370)], "R", (195, 290)),
    (0, [(290, 190), (470, 210), (500, 370), (310, 380)], "S", (390, 290)),
]
write(OUT, "08-map-key", region_map("Land use in the Marlow valley", LAND, REGIONS,
      {"text": "Name the land use at Q.", "op": {"type": "seriesAt", "point": "Q"}}), {"gray": "broken", "deutan": "broken"},
      "map key, no axes")
write(OUT, "09-map-dark-key", region_map("Land use in the Marlow valley", LAND, REGIONS,
      {"text": "Name the land use at R.", "op": {"type": "seriesAt", "point": "R"}}), {"gray": "safe"},
      "same map, but the area asked about stays darker than the others")

ENERGY = [("Wind", RED, 34), ("Solar", BLUE, 21), ("Gas", (240, 214, 120), 45)]
Q_PIE = {"text": "Which source supplied more, wind or solar?", "op": {"type": "compare", "a": "Wind", "b": "Solar"}}
write(OUT, "10-pie", pie_chart("Electricity by source", ENERGY, Q_PIE, legend_order=[1, 2, 0]), {"gray": "broken"},
      "slice order does not follow the key")
write(OUT, "11-pie-in-order", pie_chart("Electricity by source", ENERGY, Q_PIE), {"gray": "uncertain"},
      "slices run clockwise from twelve in key order")
write(OUT, "12-lines-jpeg", rivers(RED, BLUE, WHICH, quality=55), {"gray": "broken"}, "compressed photo-style input")
write(OUT, "13-named-value", rivers(RED, BLUE, {"text": "What was the discharge of River Brock in 2024?",
      "op": {"type": "value", "series": "River Brock", "at": "2024"}}), {"gray": "broken"}, "a number, but it needs the right line")
write(OUT, "14-gap-size", rivers(RED, BLUE, {"text": "How far apart were the two rivers in 2022?",
      "op": {"type": "gap", "a": "River Ashe", "b": "River Brock", "at": "2022"}}), {"gray": "safe"},
      "names both series, yet swapping them changes nothing")
print("14 gate cases written")
