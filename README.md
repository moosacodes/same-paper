# Same Paper

Same Paper finds exam questions that stop working when colour is lost, shows why, and repairs the figure.

Schools print colour exams in black and white, and some students cannot tell certain colours apart. A graph can look fine on screen and still leave a student guessing which line is which.

**Try it:** https://same-paper.vercel.app

## How it works

1. Take the figure and swap two entries in its key. Leave every other dot of ink alone. The result is a second, equally valid paper, usually with a different right answer.
2. Show both papers the way a gray printer or a colour-blind student would see them.
3. If the two can no longer be told apart, the student cannot know which paper is on the desk. The question cannot be relied on.
4. Add dashes, hatching or markers to the original pixels, then run the same test again. A repair counts only if it passes.

The verdict depends on the question, not only on the colours. In the sample paper, two questions use the same enzyme graph: one fails and one still works.

## What the AI does, and what it does not

| Step | Done by |
| --- | --- |
| Find the key, axes and places, and work out what the question asks for | Gemini |
| Confirm or correct every position | The person using it |
| Measure colours, build the second paper, simulate the print, decide, repair | Code |

The AI is never asked for an answer or a verdict, and its reply has no field for one. You can also skip it and mark a figure by hand.

## What we measured

**54 figures from published AQA geography papers.** We froze the engine, marked the figures and wrote down predictions before the first run.

- It read 37. It got the colour answer right on 34 and wrong on 3, and refused 17.
- Of those 34 in gray: 4 broken, 12 uncertain, 18 safe.
- After fixing the faults this exposed, it reads 49 and gets 48 right. Those figures are no longer unseen.
- We wrote nearly all the questions ourselves, so this does not show that any real exam question was unanswerable. All 16 biology and economics papers we opened had no colour at all. Details: [fixtures/real/UNSEEN.md](fixtures/real/UNSEEN.md).

**1,643 generated figures with known answers, in gray.** Some were used while building the engine.

- Failing questions: 362 of 364 found. The other 2 were called uncertain, and none was called safe.
- Working questions: 1 of 928 was wrongly called broken. It has small circle and triangle markers on thick lines.
- Repairs: 714 of 721 passed. In those, 5,511 values were measured before and after, and none moved beyond the reading tolerance.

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

The times are single live reads, not averages. In the benchmark the small model's median was 3.4 s, with 1,915 tokens in and about 760 out. The code corrects its rough positions against the pixels: on 36 saved replies this raised correct results from 14 to 33 with no extra request. If a reading still cannot be measured, the page asks a stronger model once.

A shared daily budget stops below Google's limit, failing models rest, and one upload can never use more than three requests at a time. The budget count is shared through Vercel's free cache, which has no exact counter, so it is approximate and keeps a margin. When the allowance is used up, the page says so and marking by hand still works. Readings stay in the visitor's browser and are saved for 30 days only if they ask.

## Limits

- The cutoffs are our own choices and have not been tested with students. No teacher has reviewed it yet.
- The colour-blind views simulate complete loss of one cone type. Most people are affected less.
- It reads line graphs, bar charts, pie charts, maps and stacked area charts. Bars below zero are not supported.
- Photos taken in uneven light are refused. AI reading was tested on simulated scans and photos, not real ones.
- A wrong mark can give a wrong result, which is why every position is shown for checking.
- AI reading uses Gemini's free tier. Google may use what is sent and its reviewers may see it, so do not send unreleased papers. It is for people aged 18 or over, and it is switched off in the EEA, the UK and Switzerland, as Google's terms require. It also has a daily limit. Marking by hand sends nothing and works everywhere.

## Run it

You need Node.js 24. There is nothing to install.

```
node build.ts --serve 4173
```

Open http://localhost:4173. To switch on AI reading, copy `.env.example` to `.env` and add a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

Run the tests with `npm test`.

## Where things are

| Folder | Contents |
| --- | --- |
| `src/engine` | Reading pixels, building the second paper, the verdict, the repair |
| `src/app` | The page |
| `src/server` | The AI reader and the one function that serves it |
| `fixtures` | Scripts that draw the test figures, and the results on published papers |
| `test` | Tests, the generated-figure sweep, and the comparison with AI alone |

The app has no runtime dependencies. `node build.ts --vercel` writes the hosted version. The sample figures and their data are ours. Figures from published exam papers are not included.
