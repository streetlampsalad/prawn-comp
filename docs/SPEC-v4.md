# Prawn Peeling Judging — Spec (v4): AI Judge Calibration

Builds on [SPEC-v3.md](./SPEC-v3.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0002](./adr/0002-gemini-ai-judge.md) (AI Judge on Gemini), [ADR 0003](./adr/0003-ai-judge-reference-prawns.md) (Reference Prawns and Judging Guide). Where this spec contradicts v3, this spec wins.

## Problem Statement

The **Host** likes Judge Robo-Prawn's cheeky, kind commentary, but its scoring doesn't reliably match what the family actually values. The **AI Judge** gets only the **Rules**, the **Criteria** and the current **Media**. It has never seen what a winning prawn looks like next to a losing one, so its **Scores** tend to bunch together and its **Top Pick** often disagrees with the human **Ranking**.

The Host has six years (2020–2025) of past prawn Media, each with that year's points. Photos were used in 2020–2023, short videos in 2024–2025, and each file is named after its **Prawn Label**. Nothing in the app uses this history.

The past points can't be compared directly across years. Each judge ranked every prawn and handed out rank points, with the bottom prawn getting 0 in some years and 1 in others. **Bonus Judges** in some years also changed the totals.

## Solution

1. Every past prawn becomes a **Reference Prawn**: one downscaled still image, labelled with its year, its placing in that year ("1st of 6") and how strongly the judges agreed (consensus %). For 2024–2025, the clearest frame of each video is chosen by hand.
2. A written **Judging Guide**, drafted from the Reference Prawns and reviewed by the Host, tells the AI Judge what separated winners from losers. It also covers the family's house rules (tail-on is fine) and how to spread Scores across 1–10.
3. Every **AI Verdict** run gets the Judging Guide and all Reference Prawns as well as the current competition. Robo-Prawn's persona, tone and output format are unchanged. It may now mention past years in its comments and overall commentary.
4. The Reference Prawn images live in a public Supabase Storage bucket. Their details and the Judging Guide text live in code. A one-off local script prepares and uploads the images, and the Host re-runs it to add a new year.
5. A local backtest script replays each past year through the AI Judge. It shows whether the new calibration agrees with the human results better than the old prompt did.

## User Stories

### Calibration inputs

1. As a Host, I want the AI Judge to see examples of past winning and losing prawns, so that it knows what "good" looks like in our family's eyes.
2. As a Host, I want every past prawn from 2020–2025 used as a Reference Prawn, not just the best and worst, so that the AI Judge learns the in-between grades too.
3. As a Host, I want each Reference Prawn labelled with its year and its placing within that year, so that the AI Judge understands how it compared with the others in its year.
4. As a Host, I want each Reference Prawn to show how strongly the judges agreed (consensus %), so that the AI Judge can tell a unanimous winner from a narrow one.
5. As a Host, I want past points never compared directly across years, so that changes in scoring method and judge numbers don't mislead the AI Judge.
6. As a Host, I want the 2024 and 2025 video prawns turned into single still images, so that the AI Judge can study them without slowing the run down.
7. As a Host, I want the still picked from each video to be the clearest view of the whole prawn, so that the reference shows what the human judges were judging.
8. As a Host, I want a written Judging Guide that explains what separated winners from losers, so that the AI Judge has rules of thumb as well as examples.
9. As a Host, I want the Judging Guide to record that keeping the tail fan on is fine, so that the AI Judge doesn't mark down a style our family accepts.
10. As a Host, I want the Judging Guide to describe visual cues (clean, intact, de-veined, presentation) rather than scores for specific Criteria, so that it still works when I edit the Criteria in a future year.
11. As a Host, I want the Judging Guide to include a score calibration line (e.g. a prawn like a typical winner earns 9–10; a typical last place earns 1–3), so that the AI Judge uses the full 1–10 range.
12. As a Host, I want to review and edit the Judging Guide draft before it is used, so that it reflects my family's real standards and not a guess.
13. As a Host, I want the Judging Guide hidden from human Judges, so that their judging stays exactly as it was.

### AI Verdict behaviour

14. As a Host, I want every new AI Verdict to use the Judging Guide and Reference Prawns automatically, so that I don't have to switch anything on.
15. As a Host, I want the AI Judge to clearly understand that Reference Prawns are not part of the current competition, so that it never scores or picks one.
16. As a Host, I want Reference Prawns named in a way that can't be mixed up with this year's Prawn Labels (e.g. "Reference 2020-C" vs "Prawn C"), so that the AI Judge doesn't confuse last year's C with this year's C.
17. As a Host, I want Robo-Prawn's persona and tone (cheeky, warm, enthusiastic, always kind) unchanged, so that the commentary is still fun to read out.
18. As a Host, I want Robo-Prawn allowed to mention past years and past Reference Prawns in its comments and overall commentary (e.g. "the tidiest tail since 2023!"), so that the commentary gets more personal and fun.
19. As a Host, I want the AI Verdict output (scores, comments, top pick, overall commentary) to keep exactly the same shape, so that results, scorecards and the Reveal keep working unchanged.
20. As a Host, I want the AI Judge still never to receive peeler names, nominators or Past Wins, so that its verdict stays blind to who peeled the current prawns.
21. As a Host, I want an AI Verdict to still finish if a Reference Prawn image can't be fetched, so that a storage blip doesn't ruin a run. It goes ahead with the Judging Guide and whatever references did load.
22. As a Host, I want the extra reference material to fit within the existing run time budget, so that calibrated runs don't time out more often than before.
23. As a Host, I want each AI Verdict to keep recording which model was used, so that I can still compare verdicts from different models.

### Reference Prawn storage and seeding

24. As a Host, I want the Reference Prawn images kept in Supabase, not fetched from the code repository during a run, so that judging relies only on the app's own storage.
25. As a Host, I want the storage kept as simple as possible (a public bucket, no access rules, no new table), so that there's little to maintain. Nobody is going to go looking for the images.
26. As a Host, I want each Reference Prawn's details (year, label, raw points, bottom score, judge count, image filename) kept in one short list in the code, so that I can see and review the history in one place.
27. As a Host, I want placing and consensus % worked out from the raw points, not typed in by hand, so that a typo can't quietly skew the calibration.
28. As a Host, I want a one-off local script that takes my year folders, extracts video frames, downscales the images and uploads them to the bucket, so that setting up the references is one command.
29. As a Host, I want to choose the video frame myself (or confirm the script's pick), so that a blurry or half-in-shot frame doesn't become the reference.
30. As a Host, I want to re-run the same script with a 2026 folder after this year's competition closes, so that the references grow each year without a new app feature.
31. As a Host, I want re-running the script to replace images with the same name instead of failing, so that I can fix a bad frame by running it again.

### Backtest

32. As a Host, I want a local backtest script that replays each past year (2020–2025) through the AI Judge, so that I can see whether calibration actually improves agreement with the human results.
33. As a Host, I want the backtest to leave out the tested year's own Reference Prawns, so that the AI Judge can't just copy the known answer.
34. As a Host, I want the backtest to compare the old prompt (no Judging Guide or references) with the new one on the same model, so that I can see the difference calibration makes.
35. As a Host, I want the backtest to use `gemini-3.8-flash` by default, with an option to pick another model, so that it matches the model that actually works on my key.
36. As a Host, I want the backtest to use the Starter Set Criteria and Rules, so that each replayed year is judged the way a new competition would be.
37. As a Host, I want the backtest to report, per year and overall, whether the AI's top pick matched the human winner, how closely its order matched the human order, and how widely it spread its scores, so that I can judge quality at a glance.
38. As a Host, I want the backtest to print each year's comments too, so that I can check that the persona and tone survived the calibration.
39. As a Host, I want the backtest to run from my own machine against my local year folders, so that it never touches the live competition or creates real AI Verdicts.

## Implementation Decisions

### Historical scoring reconstruction

- Each judge ranked every prawn. Rank points ran from the bottom score to the bottom score + N − 1, where N is the number of prawns that year. A prawn's points are the sum over all judges.
- Scoring scheme per year, worked out from the totals and confirmed with the Host:

| Year | Prawns (N) | Bottom score | Judges |
|---|---|---|---|
| 2020 | 6 | 0 | 7 |
| 2021 | 5 | 0 | 5 |
| 2022 | 4 | 1 | 6 |
| 2023 | 5 | 1 | 5 |
| 2024 | 5 | 0 | 5 |
| 2025 | 6 | 1 | 6 |

- **Placing** = position within the year by points, descending ("1st of 6"). No ties exist in the current data. If a future year has a tie, the tied prawns share the higher placing.
- **Consensus %** = (points − judges × bottom score) ÷ (judges × (N − 1)), rounded to a whole percent. 100% means every judge ranked the prawn first; 0% means every judge ranked it last.
- Raw points are never shown to the AI Judge. Only placing, field size and consensus %.

### Reference Prawn details (in code)

- A single list in the code holds, for each Reference Prawn: year, Prawn Label, raw points, and the image filename in the bucket. A per-year record holds N, the bottom score and the judge count.
- A pure domain function turns this list into derived Reference Prawns (year, label, placing, field size, consensus %, image filename). It optionally takes a year to leave out (used by the backtest).
- The list lives with the other AI Judge code and is server-only.

### Judging Guide (in code)

- A server-only text constant, a few hundred words, written in plain English for the model.
- Content: visual cues seen in high-placed vs low-placed Reference Prawns (shell or leg remnants, tears and missing chunks, vein visibility, overall shape and presentation); house rules (tail fan on is fine, no penalty); and a score calibration line tying "like a typical winner" and "like a typical last place" to score bands.
- It is written independently of the current Criteria. It describes what to look for, and the AI Judge applies it to whatever Criteria the competition has.
- The first draft comes from studying all 31 Reference Prawns. The Host reviews and edits it before the AI Judge change ships.

### Storage

- New **public** Supabase Storage bucket `reference-prawns`. No access policies, no table, no migration beyond creating the bucket (creating it through the seed script or the dashboard is fine).
- Object names: `{year}-{label}.jpg` (e.g. `2020-C.jpg`).
- Images are JPEGs downscaled to about 768 px on the long edge (aiming for about 80–120 KB each), so all ~31 together stay well within Gemini's inline request size limit.

### Seed script (local, one-off)

- Input: one or more year folders laid out like the Host's downloads (a media file per Prawn Label plus `scores.txt` with lines like `A. 10`), and the target Supabase project via local env (service role key, never committed).
- For photos: downscale and re-encode. For videos: extract candidate frames with ffmpeg, write them to a local preview folder, and use either a Host-specified timestamp per prawn or a default (e.g. the middle frame). The Host confirms or overrides the frame before upload.
- Uploads with overwrite (upsert) so re-running replaces images.
- Prints a summary of each year's points as parsed so the Host can copy them into the code list. Optionally it also prints a draft list entry. The script does not edit code itself.

### AI Verdict prompt changes

- The system instruction keeps every existing rule and persona line word for word. It gains a short paragraph:
  - A Judging Guide and Reference Prawns from past years are provided to calibrate scoring.
  - Reference Prawns are not in this competition and must never be scored or chosen as top pick.
  - Robo-Prawn may mention past years and Reference Prawns in comments and commentary.
- The input order becomes:
  1. Competition Rules and Criteria (unchanged).
  2. Judging Guide.
  3. Reference Prawns block, grouped by year in ascending order. Each reference is one text line ("Reference 2020-C — placed 1st of 6, 86% judge consensus") followed by its image.
  4. A clear divider ("END OF REFERENCE PRAWNS — now judge THIS competition").
  5. Current prawns (unchanged).
  6. The closing instruction (unchanged apart from a reminder that only the current Prawn Labels are scored).
- Reference images are sent as **inline base64 image data** in the Interactions request, not uploaded through the Gemini Files API. That avoids ~31 extra upload round trips and file clean-up. They are fetched from the public bucket URL at run time.
- The response schema is unchanged. The Prawn Label enum already restricts scores and the top pick to current prawns, which enforces story 15 structurally.
- A failed fetch of a single reference image is skipped, not fatal (story 21). If the whole bucket is unreachable, the run goes ahead with the Judging Guide only.
- Building the prompt content is pulled out into a **pure function**. It takes the Rules, Criteria, current prawns (with their already-prepared media parts), the derived Reference Prawns (with their prepared image parts) and the Judging Guide, and returns the ordered input parts and the system instruction. The verdict job and the backtest both call it, so they always send the same prompt.

### Backtest script (local)

- Inputs: the local year folders, model id (default `gemini-3.8-flash`), and the mode (old prompt, new prompt, or both).
- For each year Y: the current prawns are Y's media. 2020–2023 photos are sent as images. For 2024–2025 the **original videos** are sent, matching what a real competition would send. Reference Prawns are all years except Y. Criteria and Rules are the Starter Set.
- It calls Gemini directly using the same pure prompt builder and response schema as the live job, and validates with the existing verdict parser. It writes nothing to Supabase.
- Metrics per year:
  - winner match (yes/no);
  - rank agreement between the AI's order (by weighted AI Judge Total) and the human order (Spearman's ρ);
  - score spread (standard deviation of the AI's per-prawn totals, and the min–max range used).
- It also reports overall averages and prints every comment and overall commentary.
- Output is a console table plus a markdown report saved locally, so old vs new runs can be compared.

## Testing Decisions

- Good tests check external behaviour through the highest available seam: given these inputs, this is the output. They don't check internal helpers or exact prompt wording beyond what's contractual.
- **Seam 1: historical scoring (pure domain).** Given the per-year scheme and raw points, check placings, field sizes and consensus % for every year in the table above. Include the edge cases: a 100% unanimous winner (2024-D, 2025-A), a 0% unanimous last (2025-D), a tie sharing the higher placing, and leaving out a year.
- **Seam 2: prompt builder (pure).** Given small fixture inputs, check that:
  - the system instruction still contains every original persona and rule line;
  - the Judging Guide appears before the references;
  - references are grouped by year with the "Reference YYYY-L" naming and their placing and consensus text;
  - the divider separates references from current prawns;
  - current prawns keep their existing order and naming;
  - a reference with no image part is left out cleanly;
  - with no references, the prompt still builds with just the Judging Guide.
- Prior art: the existing pure domain tests (competition domain tests, Gemini error classification tests) using Vitest.
- The verdict job's network calls, the seed script and the backtest script are not unit tested. The backtest *is* the quality check for the calibration, and it runs by hand.

## Out of Scope

- Any change to how human Judges score, what they see, or the Rules they read.
- In-app management of Reference Prawns or the Judging Guide (upload, edit, "promote this competition to reference"). New years are added by re-running the seed script.
- Automatically turning closed app-era competitions (which store 1–10 Criterion Scores, not rank points) into Reference Prawns.
- Sending full reference videos or more than one still per Reference Prawn.
- Changing Robo-Prawn's persona, tone, output format or the AI Verdict schema.
- Private storage or access rules for Reference Prawn images.
- Automatic model selection or a different default model in the app's picker.

## Further Notes

### Derived Reference Prawn table (from the Host's score files)

| Year | 1st | 2nd | 3rd | 4th | 5th | 6th |
|---|---|---|---|---|---|---|
| 2020 | C (86%) | E (77%) | B (71%) | D (34%) | A (29%) | F (3%) |
| 2021 | E (80%) | B (75%) | A (45%) | D (30%) | C (20%) | — |
| 2022 | B (72%) | C (67%) | A (56%) | D (6%) | — | — |
| 2023 | C (80%) | E (65%) | D (50%) | A (35%) | B (20%) | — |
| 2024 | D (100%) | B (50%) | A (45%) | C (35%) | E (20%) | — |
| 2025 | A (100%) | C (67%) | B (57%) | E (47%) | F (30%) | D (0%) |

### Observations so far

- 2020-C (the winner) kept its tail fan on and is intact and clean. 2020-F (last, 3%) is torn and shredded with flesh hanging off. The "F" on its plate label reads like a "4". Labels on the plates are handwritten and may be hard to read, so the code list, not the image, is the source of truth for each label.
- Only `gemini-3.8-flash` has produced a successful AI Verdict on the Host's key so far. `gemini-4-argon` failed twice and `gemini-3.5-flash` failed once.

### Suggested build order

1. Seed script and frame picks. Upload the Reference Prawns.
2. Reference Prawn details list and the historical scoring domain function, with tests.
3. Judging Guide draft, then Host review.
4. Pure prompt builder, with tests. Wire it into the verdict job.
5. Backtest script. Run old vs new and share the report with the Host.
