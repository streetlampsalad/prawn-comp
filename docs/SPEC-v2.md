# Prawn Peeling Judging — Spec (v2)

Builds on [SPEC.md](./SPEC.md) (v1). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0001](./adr/0001-nextjs-vercel-supabase.md) (stack), [ADR 0002](./adr/0002-gemini-ai-judge.md) (AI Judge on Gemini). Where this spec contradicts v1, this spec wins.

## Problem Statement

After testing v1 with the family, the **Host** found that:

- Setting up a **Competition** from scratch is slow, because criteria and rules have to be typed in every time.
- Buttons give no feedback while they work, so it's unclear whether a tap registered.
- Judges land on a plain screen with no sense of occasion for this year's comp.
- The Host has to refresh the results page to see new submissions, and the results table is cluttered with every judge's totals.
- **Prawn Labels** are assigned at random when Judging starts. But the family writes a letter on each prawn's plate before photographing it, so the labels in the app don't match the letters in the photos and videos.
- Each judge sees the prawns in a different shuffled order, which is confusing ("wait, was that B or D?").
- Some wording is too formal for what is a silly family event.
- The Host would like a fun extra opinion: an AI that judges the prawns too, kept separate from the family judges.

## Solution

1. Every new Competition starts with a fun, editable **Starter Set** of criteria and rules. Copying from a previous Competition still works and replaces the Starter Set.
2. Every button that saves or changes something shows that it's working. Score taps show a small "Saving… / Saved ✓" indicator.
3. The Host can add an optional **Welcome Banner** image that greets judges when they open their link.
4. The Host chooses each prawn's letter to match its plate. Every judge scores the prawns in alphabetical order.
5. The results page updates itself as scorecards come in, with a live indicator. The top-level ranking shows only totals, and rows slide up and down as the order changes. Per-judge detail sits behind each row.
6. Everything judges see is rewritten in a simple, fun, family tone.
7. The Host can switch on an **AI Judge**, "Judge Robo-Prawn 🤖". It judges every prawn blind and writes cheeky commentary in its own panel. Its **AI Verdict** counts towards results only if the Host says so.

## User Stories

### Starter Set
1. As a Host, I want a new Competition to come pre-filled with a set of fun criteria, so that I don't have to type them every year.
2. As a Host, I want a new Competition to come pre-filled with short, fun rules, so that setup takes seconds.
3. As a Host, I want to edit, reorder, reweight, add or delete any Starter Set criterion during Setup, so that this year's comp can be different.
4. As a Host, I want to edit the Starter Set rules during Setup, so that I can add this year's in-jokes.
5. As a Host, I want "Copy from a previous Competition" to replace the Starter Set with last year's criteria, weights and rules, so that I can reuse a format the family liked.
6. As a Host, I want the Starter Set to include Clean as a Whistle, In One Piece, De-Veined and Plate Appeal at weight 1, so that the common sense of a good peel is covered.

### Loading feedback
7. As a Host, I want every button I press to show a spinner and an "-ing" label until it finishes, so that I know the app is working.
8. As a Host, I want a working button to be disabled, so that I can't double-submit by tapping again.
9. As a Judge, I want the rules confirmation, top-pick and submit buttons to show they're working, so that I don't tap twice.
10. As a Judge, I want a small "Saving… / Saved ✓" indicator when I tap a score or type a comment, so that I trust my scores are kept.
11. As a Host or Judge, I want a clear message if an action fails, with the button back to normal, so that I can try again.

### Welcome Banner
12. As a Host, I want to upload one optional banner image for a Competition, so that judges get a warm welcome to this year's comp.
13. As a Host, I want to replace or remove the Welcome Banner at any stage, even during Judging, so that I can fix a bad photo.
14. As a Judge, I want to see the Welcome Banner above my greeting when I open my Invite Link, so that it feels like an occasion.
15. As a Judge, I want the welcome screen to look fine with no banner, so that nothing looks broken if the Host skips it.
16. As a Host, I want the banner treated like other media (renamed, metadata stripped, shrunk, private expiring link), so that no personal photo data leaks.
17. As a Host, I want the banner removed when the Competition is deleted, so that storage doesn't fill up.

### Prawn Labels and judging order
18. As a Host, I want to pick each prawn's letter when I add it, so that it matches the letter written on its plate.
19. As a Host, I want the letter picker to only offer unused letters and default to the next free one, so that I can't create duplicates and the common case is one tap.
20. As a Host, I want to change a prawn's letter any time during Setup, so that I can fix mistakes.
21. As a Host, I want Start Judging to be blocked until every prawn has a unique letter, so that judges never see an unlabelled prawn.
22. As a Host, I want labels to stay exactly as I chose them when Judging starts, so that the photos and the app always agree.
23. As a Judge, I want to score the prawns in alphabetical order (A, B, C…), so that I can follow along with the plates in the photos.
24. As a Judge, I want my review screen to keep sorting prawns by my own totals, so that I can see and pick my top prawn.
25. As a Judge, I want the prawn I'm on to be clearly labelled, so that I can talk about "Prawn C" with the family.

### Live results
26. As a Host, I want the results page to update itself when a judge submits, so that I don't have to refresh.
27. As a Host, I want judge progress ("3 of 6 scored") to update live while judges score, so that I can see who's slacking.
28. As a Host, I want the ranking to move only when a scorecard is submitted, reopened, excluded or entered by me, or when a prawn is disqualified, so that half-finished scorecards don't jumble the leaderboard.
29. As a Host, I want a live indicator showing Live, Reconnecting or Offline, plus when results last updated, so that I can trust what I'm looking at.
30. As a Host, I want the page to fall back to checking every 15 seconds if the live connection drops, so that it keeps working on flaky Wi-Fi.
31. As a Host, I want the top-level table to show only place, Prawn Label, Peeler, Final Score and Top Pick count, so that it's easy to read on a phone.
32. As a Host, I want to tap a prawn's row to see each judge's total, their criterion scores and their comments, so that the detail is there when I want it.
33. As a Host, I want rows to animate to their new places when the ranking changes, so that watching results come in is fun.
34. As a Host, I want animations to respect reduced motion settings, so that the page stays accessible.
35. As a Host, I want the "Show results" anti-spoiler toggle to remain, so that I can keep the results hidden from myself.
36. As a Host, I want shared places and disqualified prawns to keep displaying correctly in the new layout, so that nothing from v1 is lost.

### Tone
37. As a Judge, I want the WhatsApp invite, welcome, rules, scoring, review and closed/not-open screens to be simple, fun and emoji-friendly, so that judging feels like a game.
38. As a Judge, I want plain words and short sentences, so that kids and grandparents can judge too.
39. As a Host, I want my own screens to stay plain and friendly, so that I can find things quickly.

### AI Judge
40. As a Host, I want an "AI Judge" switch on a Competition, so that I decide each year whether Judge Robo-Prawn takes part.
41. As a Host, I want to be able to switch the AI Judge on during Setup or Judging, so that I can add it late.
42. As a Host, I want the AI Judge to start automatically when Judging starts (if switched on), so that I don't have to remember.
43. As a Host, I want to choose which Gemini model the AI Judge uses each time a verdict starts, so that I can trade speed, cost and quality.
44. As a Host, I want the model list to come live from Gemini every time I open the picker, so that new models appear without an app update.
45. As a Host, I want unsuitable models (speech, image generation, embeddings, live/audio, Gemma) hidden from the picker, so that I only see models that can judge photos and videos.
46. As a Host, I want the picker to show each model's display name, description and context size, newest first, so that I can make an informed pick.
47. As a Host, I want the model I used last pre-selected, or the latest Flash on the first run, so that re-judging is quick.
48. As a Host, I want a "Check usage & limits ↗" link to AI Studio next to the picker, so that I can check my quota before choosing a heavy model.
49. As a Host, I want the AI Judge to see only Prawn Labels, media, rules and criteria, so that it judges blind like everyone else.
50. As a Host, I want the AI Judge to give a whole-number score from 1 to 10 for every criterion for every prawn, a short comment per prawn and a Top Pick, so that its verdict is comparable to a human scorecard.
51. As a Host, I want the AI Judge to write a short, cheeky but kind overall verdict, so that I can read it out to the family.
52. As a Host, I want the AI Judge to run in the background, so that I can close the page and come back.
53. As a Host, I want the AI Judge panel to show Judging…, Done ✓ or Failed, so that I know where it's up to.
54. As a Host, I want a failed verdict to show Gemini's error in plain words, with Retry and "pick another model", so that I can recover (e.g. if Argon isn't allowed on my key).
55. As a Host, I want a "Re-judge" button during Judging, so that I can try again, e.g. with Argon after a weak Flash verdict.
56. As a Host, I want only one AI Verdict running at a time, with Re-judge disabled while one is in progress, so that runs don't collide.
57. As a Host, I want every AI Verdict kept with its model, start time, tokens used and time taken, so that I can compare models.
58. As a Host, I want the latest successful AI Verdict to be active by default, so that re-judging just works.
59. As a Host, I want to make any earlier successful AI Verdict active with "Use this verdict", so that I can go back to one I liked better.
60. As a Host, I want AI Verdicts to be read-only, so that the AI's opinion stays its own.
61. As a Host, I want a "Count in results" switch for the AI Judge that is off by default, so that the family's scores decide the winner unless I choose otherwise.
62. As a Host, I want the counted AI Verdict to act exactly like one more submitted scorecard (Final Score average and Top Pick tie-break), so that the rules stay simple.
63. As a Host, I want "Count in results" and the active verdict to be changeable only during Judging and locked once Closed, so that final results stay final.
64. As a Host, I want the live ranking to update the moment I change "Count in results" or the active verdict, so that I can see the effect.
65. As a Host, I want the AI Judge's scores shown in its own area of the per-prawn detail, marked clearly as AI, so that it never gets confused with the family judges.
66. As a Judge, I never want to see the AI Judge or its scores, so that my judging isn't influenced.
67. As a Host, I want the AI Judge kept out of the judge list, Judge Status, Invite Links and WhatsApp tools, so that it doesn't clutter the human workflow.
68. As a Host, I want a clear message if no Gemini API key is configured, so that I know why the AI Judge can't start.

## Implementation Decisions

### Starter Set
- The Starter Set is a constant in the domain module: 4 criteria (name, short fun description, weight 1, order) plus a rules text. It isn't stored in the database and there's no settings UI for it.
- Creating a Competition without a copy source inserts the Starter Set criteria and rules. With a copy source, it copies from that Competition as in v1. The two are mutually exclusive.
- Starter criteria: **Clean as a Whistle** (no shell, legs or bits left behind), **In One Piece** (no tears or chunks missing), **De-Veined** (the vein is fully out), **Plate Appeal** (presentation, vibes, the overall wow).
- Starter rules (editable):
  > 🦐 Welcome, Judge! Score each prawn 1–10 on every category. You don't know whose prawn is whose, so no favouritism! Look at the photos and videos closely, leave a cheeky comment if you like, and pick your favourite at the end. Have fun!

### Loading states
- One shared pending-aware button component, used by every button that runs a server action or other async work. While pending it shows a spinner, swaps its label to an "-ing" form, sets `disabled` and `aria-busy`, and goes back to normal when done or on error.
- Judge score taps and comments keep their per-tap optimistic autosave and add a single "Saving… / Saved ✓ / Couldn't save, retrying" indicator. They don't get per-button spinners.

### Welcome Banner
- New nullable column on competitions for the banner's storage path. Stored in the existing private media bucket under an anonymised path, using the same client-side shrink and metadata strip as prawn photos. Images only.
- Editable in every stage (it's decoration, not a locked judging input).
- Judge access: the banner is readable with a valid Invite Link token, the same way prawn media is, extending the existing judge media read check to cover the competition's banner path. It's served through an expiring signed URL on the judge welcome screen.
- Deleted along with the Competition, and replaced banners are removed from storage.

### Prawn Labels and order
- A Prawn Label becomes a host-set value during Setup. Unique per Competition, a single letter A–Z (at most 26 prawns, more than enough).
- The domain module gains: suggest the next free letter for a set of used labels; validate a label (format plus uniqueness).
- The Start Judging checklist gains "every prawn has a unique letter". Start Judging no longer shuffles or assigns labels, and going back from Judging to Setup no longer clears them.
- The per-judge shuffled prawn order is retired. Judges get prawns sorted by label. The judge order column can stay unused and be dropped in a later cleanup.
- The judge session and progress logic sort prawns by label everywhere a judge sees a list.

### Live results
- Results recalculation stays in the domain module's results calculation. Live behaviour only changes when it runs.
- The host competition page subscribes to Supabase Realtime database changes for that Competition's judges (submission, exclusion, reopen, scores for progress), prawns (disqualified) and AI verdict/settings rows. A change triggers a re-fetch of the page's server data, and there's also a 15-second polling fallback.
- Tables involved are added to the Supabase Realtime publication. Host RLS already limits rows to the Host.
- The live indicator's state comes from the subscription status: subscribed is "Live", errored or timed out is "Reconnecting…" while retrying, closed or offline is "Offline". It shows a "last updated" time.
- The ranking table is redesigned: summary rows plus an expandable detail per prawn with every counted judge's total, criterion scores and comment, plus the AI Judge's section if a verdict exists. Notes about excluded, host-entered and disqualified items are kept.
- Row reordering is animated with View Transitions, or a FLIP fallback where unsupported, and is turned off under `prefers-reduced-motion`.

### Tone
- Rewrite the copy for: the default WhatsApp message, the judge welcome, rules page, scoring, review, submit confirmation, and the not-open/closed pages. Host screens get only light wording tweaks.

### AI Judge (see ADR 0002)
- **Settings** (new columns on competitions): AI Judge on/off, count-in-results on/off (default off), active AI Verdict id (nullable), last-used model id.
- **AI Verdicts** (new table): competition, model id, status (`running | succeeded | failed`), Gemini job/interaction reference, started/finished times, tokens used, error message, overall commentary, top pick prawn. **AI Verdict scores** (new table): verdict, prawn, criterion, value 1–10. **AI Verdict comments**: verdict, prawn, comment. All are host-only via RLS and never exposed through judge RPCs.
- **One running verdict per competition**, enforced in the database (partial unique index on running status).
- **Gemini adapter** (new server-only module, the only code that talks to Gemini):
  - `listJudgeCapableModels()` calls `models.list`, then a pure filter keeps models that support content generation, drops names matching speech/TTS, image generation, embedding, live, audio/transcribe, Omni video generation and Gemma, and sorts newest first.
  - `startVerdict(competitionId, modelId)` gathers rules, criteria and each prawn's label, captions and media. It uploads media to the Gemini Files API, then starts generation with a strict structured-output JSON schema: per prawn, per criterion score, per prawn comment, top pick label, overall commentary.
  - `refreshVerdict(verdictId)` checks progress and, when complete, parses the result and saves it.
  - Uses the official `@google/genai` SDK and the `GEMINI_API_KEY` server secret.
- **Background running**: prefer Gemini background execution, where the host page's live updates and polling call the refresh function until the verdict finishes. If background execution isn't available for plain model calls at build time, run the generation in a server action continued with Next.js `after()` under a raised max duration. Verify against current Gemini docs before building.
- **Pure parsing and validation** (domain module): turn the model's JSON into verdict scores. Reject or fail the verdict if any prawn/criterion is missing, any score is outside 1–10 or not a whole number, a label is unknown, or the top pick is not among the prawns tied on the highest AI judge total.
- **System prompt persona**: "Judge Robo-Prawn 🤖", cheeky but always kind (kids may read it), one or two sentences per prawn, about three sentences overall, judging blind from labels and media only.
- **Triggers**:
  - Start Judging with the AI Judge on opens the model picker inside the Start dialog, and Judging starts and the verdict starts together.
  - Switching the AI Judge on during Judging opens the picker and starts a verdict.
  - Re-judge during Judging opens the picker.
  - Re-judge, switching it on and the picker are disabled while a verdict is running.
- **Active verdict**: when a verdict succeeds it becomes active automatically. "Use this verdict" on any earlier successful verdict makes that one active. Failed verdicts can't be made active.
- **Results**: the results calculation accepts an optional counted AI verdict (its per-prawn scores and top pick). When given, it counts as one more scorecard in the Final Score average and Top Pick counts. Count-in-results and the active verdict are only changeable during Judging.
- **Usage link**: the picker links to the AI Studio usage dashboard. No in-app quota or pricing display.
- **Missing key**: if `GEMINI_API_KEY` isn't set, the AI Judge switch shows an explanatory disabled state.

## Testing Decisions

- **Good tests** check behaviour you can see through a module's public interface (inputs in, decisions out) and never internal helpers or SDK calls.
- **Main test seam: the pure competition domain module** (Vitest, following the existing domain tests). New or changed behaviour tested there:
  - The Starter Set's shape: 4 criteria, weight 1, non-empty rules.
  - Next-free-letter suggestion and label validation (format, uniqueness, gaps).
  - The Start Judging checklist rejecting missing or duplicate labels.
  - Judge prawn ordering being alphabetical by label.
  - The results calculation with and without a counted AI verdict, including its effect on Final Score average, the Top Pick tie-break and shared places.
  - AI verdict parsing and validation: complete and valid, missing scores, out-of-range values, unknown labels, invalid top pick.
  - The judge-capable model filter against a fixture shaped like a `models.list` response.
- **Second seam: the Gemini adapter.** It's kept thin and is *not* unit-tested against the SDK. Its logic lives in the pure parse and filter functions above. It gets a manual end-to-end check against a real key.
- **Database rules** (one running verdict, host-only AI tables, judge banner read) are checked by running the migrations on Supabase and by browser walkthroughs.
- **UI behaviour** (loading states, live indicator, row animation, banner display, alphabetical judging) is checked in-browser with Chrome DevTools on a local or preview deploy, including reduced-motion and a dropped network.

## Out of Scope

- A settings page for editing the Starter Set.
- Changes to the deadline picker (left as is).
- Showing Gemini pricing, quota or rate limits in the app.
- Hand-editing AI Verdict scores.
- Showing the AI Judge to human judges, or judges seeing results.
- The v1 out-of-scope list still applies (Reveal, all-time leaderboard, app-sent notifications). _(Reveal is now specified in [SPEC-v5](./SPEC-v5.md).)_

## Further Notes

- Needs a `GEMINI_API_KEY` from Google AI Studio added to Vercel (Production, Preview, Development) and `.env.local`. This is a human step.
- On Gemini's free tier, submitted media may be used by Google to improve its products. Accepted because the media is prawn photos and videos only (ADR 0002).
- Supabase Realtime publication changes and new tables come in a new migration, applied to the live project as before.
