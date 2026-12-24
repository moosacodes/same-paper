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

## Added 24 December 2026, after looking at the figures and before running the engine on any of them

The rules above did not say what to do in some cases that turned up. These additions were committed before the first run.

1. Papers and figures printed with no colour at all are counted, and the ones with a key are listed, but they are not
   run: printing them in gray changes nothing.
2. Labels are read in order from the top of the picture. If a labelled place spans several entries, or has no
   mark, the next labelled place with a single answer is used. If the map labels no usable place, the question
   is about the first entry in the key, at its largest patch (found by script) or its topmost clear mark.
3. In a chart, the first labelled position with data is used. Positions where the top two readings are within 3% of the axis
   range are skipped.
4. Where one key mixes fills with lines or symbols, only the entries of the kind asked about are marked.
5. Parts of one figure with their own keys are separate items. Entries told apart only by dashes, patterns
   or symbols, and continuous colour scales, are "not supported".
6. If the exam's own question asks something the engine cannot express, such as counting countries, the adapted question is
   used and this is noted.
