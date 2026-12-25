# Same Paper

Same Paper finds exam questions that stop working when colour is lost, shows why, and repairs the figure.

Schools print colour exams in black and white, and some students cannot tell certain colours apart. A graph can look fine on screen and still leave a student guessing which line is which.

It has reached real exams. In 2022 a map in an AQA GCSE geography paper raised concerns about colour-blind students, and 35 students had special consideration requests approved, [England's exam regulator reported](https://www.gov.uk/government/publications/gcse-as-and-a-level-summer-report-2022/gcse-as-and-a-level-summer-report-2022).

**Try it:** https://same-paper.vercel.app

## How it works

1. Take the figure and swap two entries in its key. Leave every other dot of ink alone. The result is a second, equally valid paper, usually with a different right answer.
2. Show both papers the way a gray printer or a colour-blind student would see them.
3. If the two can no longer be told apart, the student cannot know which paper is on the desk. The question cannot be relied on.
4. Add dashes, hatching or markers to the original pixels, then run the same test again. A repair counts only if it passes.

The verdict depends on the question, not only on the colours. In the sample paper, two questions use the same enzyme graph: one fails and one still works.

## A whole paper at once

Drop in an exam as a PDF, with its insert if it has one. In the browser, code finds the figures that use colour, leaves out photographs, and matches each figure to the questions that name it. You get a sheet of the pages with the trouble spots marked. Each figure that passes its repair test is laid over the original file, and the finished file is opened again to check that every repair is there. The text stays text and the other pages are not changed.

Finding and matching use no AI. Reading the keys does, unless you mark them by hand.

We drew an eight-page sample exam, so you can try this without a file: choose "Check a whole paper", then "Use our sample paper".

## What the AI does, and what it does not

| Step | Done by |
| --- | --- |
| Find the key, axes and places, and work out what the question asks for | Gemini |
| Confirm or correct every position | The person using it |
| Measure colours, build the second paper, simulate the print, decide, repair | Code |

The AI is never asked for an answer or a verdict, and its reply has no field for one. You can also skip it and mark a figure by hand.

## What we measured

**A real question, unchanged.** An [AQA paper sat in November 2021](https://filestore.aqa.org.uk/sample-papers-and-mark-schemes/2021/november/AQA-80352-QP-NOV21.PDF) asks which trading group in South America has the most member countries (02.5). In a gray copy the right answer, MERCOSUR, has the same shade in the key as ASEAN. In the green-blind view it matches the Pacific Islands Forum instead, just inside our cutoff. The map alone no longer says which is right, though a student who knows where those groups are could rule them out. We had to leave one striped key entry out to measure it, and the automatic repair was not good enough to pass. All five unchanged questions we tested, with sources and limits: [fixtures/real/AUTHENTIC.md](fixtures/real/AUTHENTIC.md).

**54 figures from published AQA geography papers.** We froze the engine, marked the figures and wrote down predictions before the first run.

- It read 37. It got the colour answer right on 34 and wrong on 3, and refused 17.
- Of those 34 in gray: 4 broken, 12 uncertain, 18 safe.
- After fixing the faults this exposed, it reads 49 and gets 48 right. Those figures are no longer unseen.
- Repairs are harder on real figures than on ours. Now 20 of 28 pass, with 232 values measured before and after and none moved. The tool says the other 8 need redrawing.
- We wrote nearly all of these questions ourselves about real figures, so this is not a rate for real exam questions. All 16 biology and economics papers we opened had no colour at all. Details: [fixtures/real/UNSEEN.md](fixtures/real/UNSEEN.md).

**2,039 generated figures with known answers, in gray.** Some were used while building the engine.

- Failing questions: 441 of 443 found. The other 2 were called uncertain, and none was called safe.
- Working questions: none of 1,209 was called broken. 8 were called uncertain.
- Repairs: 830 of 834 passed. In those, 6,312 values were measured before and after, and none moved beyond the reading tolerance.

**Against the AI alone and colour checks**, on 36 figures not used for tuning:

| Method | Failing found | Wrongly accused |
| --- | --- | --- |
| Same Paper with AI positions | 12 of 12 | 0 of 24 (2 not read) |
| The same small AI alone, given our gray simulation | 8 of 12 | 0 of 24 |
| Contrast under 3:1 | 12 of 12 | 22 of 24 |

A stronger model also found all 12 when given our gray simulation. The full table, including scans and photos, is in [fixtures/compare](fixtures/compare/README.md).

## Using little AI

| | Before | Now |
| --- | --- | --- |
| Live read of one figure | 34 s | 3.7 s |
| Free reads a day on the first model | 20 | 500 |
| Opening the same figure and question again | 1 request | 0 requests, 0.2 s |
| New question about a figure already read | a full request | text only, no picture |
| Samples, colour-blind views, repair and retest | 0 requests | 0 requests |

The times are single live reads, not averages. In the benchmark the small model's median was 3.4 s, with 1,915 tokens in and about 760 out. The code corrects its rough positions against the pixels: on the 36 saved replies we tuned with, this raised correct results from 14 to 33 with no extra request. If a reading still cannot be measured, the page asks a stronger model once.

A shared daily budget stops below Google's limit, failing models rest, and each reading tries at most three models. The budget count is shared through Vercel's free cache, which has no exact counter, so it is approximate and keeps a margin. When the allowance is used up, the page says so and marking by hand still works. Readings stay in the visitor's browser and are saved for 30 days only if they ask.

## Limits

- The cutoffs are our own choices and have not been tested with students. No teacher has reviewed it yet.
- The colour-blind views simulate complete loss of one cone type. Most people are affected less.
- It reads line graphs, bar charts, pie charts, maps and stacked area charts. Bars below zero are not supported.
- In a whole paper it can miss a figure. A scanned paper has no text to match, so you choose the figure yourself. Questions that ask for a longer written answer are listed but not checked.
- Photos taken in uneven light are refused. AI reading was tested on simulated scans and photos, not real ones.
- A wrong mark can give a wrong result, which is why every position is shown for checking.
- AI reading uses Gemini's free tier. Google may use what is sent and its reviewers may see it, so do not send unreleased papers. It is for people aged 18 or over, and it is switched off in the EEA, the UK and Switzerland, as Google's terms require. It also has a daily limit. Marking by hand sends nothing and works everywhere.

## Run it

You need Node.js 24.

```
npm ci --omit=optional --ignore-scripts
node build.ts --serve 4173
```

Open http://localhost:4173. To switch on AI reading, copy `.env.example` to `.env` and add a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

Run the tests with `npm test`.

## Where things are

| Folder | Contents |
| --- | --- |
| `src/engine` | Finding figures and questions on pages, reading pixels, building the second paper, the verdict, the repair |
| `src/app` | The page |
| `src/server` | The AI reader and the one function that serves it |
| `fixtures` | Scripts that draw the test figures, and the results on published papers |
| `test` | Tests, the generated-figure sweep, and the comparison with AI alone |

The app has one runtime dependency, Mozilla's [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), which opens and saves PDFs in the browser. It loads only when somebody opens a paper. `node build.ts --vercel` writes the hosted version. The sample figures and their data are ours. Figures from published exam papers are not included.
