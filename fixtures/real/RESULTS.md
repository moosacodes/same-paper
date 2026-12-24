# Real exam figures: results, 24 December 2026

Nine AQA geography figures, captured as compressed screenshots. Key positions were entered by hand.
Three questions are the exam's own (savanna, income, sectors); six were adapted. Predictions are in
`predictions.md`, written first. One label there was corrected afterwards: the demographic
transition figure had been given a question number that was never checked.

| figure | predicted (gray) | first run | after fixes (gray) | red-green (deutan) | repair |
|---|---|---|---|---|---|
| savanna | broken | unreadable | uncertain, 6.2 apart | uncertain, 8.0 apart | works for savanna and tropical forest; Mediterranean fails |
| growth | uncertain | uncertain | uncertain | safe | passed |
| sectors | safe | safe, but with a wrong number | safe, no colour used | safe | not needed |
| dtm | safe | uncertain | safe, no colour used | safe | not needed |
| income | safe or uncertain | uncertain | uncertain | safe | passed |
| hurricane | safe | unreadable | unreadable | unreadable | not run |
| debt | uncertain | uncertain | uncertain | safe | passed |
| regions | uncertain | unreadable | uncertain | safe | passed |
| energy | uncertain | broken (wrong: stacking order is a clue) | uncertain | uncertain | failed: natural gas band too thin |

- **No figure was judged broken.** The cutoff was not moved to change that.
- The first run handled 3 of 9 properly. The engine was then fixed using these same figures, so the
  "after" column shows the faults were fixed. It is not a measure of accuracy on unseen papers.
- After the first run two specs were also changed: the hurricane point was moved onto the line, and
  the energy figure was marked as a stacked area chart.
- Figure 1a (assets and liabilities) was not run: bars below zero are not supported.

Faults found, each now covered by a test in `test/traits.test.ts` using our own drawings:
outlined key entries read as black; dash-only keys given a made-up number; paper read as a pale series;
small dots left unmarked while the key changed; letters redrawn as data; thin bands passed as repaired.

Synthetic figures, rerun afterwards: 1,444 in gray, 11 misses, all of them "uncertain". None safe was
called broken and none broken was called safe. Repairs passed: 459 of 462.
