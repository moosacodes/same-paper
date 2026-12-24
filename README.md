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

- **1,444 figures we generated, in gray:** 11 misses, all reported as "uncertain". No working question was called broken, and no broken one was called safe.
- **Repairs on generated figures:** 459 of 462 passed the retest.
- **Nine figures from published AQA geography papers, positions entered by hand:** none broken, six uncertain, two safe, one unreadable. The engine was improved using these same figures, so this is not an accuracy score for unseen papers. Details are in [fixtures/real/RESULTS.md](fixtures/real/RESULTS.md).
- **AI reading:** on the seven sample questions, the verdict matched the one from our own positions every time. These are clean drawings we made. AI reading has not been scored on scanned or photographed papers.

## Limits

- The cutoffs are our own choices and have not been tested with students.
- The colour-blind views simulate complete loss of one cone type. Most people are affected less.
- It reads line graphs, bar charts, pie charts, maps and stacked area charts. Bars below zero are not supported.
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
| `test` | Tests, the 1,444-figure sweep, and the live AI score |

The app has no runtime dependencies. `node build.ts --vercel` writes the hosted version. The sample figures and their data are ours. Figures from published exam papers are not included.
