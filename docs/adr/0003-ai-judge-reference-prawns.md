# The AI Judge is calibrated with Reference Prawns and a Judging Guide

> Amended by [ADR 0012](./0012-informed-and-adult-verdicts.md): its tone is no longer fixed, and it no longer always judges blind.
> Amended by [ADR 0014](./0014-ai-judge-knows-past-winners.md): it is now told who won past years.

Without guidance, the AI Judge's verdicts didn't reliably agree with what the family values. We have six past years (2020–2025) of prawn photos and videos, each with that year's finishing order. So every AI Verdict now gets two extra inputs. The first is a written **Judging Guide**: visual cues that separated winners from losers, house rules (tail-on is fine), and a score calibration line. The second is one downscaled still of every past **Reference Prawn**, labelled with its year, placing and consensus. We use both because the text alone can't show what "clean" looks like, and full past media (about 250 MB of video) would blow the run's time budget and the free-tier quota.

## Considered Options

- **Judging Guide only**: cheapest, but it can't show the AI what good and bad prawns actually look like.
- **Full past media every run**: richest, but too slow and too large. We send one still per prawn instead (frames picked by hand from the 2024–25 videos).
- **Reference Prawns in a private bucket with a `reference_prawns` table**: rejected as more machinery than needed. The images aren't sensitive and the judges aren't going to go looking for them.

## Consequences

- Images live in a **public** Supabase Storage bucket (`reference-prawns`). The details for each prawn (year, label, placing, field size, consensus %) and the Judging Guide text live in code, so they get review history. No migration is needed. A one-off local script extracts frames, downscales and uploads the images. Next year's prawns are added by re-running it, not through an in-app feature.
- Past scores were rank points (each judge ranks every prawn), summed across judges. The bottom score was 0 in 2020, 2021 and 2024, and 1 in 2022, 2023 and 2025, and bonus judges changed the totals. So raw totals are never compared across years. Only placing within a year and consensus are used, where consensus = (points − judges × min) ÷ (judges × (N − 1)).
- Robo-Prawn may name past years and past prawns in its commentary. This doesn't break blindness, because the AI still never sees peelers or Past Wins, and the host only shares AI commentary after the competition is Closed. Its persona and tone are unchanged.
- Each run sends about 31 extra small images to Gemini inline in the request (no Files API uploads), adding some tokens and a little time.
- Quality is checked with a local backtest that replays each past year on `gemini-3.8-flash`. That year's own Reference Prawns are left out so the AI can't just copy the answer. It compares the old prompt with the new one on winner agreement, how closely the order matches, and how widely the scores spread.
