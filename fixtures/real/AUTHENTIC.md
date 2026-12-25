# Unmodified questions from papers students sat

Most questions in `UNSEEN.md` were written by us about real figures. These five are the exam's own. All are from AQA GCSE
Geography. The figures belong to AQA, so none is stored here; the links open AQA's copies.

| Paper and question | Asks | In gray | Colour-blind views |
|---|---|---|---|
| [8035/2 November 2021](https://filestore.aqa.org.uk/sample-papers-and-mark-schemes/2021/november/AQA-80352-QP-NOV21.PDF), 02.5 | "Using Figure 7, which trading group in South America has the most member countries?" | **Broken**: MERCOSUR and ASEAN are 3.0 apart | **Broken** for deutan: MERCOSUR and Pacific Islands Forum are 4.7 apart, and the cutoff is 5. Uncertain for protan and tritan |
| [8035/1 June 2022](https://filestore.aqa.org.uk/sample-papers-and-mark-schemes/2022/june/AQA-80351-QP-JUN22.PDF), 02.2 | "Name the continent with the largest area of savanna." | Uncertain: tropical forest and savanna are 6.2 apart | Uncertain for protan and deutan, safe for tritan |
| 8035/2 June 2024, 02.2 | Statement D: "South America has no low income countries." | Uncertain: 12.5 apart | Safe |
| 8035/2 June 2022, 02.2 | The primary and secondary difference in 2016 | Safe: the lines have different dashes | Safe |
| 8035/1 November 2020, 01.11 | A temperature increase read from a map key | Safe | Safe |

"Apart" is the CIEDE2000 colour difference. The cutoffs were set before these runs and were not moved. The first row was
measured again at 3 pixels a point, the size the app uses for a PDF. Before that, at a smaller size, deutan was uncertain. The full output is in
`authentic/results.json`, except 01.11, which is `i5` in `unseen-after-fixes.json`.

## The broken one

The [mark scheme](https://filestore.aqa.org.uk/sample-papers-and-mark-schemes/2021/november/AQA-80352-MS-NOV21.PDF) gives one
mark for MERCOSUR. In colour, the map shows it in orange and the key says so. In gray, the same shade appears twice in the
key: once beside MERCOSUR and once beside ASEAN. Exchanging those two entries changes the answer and leaves a sheet that looks
the same.

What this does not show:

- **That a student lost the mark.** Someone who knows that ASEAN is Asian can rule it out. The figure alone cannot.
- **That anyone was given it in gray.** AQA printed it in colour. The gray result is about a black and white copy, such as one
  made for a mock exam.
- **That the tool handles this figure unaided.** It refused the full key, because one entry is striped with the colours of two
  others. The result above leaves that entry out (`authentic/l7-own-nostripe.json`; the refused version is `l7-own.json`).
- **That it counted countries.** It cannot. We asked it which key entry covers Brazil, which is the step that depends on colour.
- **How common this is.** We went looking for closed questions like this one after the unseen test.

**In the app.** Given the whole 40-page question paper as a PDF, the app found this map among 6 colour figures and matched it to
02.5 by itself. We then supplied the key by hand, with the striped entry left out. No AI saw the figure.

The repair kept the answer and made every condition safe, but it could not mark SADC. The tool reports that as a failed repair
and says the figure needs redrawing. The savanna repair is reported as failed for the same reason: one entry, Mediterranean,
could not be marked.

## Has this happened to real students?

Yes, for colour vision deficiency. [Ofqual's report on summer 2022](https://www.gov.uk/government/publications/gcse-as-and-a-level-summer-report-2022/gcse-as-and-a-level-summer-report-2022)
has a section on a map question in an AQA GCSE geography paper that raised concerns about colour-blind students. It records:

- special consideration requests for 35 of about 200,000 students, all approved;
- very few complaints from schools, and none about students who sat the paper;
- a commitment from AQA to review the matter.

The House of Commons Education Committee [listed it among that summer's exam errors](https://committees.parliament.uk/publications/23060/documents/168948/default).

Those figures count requests, not students affected. Neither source names the question, so we do not say it is the savanna one.

We found no official record of a student losing marks because of a black and white copy. That part rests on the measurements.

## Finding a problem is not proving a repair

| | Can the AI do it? | What Same Paper adds |
|---|---|---|
| Notice that two colours clash | Often. A strong model given our gray simulation found 12 of 12 failing test questions | The second paper, so a person can see why |
| Fix the figure | We did not test this | Marks added to the original pixels, with nothing redrawn |
| Show that the fix is safe | An opinion is not a measurement | Reads every value again, repeats the test in four conditions, and fails the repair if one entry is unmarked or one value moves |

On real figures the last step matters most. After the fixes in `UNSEEN.md`, 28 figures needed a repair. 20 passed, with 232
values measured before and after and none moved. The other 8 were reported as needing redrawing by hand.
