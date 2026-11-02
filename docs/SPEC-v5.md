# Prawn Peeling Judging — Spec (v5): The Reveal

> Amended by [SPEC-v6.md](./SPEC-v6.md) (hidden letters, single podium unmask, Portraits, Location, Moments) and [ADR 0005](./adr/0005-peeler-likenesses-and-moment-photos.md).

Builds on [SPEC-v4.md](./SPEC-v4.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0002](./adr/0002-gemini-ai-judge.md) (Gemini), [ADR 0003](./adr/0003-ai-judge-reference-prawns.md) (Reference Prawns), [ADR 0004](./adr/0004-reveal-web-with-podium-clips.md) (Reveal as a web presentation with Podium Clips). Where this spec contradicts earlier specs, this spec wins. In particular:

- **Past Wins** are now shown in the Reveal. This reverses the SPEC-v3 out-of-scope item. They are still never shown to Judges or sent to the AI Judge.
- The **Ranking** gains a final tie-breaker, the **Host Tie-break**, which settles any **Shared Place**. This extends the SPEC.md tie-break rule.

## Problem Statement

Once the competition is **Closed**, the **Host** wants to announce the results to the family, gathered around the lounge-room TV. Right now the only way to see results is the Host's "Show Results" table. It's built for the Host's phone, gives away the whole order at once, and has none of the drama, humour or history that makes the announcement fun.

The app already holds everything a great show needs: the Ranking, Final Scores, each judge's Judge Totals and named comments, Judge Robo-Prawn's commentary, the prawns' photos and videos, disqualified prawns, Past Wins and six years of Reference Prawns. None of it can be presented.

## Solution

A full-screen **Reveal** that the Host creates with one button once the competition is Closed, then plays on the TV from a laptop (HDMI preferred, Chrome tab-cast as a fallback).

1. **Create Reveal** works only on a Closed competition with no Shared Place left. It generates, in the background:
   - a PG family-roast **Reveal Script**, written by Gemini from the judges' comments, scores, Robo-Prawn's commentary and Past Wins;
   - an announcer voice for every script line (Gemini text-to-speech);
   - a **Podium Clip** for each of 3rd, 2nd and 1st (Gemini Omni Flash), starring the actual prawn with its Peeler's name on screen.
2. The Host can preview everything, edit any line, hide any judge comment, and regenerate any single line, voice or clip.
3. The Reveal runs in this order: **Intro** → **Hall of Fame** → **Hall of Shame** (if there are disqualified prawns) → **Countdown** from last place up to 4th → **Podium** (3rd, 2nd, 1st) → **Finale**. The Host advances each beat with the keyboard or a presenter clicker.
4. If anything changes the Ranking after creation, the Reveal is flagged out of date and only the affected parts need regenerating.
5. After the Finale, the Host can record the winner as this year's Past Win with one tap.

## User Stories

### Settling ties

1. As a Host, I want the Ranking to keep using Final Score, then Top Pick count, as it does now, so that existing results don't change.
2. As a Host, I want to set the order of prawns that are still tied after Top Picks (a **Host Tie-break**), so that every place has exactly one prawn before the Reveal.
3. As a Host, I want to set a Host Tie-break however I decided it in real life (a coin toss, a peel-off), so that the app doesn't force one method.
4. As a Host, I want Host Tie-breaks available for any Shared Place, not just the podium, so that the whole countdown has a defined order.
5. As a Host, I want to change or clear a Host Tie-break, so that I can fix a mistake.
6. As a Host, I want the results table to show which places were settled by a Host Tie-break, so that I remember it happened.
7. As a Host, I want "Create Reveal" blocked, with a clear message, while any Shared Place remains unsettled, so that I can't create a Reveal with an ambiguous order.
8. As a Host, I want a place settled by a Host Tie-break to get a dramatic "decided by tie-break!" moment in the Reveal, so that the close call becomes part of the fun.

### Creating the Reveal

9. As a Host, I want a "Create Reveal" button on a Closed competition, so that I decide when generation starts.
10. As a Host, I want closing a competition not to start generation by itself, so that I can sort out disqualifications, exclusions and tie-breaks first.
11. As a Host, I want "Create Reveal" unavailable during Setup and Judging, so that nothing is generated from unfinished results.
12. As a Host, I want generation to run in the background with a progress indicator (script, voices, each Podium Clip), so that I know what's done and what's still working.
13. As a Host, I want generation to keep going if I close my phone or the page, so that I don't have to babysit it.
14. As a Host, I want each competition to have at most one Reveal, so that there's no confusion about which one to play.
15. As a Host, I want to regenerate the whole Reveal, with a confirmation step, so that I can start over if I don't like it.

### Reveal Script

16. As a Host, I want Gemini to write a Reveal Script covering every segment and every place, so that the announcer always has something funny to say.
17. As a Host, I want the script to be a PG family roast: it roasts the prawns and the peeling, never the person, so that nobody's night is ruined.
18. As a Host, I want the script to draw on the judges' actual comments, scores, Robo-Prawn's commentary and Past Wins, so that the jokes feel personal to this year.
19. As a Host, I want a teaser line before each prawn appears that doesn't give away the Peeler, so that the room can guess.
20. As a Host, I want the script to gently tease past champions using their Past Wins (e.g. "dethroned?", "back-to-back?"), so that history adds to the drama.
21. As a Host, I want the script to play on nominated judges' choices (e.g. "did your own judge betray you?"), so that the judge roll call pays off later.
22. As a Host, I want the script never to reveal a place before its beat, so that suspense holds.
23. As a Host, I want to edit any script line, so that I can fix facts or add in-jokes.
24. As a Host, I want to regenerate a single script line, so that I can reroll a dud joke without touching the rest.

### Announcer voice and sound

25. As a Host, I want every script line read out by an AI announcer voice, so that I can watch the room instead of reading.
26. As a Host, I want a line's voice regenerated automatically when I edit or reroll that line, so that what's heard always matches what's written.
27. As a Host, I want bundled sound effects (drumroll, airhorn, sad trombone, applause) on key beats, so that the show has energy.
28. As a Host, I want a mute toggle for voice and effects, so that I can narrate myself if I prefer.
29. As a Host, I want a beat to still work if its voice failed to generate (it shows the line as text), so that a voice error never blocks the show.

### Podium Clips

30. As a Host, I want a Podium Clip for each of 3rd, 2nd and 1st, so that the top three get a big, cinematic unmask.
31. As a Host, I want each Podium Clip to star the actual prawn (generated from its photo), so that it's clearly about *their* prawn.
32. As a Host, I want the Peeler's name shown as on-screen text in the clip, so that the clip itself does the unmask.
33. As a Host, I want no photos of people stored or sent to the AI, so that family faces stay private.
34. As a Host, I want 1st place to get the longest, grandest clip, so that the build-up peaks at the winner.
35. As a Host, I want the podium to shrink when there are few prawns (2–3 prawns: clips for the top 2 only; 1 prawn: one clip), so that the countdown still makes sense.
36. As a Host, I want to regenerate a single Podium Clip, so that one bad clip doesn't mean redoing everything.
37. As a Host, I want a failed or missing Podium Clip to fall back to the standard web animation for that place, with a warning in preview, so that the Reveal can always be played.

### Show content

38. As a Host, I want the Intro to show the competition name, Welcome Banner, number of prawns and a roll call of judges, each with who nominated them (or "Bonus Judge"), so that everyone knows who's who.
39. As a Host, I want the Hall of Fame to list past champions by year from Past Wins, so that the family's history gets celebrated.
40. As a Host, I want each Hall of Fame year paired with that year's 1st-place Reference Prawn photo where one exists, so that you can see the winning prawn, not just the name.
41. As a Host, I want the Hall of Fame and any Past Win flair to leave out the current competition's year, so that recording tonight's winner early doesn't spoil the result.
42. As a Host, I want a Hall of Shame featuring disqualified prawns before the countdown, skipped if there are none, so that disqualifications get a laugh rather than an awkward silence.
43. As a Host, I want the countdown to go from last place up to 4th, then the podium from 3rd up to 1st, so that it builds to the winner.
44. As a Host, I want each place to go through these beats: teaser → prawn photo/video → judges' named comments one at a time → Robo-Prawn's comment → scores → unmask the Peeler with any Past Win flair, so that every place gets its moment.
45. As a Host, I want judge comments shown with the judge's name, so that judges own their blind verdicts.
46. As a Host, I want to hide any individual judge comment from the Reveal, so that anything too harsh stays out.
47. As a Host, I want each counted judge's Judge Total to pop up like Olympic scorecards, then the Final Score to count up, so that the scores feel dramatic.
48. As a Host, I want the per-criterion breakdown left out, so that the TV isn't cluttered.
49. As a Host, I want Robo-Prawn's comment shown as a separate "robot commentator", labelled as not counting unless "Count in results" is on, so that its role stays clear.
50. As a Host, I want Robo-Prawn's beats skipped when there is no active AI Verdict, so that the Reveal works without the AI Judge.
51. As a Host, I want comments and totals from Excluded Scorecards left out, so that the Reveal matches the official Ranking.
52. As a Host, I want podium places to follow the same beats, with the Podium Clip as the unmask followed by a name card with Past Win flair, so that the podium feels consistent but bigger.
53. As a Host, I want a Finale with the full final Ranking and confetti, so that the night ends on a high.

### Playing the Reveal

54. As a Host, I want the Reveal to be full screen and designed for a 16:9 1080p TV, so that it looks right over HDMI or a cast tab.
55. As a Host, I want → / Space / clicker to advance a beat, ← to go back, and F to toggle full screen, so that I can run it from the couch.
56. As a Host, I want the Reveal to show no Host app chrome, so that the TV shows only the show.
57. As a Host, I want the Reveal to be visible only when I'm signed in, so that nobody can open it early.
58. As a Host, I want media and clips preloaded before the show starts, so that nothing buffers mid-reveal.
59. As a Host, I want to start the Reveal from any segment, so that I can recover if the laptop goes to sleep.
60. As a Host, I want a preview mode for checking each segment, clip and line, so that I can quality-check it before the night.
61. As a Host, I want the Reveal in Comfortaa like the rest of the app, so that it looks consistent (SPEC-v3 story 20).

### Keeping it accurate

62. As a Host, I want the Reveal marked "out of date" when the Ranking, counted scorecards, disqualifications, Host Tie-breaks, hidden comments or the active AI Verdict change after it was created, so that I never play a stale Reveal.
63. As a Host, I want to see which parts are out of date and regenerate only those, so that I don't pay for and wait on everything again.
64. As a Host, I want a warning before playing an out-of-date Reveal, so that I can still go ahead if I choose.

### After the show

65. As a Host, I want a "Record [winner] as [year] champion" button after the Finale and on the competition page, so that I can add tonight's Past Win in one tap.
66. As a Host, I want that button to follow the existing Past Win rules (one winner per year, a clear message if the year is taken), so that the record stays consistent.
67. As a Judge, I must still never see Past Wins, the Reveal or any of its content, so that judging stays blind.

## Implementation Decisions

### Ranking and Host Tie-break

- New nullable integer `tiebreak_position` on prawns. It's only meaningful within a group of prawns tied on both Final Score and Top Pick count. Lower comes first.
- The results calculation sorts by Final Score desc, Top Pick count desc, then `tiebreak_position` asc (nulls last), then label. A tied group is a **Shared Place** (today's `sharedPlace`) unless every prawn in the group has a distinct `tiebreak_position`, in which case each gets its own place and is marked `settledByTiebreak`.
- `RankedPrawnRow` gains `settledByTiebreak: boolean`. The summary gains `hasUnsettledSharedPlace: boolean`.
- The Host sets the order for a Shared Place in the results UI (reorder within the group) through a host server action. This is allowed when the competition is Closed. A stored position that no longer belongs to a tied group (because scores changed) is ignored, not deleted.

### Reveal plan (pure domain)

- A pure function builds the **Reveal plan** from the results summary, competition, judges (names, nominators, bonus flag, excluded flag), comments (plus hidden flags), the active AI Verdict and whether it counts, disqualified prawns, Past Wins with peeler names, and the derived Reference Prawns. It returns an ordered list of segments and beats.
  - Segments: `intro`, `hallOfFame`, `hallOfShame` (omitted if empty), `countdown` (one entry per place, last → 4th), `podium` (3rd → 1st, shrunk for small fields), `finale`.
  - Each place's beats: `teaser`, `media`, `judgeComment` × n (counted, non-hidden, in a stable order), `roboComment` (only if an AI Verdict is active), `scores`, `unmask` (on the podium this is the clip, then a `nameCard`).
  - Hall of Fame: Past Wins excluding the competition's own year, ascending by year, each paired with that year's 1st-place Reference Prawn image if one exists.
  - Past Win flair for a Peeler (count, most recent year, "defending champion") is computed excluding the current year.
  - Each beat carries a stable key (e.g. `place-3/teaser`), which script lines, voices and clips attach to.
- Podium size: ≥4 prawns → 3, 2–3 prawns → 2, 1 prawn → 1.
- The plan also produces a **fingerprint**: a stable hash of everything that affects content (ordered prawn ids, Final Scores, counted judges, visible comments, active AI Verdict id, tie-break flags, Past Wins used). The fingerprint is stored on the Reveal and compared on load to detect staleness. The fingerprint for each beat drives partial regeneration.

### Schema (new migration)

- `reveals`: id, competition_id (unique), status (`generating` | `ready` | `failed`), plan_fingerprint, created_at, updated_at.
- `reveal_lines`: id, reveal_id, beat_key, text, edited_by_host (bool), source_fingerprint, audio_path (nullable), audio_status (`pending` | `ready` | `failed`), audio_error. Unique (reveal_id, beat_key).
- `reveal_clips`: id, reveal_id, place, prawn_id, target_seconds, status (`pending` | `generating` | `ready` | `failed`), gemini_interaction_id, storage_path, error fields like `ai_verdicts` (raw error columns, consistent with SPEC-v3), source_fingerprint.
- `prawn_comments` gains `hidden_in_reveal boolean default false`.
- `prawns` gains `tiebreak_position integer null`.
- Generated audio and clips go in a new **private** bucket `reveal-media`, served through signed URLs like prawn media. All new tables use RLS `is_host()` and join the realtime publication, so the progress UI updates live, like the AI Verdict.

### Generation pipeline

- "Create Reveal" is a host server action. It checks the competition is Closed and `hasUnsettledSharedPlace` is false, builds the plan, upserts the Reveal, and schedules background work with `after()`, following the AI Verdict job pattern.
- Steps, each resumable and idempotent so a timeout or retry picks up where it left off:
  1. **Script**: one Gemini text call (Interactions API, structured output) that returns a line for every beat key that needs one. The system instruction sets the PG family-roast tone, says to roast prawns not people, never reveal places early, and use only the supplied facts. Lines edited by the Host are never overwritten unless the Host asks.
  2. **Voices**: one Gemini TTS call per line, saved as audio to `reveal-media`. Runs with limited concurrency.
  3. **Podium Clips**: one Gemini Omni Flash (`gemini-omni-1.1-flash`) generation per podium place at 16:9 1080p. The prawn's first photo is the reference image (for video-only prawns, a still frame chosen by the Host or the first frame). Default target lengths: 3rd 10 s, 2nd 20 s, 1st 30 s (40 s max), reached by chaining 10 s extensions with `previous_interaction_id`. The interaction id is stored so polling can resume. The finished video is downloaded into `reveal-media`.
- Clip prompts are built by a pure function: the prawn as the hero, the Peeler's name as exact on-screen text, place-appropriate energy (3rd: plucky; 1st: triumphant), audio direction, no people's faces, no dialogue unless scripted.
- The existing Gemini error classification and retry with backoff (SPEC-v3) are reused for every call. Model ids for text and TTS come from the live models list, with sensible defaults. The model used is recorded on each line and clip.
- Regenerate a single line, voice or clip: host server actions that reset that row and schedule just that step. "Regenerate out-of-date parts" resets every row whose source fingerprint no longer matches.

### Reveal player

- A new full-screen host-only route outside the host layout shell (no `max-w-2xl` header), still protected by the existing host check in the proxy and the page. It loads the stored plan, lines, signed URLs and clips, and plays beats client-side.
- Animations use CSS and the View Transitions API, with a small animation library added only if needed. Sound effects are bundled as static royalty-free (CC0) files. Confetti is client-side.
- Keyboard: → / Space / PageDown advance (presenter clickers send these), ← / PageUp go back, F toggles full screen, M mutes. A segment jump menu is hidden behind a key (e.g. G).
- Before the Intro it preloads all images, prawn media, clips and audio, and shows a "Ready" screen.
- Preview mode is the same player with a side panel per beat: edit the line, regenerate the line, voice or clip, hide a comment, and see warnings (failed clip → fallback, failed voice → text only, stale).

### Past Win recording

- "Record [winner] as [year] champion" calls the existing add-Past-Win action with the 1st-place Peeler and the competition year, and reuses its validation and duplicate message. It's never automatic (SPEC-v3 story 41 still stands).

## Testing Decisions

- Good tests check external behaviour through the highest seam: given inputs, assert outputs. Don't test internal helpers, exact prompt wording, or animation details.
- **Seam 1: results calculation (existing).** Extend the competition domain tests: a tie settled by `tiebreak_position` gets distinct places and `settledByTiebreak`; a partially set or duplicate tie-break stays shared; a stale position outside a tied group is ignored; `hasUnsettledSharedPlace` is correct; existing behaviour is unchanged when no tie-breaks are set.
- **Seam 2: Reveal plan builder (new, pure).** Given fixture results and data, assert the segment and beat order. Cases: last → 4th countdown then 3rd → 1st podium; podium shrinks for 1–3 prawns; Hall of Shame omitted with no disqualified prawns; Excluded Scorecard comments and totals absent; hidden comments absent; Robo-Prawn beats only with an active verdict, plus the "not counted" flag; Hall of Fame and flair exclude the current year; Reference Prawn pairing present or absent by year; tie-break flag carried to the place; the fingerprint changes when (and only when) content-affecting inputs change.
- **Seam 3: prompt builders (new, pure).** The script prompt includes every beat key that needs a line and only the supplied facts. The clip prompt includes the exact Peeler name text and the place, and no people references.
- Prior art: the existing Vitest domain tests (competition domain, Gemini calibration and errors).
- Not unit tested: Gemini network calls, the background pipeline, and the player UI. These are checked by a manual end-to-end run on a test competition.

## Out of Scope

- One full AI-generated video of the whole Reveal, or Google Slides output (ADR 0004).
- Photos of Peelers or any people as AI inputs.
- A phone remote or second-screen control.
- Automatically recording a Past Win (still Host-only, now one tap).
- Showing Past Wins, the Reveal or its content to Judges or the AI Judge.
- Per-criterion score breakdowns in the Reveal.
- Generating the Reveal automatically when a competition closes.
- Public or shareable Reveal links, and downloading the Reveal as a video file.
- AI-generated background music (bundled sound effects only).

## Further Notes

- **Model limits (Gemini API docs, Nov 2026):** Omni 1.1 Flash makes 3–10 s per generation and extends in 10 s steps to 40 s total, at 360p/720p/1080p/4K, 16:9 or 9:16, with generated audio. The Veo 3.1 preview was shut down on 22 Oct 2026. Each generation can take several minutes.
- **Cost and tier:** video and TTS generation may need a paid Gemini tier, unlike the free-tier AI Judge (ADR 0002). Check access on the Host's key before building. The Podium Clip fallback (story 37) covers the case where video isn't available.
- **Regional note:** Omni's restrictions on uploading video for edits apply in the EEA, Switzerland, the UK and some US states. Podium Clips only use image references and multi-turn extension, so the Host's region (Australia) isn't affected.
- **Suggested build order:**
  1. Host Tie-break (schema, domain, results UI), with tests.
  2. Reveal plan builder and fingerprint, with tests.
  3. Reveal player with web animations only (no AI): Intro, Halls, Countdown, Podium fallback, Finale.
  4. Reveal Script and hidden comments, with preview and edit.
  5. Announcer voices and sound effects.
  6. Podium Clips.
  7. Staleness detection and partial regeneration. "Record champion" button.
