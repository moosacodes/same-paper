# Unseen exam figures: rules fixed before opening any paper

Written 24 December 2026. The engine is frozen at commit `53aebae` (engine folder `ed61220`). It will not be
changed in response to these figures before the results are written down.

**Papers.** Every AQA question paper and insert found on filestore.aqa.org.uk for these subjects and
sessions, and not opened during development: GCSE Geography (8035), A-level Geography (7037), GCSE
Biology higher tier (8461), A-level Biology paper 1 (7402), A-level Economics paper 1 (7136);
November 2020, November 2021, June 2022 and June 2023. Papers already used in development are left out.

**Figures counted.** Every numbered figure or unnumbered chart, map or diagram with data. Photographs,
Ordnance Survey map extracts, text, tables and drawings without data are left out of the count.

**Figures tested.** Every counted figure where a printed key links two or more entries to marks,
lines, fills or shades. That includes keys already using patterns or grays. A kind of figure the engine does not
support is recorded as "not supported", not dropped.

**The question.** The exam's own question when its answer needs the key. If not, one adapted
question written by this rule: ask about the first key entry the exam question refers to, or if there
is none, ask which entry is found at the first labelled place, or is highest at the first labelled position. The results keep the two kinds
apart.

**Marking.** Positions are entered by hand from the page image. A mark may be corrected only if it
missed the thing it was meant to mark, and every correction after a run is listed.

**Prediction.** Before the engine runs, the gray picture is judged by eye: works, uncertain or broken.
The judge is an AI model (Claude), not a student or a teacher.

**Reported.** All figures, including those the engine cannot read, those judged wrongly and those the
repair does not fix. No cutoff moves.
