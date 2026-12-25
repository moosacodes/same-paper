"""Prints our own sample exam paper as a PDF, the way an exam board would: a cover, numbered boxes, captions and marks.
All questions, figures and data are ours. usage: python fixtures/exam.py CHROME PROFILE_FOLDER
Draw the figures first at twice the size: OUT=FOLDER LARGER=2 python fixtures/paper.py, then set FIGURES=FOLDER."""
import base64, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "..", "src", "app", "sample", "paper.pdf")
picture = lambda n: "data:image/png;base64," + base64.b64encode(open(os.path.join(os.environ["FIGURES"], f"{n}.png"), "rb").read()).decode()
box = lambda n: '<span class="n">' + "".join("<i>.</i>" if c == "." else f"<b>{c}</b>" for c in n) + "</span>"
lines = lambda n: "".join('<div class="rule"></div>' for _ in range(n))
def ask(n, text, marks, rows=1): return f'<div class="q">{box(n)}<div><p>{text}</p><p class="m">[{marks} mark{"s" if marks > 1 else ""}]</p>{lines(rows)}</div></div>'
def fig(n, title, name): return f'<p class="cap">Figure {n}</p><p class="ttl">{title}</p><img src="{picture(name)}">'
def study(n, what): return f'<p class="study">Study <b>Figure {n}</b>, {what}.</p>'

PAGES = [
 '<div class="cover"><p class="who">Name</p><div class="field"></div><p class="who">Class</p><div class="field"></div>'
 '<h1>Reading figures</h1><p class="sub">Geography and science. Sample paper.</p><p class="time">Time allowed: 40 minutes</p>'
 '<h2>Instructions</h2><ul><li>Answer all questions in the spaces provided.</li><li>Show your working where you calculate.</li></ul>'
 '<h2>Information</h2><ul><li>The marks for each question are shown in brackets.</li><li>The maximum mark for this paper is 27.</li><li>This is not a real examination. Same Paper wrote it and made up its data.</li></ul></div>',
 study(1, "a map of three islands") + fig(1, "Ecosystems of three islands", "islands") + ask("01.1", "Using <b>Figure 1</b>, name the island with the largest area of savanna.", 1) + ask("01.2", "Give two features of the climate of a savanna.", 2, 4),
 study(2, "a graph about two enzymes") + fig(2, "Rate of reaction of two enzymes", "enzymes") + ask("02.1", "Using <b>Figure 2</b>, which enzyme works faster at pH 8?", 1) + ask("02.2", "What is the highest rate of reaction shown in <b>Figure 2</b>?", 1),
 ask("02.3", "Explain why an enzyme stops working when the pH is far from its optimum.", 3, 6) + ask("02.4", "Describe an experiment to find how temperature changes the rate of this reaction. Include the variables you would control.", 6, 14),
 study(3, "a chart of the electricity used in one home") + fig(3, "How one home uses electricity", "energy") + ask("03.1", "Using <b>Figure 3</b>, which uses more electricity, hot water or appliances?", 1) + ask("03.2", "Suggest one way this home could use less electricity.", 1, 2),
 study(4, "a map of nine towns") + fig(4, "Population change in nine towns", "towns") + ask("04.1", "Using <b>Figure 4</b>, is the population of Stanwick growing or shrinking?", 1) + ask("04.2", "Suggest one reason why the population of a town might shrink.", 1, 2),
 study(5, "a graph of a race") + fig(5, "Speed of a runner and a cyclist", "motion") + ask("05.1", "Using <b>Figure 5</b>, who is moving faster after 4 seconds?", 1) + ask("05.2", "State the unit of acceleration.", 1),
 study(6, "a chart of electricity supply") + fig(6, "Electricity supply, 2016 to 2024", "supply") + ask("06.1", "Which source is shown directly above hydro in 2020 in <b>Figure 6</b>?", 1) + ask("06.2", "Using <b>Figure 6</b> and your own knowledge, assess how reliable hydroelectric power is.", 6, 5),
]
CSS = """@page { size: A4; margin: 0 } * { box-sizing: border-box; margin: 0 } body { font: 11pt/1.4 Arial, sans-serif; color: #000 }
.page { width: 210mm; height: 297mm; padding: 17mm 18mm 20mm; position: relative; break-after: page; overflow: hidden } .page:last-child { break-after: auto }
.no { position: absolute; top: 8mm; left: 0; right: 0; text-align: center; font-size: 10pt } .foot { position: absolute; bottom: 9mm; left: 18mm; right: 18mm; font-size: 9pt; display: flex; justify-content: space-between } .foot b { font-size: 10pt }
.study { margin: 4mm 0 5mm 19mm } .cap { text-align: center; font-weight: 700 } .ttl { text-align: center; font-weight: 700; margin: 1.5mm 0 3mm } img { display: block; width: 136mm; margin: 0 auto 7mm }
.q { display: grid; grid-template-columns: 19mm 1fr; margin-top: 6mm } .n { display: inline-flex; height: 6mm } .n b { width: 5mm; border: .3mm solid #000; font-size: 10pt; display: grid; place-items: center; line-height: 1 } .n b + b { border-left: 0 } .n i { font-style: normal; width: 2mm; text-align: center; font-weight: 700 }
.m { text-align: right; font-weight: 700 } .rule { border-bottom: .25mm solid #000; height: 9mm }
.cover { padding: 14mm 6mm } .who { font-size: 10pt } .field { border-bottom: .3mm solid #000; height: 8mm; margin-bottom: 5mm } h1 { font-size: 30pt; letter-spacing: -.02em; margin-top: 24mm } .sub { font-size: 14pt; margin: 2mm 0 10mm } .time { font-weight: 700; margin-bottom: 12mm } h2 { font-size: 12pt; margin: 7mm 0 2mm } li { margin-bottom: 1.5mm }"""
body = "".join(f'<section class="page">{"" if i == 0 else f"<p class=no>{i + 1}</p>"}{p}<div class="foot"><span>Same Paper sample</span>{"<b>Turn over</b>" if i < len(PAGES) - 1 else "<b>End of questions</b>"}</div></section>' for i, p in enumerate(PAGES))
chrome, work = sys.argv[1:3]; os.makedirs(work, exist_ok=True); page = os.path.join(work, "exam.html")
open(page, "w", encoding="utf8").write(f'<!doctype html><html lang="en"><meta charset="utf-8"><title>Reading figures: sample paper</title><style>{CSS}</style>{body}')
subprocess.run([chrome, "--headless=new", f"--user-data-dir={os.path.abspath(work)}/profile", "--no-pdf-header-footer", f"--print-to-pdf={os.path.abspath(OUT)}", "file:///" + os.path.abspath(page).replace("\\", "/")], check=True, capture_output=True, timeout=60)
print(os.path.getsize(OUT), "bytes")
