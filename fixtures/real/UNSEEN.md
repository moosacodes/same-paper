# 54 unseen exam figures

Rules: `PROTOCOL.md`. Predictions made before the run: `unseen/PREDICTIONS.md`. Answers read by hand from the colour
page: `unseen-answers.json`. The exam papers belong to AQA, so no image is stored here.

## First run, engine frozen at `53aebae`

| | |
|---|---|
| Keyed colour items found | 57 |
| Not supported (dashes, symbols or icon shapes carry the key) | 3 |
| Run | 54 |
| Refused with a message | 17 |
| Read, colour answer correct | 34 |
| Read, colour answer **wrong** | 3 (d5, f7a, g1b) |

Of the 34 read correctly, printed in gray:

| Verdict | Items |
|---|---|
| Safe | 18 |
| Uncertain | 12 |
| Broken | 4 (b9b, e6, h9, m1c) |

So 16 of 34 could not be relied on in gray. No item judged "works" by eye was called broken, and no item judged
"broken" by eye was called safe.

Repair: 15 of the 34 were fine in colour and unsafe in at least one other condition. The repair fixed 7. It said the other 8 needed
redrawing by hand. It never changed an answer without saying so: one repair (f3b) moved a reading, and it was reported as failed.

**What went wrong**

- **Stacked bars were read as ordinary bars.** The engine took the top of each segment as its value. This gave two
  wrong answers (f7a, g1b), one that was right by luck (b6c), and four refusals. This is the worst fault found, because a wrong
  answer looks like a right one.
- **Key squares that touch each other** could not be read (a3a, a3b, d1, d3a, d3b, f5, h1, i5, l5).
- d5: a speckled coastline was matched to the wrong key colour.
- a11 and f2a: key entries marked too tightly by hand.

**One correction to the test itself.** In the very first attempt nearly every filled figure was refused, because the test
passed the hand-drawn key boxes straight to the engine. The app never does that: it fits each box to the ink first.
The test now takes the same step. The engine and the marks were not changed.

**How common is it?** All 8 biology A-level and economics papers and all 8 biology GCSE papers in the sample contain no
colour at all. The keyed colour figures are all in the 23 geography papers and inserts. The sample is one exam
board, so it says nothing about other boards or about teachers' own worksheets.

Most geography questions here only say "analyse the data in Figure N". So nearly all the questions tested are adapted by the rule in
the protocol, and one is the exam's own. This does not show that any real exam question was unanswerable.
