# Same Paper against the AI alone and colour checks

All figures here are ours, drawn by `fixtures/sweep.py` with invented data. The right verdict comes from the drawn data, not from the
engine. Measured on 24 December 2026 with Gemini's free tier. The JSON files hold every reply.

## Which questions stop working in gray?

36 figures, 12 that fail and 24 that work, chosen by a hash of their names from a set that was not used for tuning.
Half of the 24 contain two colours that match in gray but do not affect the question.

| Method | Failing questions found | Working questions wrongly accused | No result |
|---|---|---|---|
| **Same Paper, positions read by gemini-3.1-flash-lite** | **12 of 12** | **0 of 24** | 2 |
| Same Paper, positions read by gemini-3.5-flash-lite | 12 of 12 | 0 of 24 | 4 |
| gemini-3.1-flash-lite alone, colour picture | 2 of 12 | 0 of 24 | 0 |
| gemini-3.1-flash-lite alone, colour picture and our gray simulation | 8 of 12 | 0 of 24 | 0 |
| gemini-3.5-flash-lite alone, colour picture | 6 of 12 | 0 of 24 | 0 |
| gemini-3.5-flash-lite alone, colour picture and our gray simulation | 9 of 12 | 1 of 24 | 0 |
| gemini-3.6-flash alone, colour picture and our gray simulation | 12 of 12 | not tested | 0 |
| Colour check: contrast between two key colours under 3:1 | 12 of 12 | 22 of 24 | 0 |
| Colour check: two key colours nearly equal in gray | 12 of 12 | 12 of 24 | 0 |

**How to read this**

- Colour checks find every bad figure, but they accuse half or more of the good questions, because they never read the question.
- Small models alone miss failing questions, and they sound sure. For one chart, the AI said the key order "corresponds to the bar order".
  It does not: the third bar is Ashby, not Dunmore.
- A stronger model **did** find all 12 when it was given our gray simulation. So we do not claim that AI can never do this. We only had
  free requests to test it on the failing figures, so its false alarms are unknown. It allows 20 free requests a day.
- What the AI cannot give is evidence. Same Paper shows the second paper with its different answer, gives the same verdict every
  time, needs no AI once positions are marked, and proves the repair by running the test again.
- In an earlier run on 36 other figures, before the position corrections were written, Same Paper with AI positions found 5 of 12
  and gave no result on 19 of 36. It accused nobody wrongly.

## Worn pictures

24 of the same figures (8 fail, 16 work), degraded by `fixtures/looks.py` and read by gemini-3.1-flash-lite.

| Copy | Failing found | Failing called fine | Working confirmed | Wrongly accused | Unsure or no result |
|---|---|---|---|---|---|
| Heavy JPEG compression | 7 of 8 | 0 | 12 of 16 | 0 | 5 |
| Scan, turned 0.6 degrees, with noise | 8 of 8 | 0 | 11 of 16 | 0 | 5 |
| Photo in uneven light, first run | 4 of 8 | **2** | 12 of 16 | 0 | 6 |
| Photo in uneven light, now | 4 of 8 | 0 | 4 of 16 | 0 | 16 |

The photo run found a real fault: one side of the page was darker, so one ink measured as two shades and two bad questions were
called fine. The engine now measures how the light falls and will not call such a picture fine. The page refuses it before anything is sent to the AI.
These are simulated scans and photos, not real ones.

## Repeat it

```
python fixtures/sweep.py DIR 120 2001        # and seeds 2002 to 2005
node test/alone.ts DIR OUT.json gemini-3.1-flash-lite:low 12
```

`DIR` holds one folder for each seed. The comparison uses 108 free requests.
