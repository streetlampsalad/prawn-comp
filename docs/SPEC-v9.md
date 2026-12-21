# Prawn Peeling Judging — Spec (v9): Leaner Reveal Video

Builds on [SPEC-v6.md](./SPEC-v6.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0006](./adr/0006-leaner-reveal-video.md) (supersedes the clip length and resolution parts of [ADR 0004](./adr/0004-reveal-web-with-podium-clips.md)). Where this spec contradicts earlier specs, this spec wins. In particular:

- SPEC-v5 stories 30 and 36 and the **Podium Clip** default lengths (3rd 10 s, 2nd 20 s, 1st 30 s) change: only **1st place** gets a **Podium Clip**, and it is a single 10 s clip.
- SPEC-v6 story 38 (a 10–20 s **Opening Clip**) changes to exactly 10 s.
- The 16:9 **1080p** clip resolution in SPEC-v5 and SPEC-v6 changes to **720p**. The Reveal page itself is still designed for a 16:9 1080p TV.
- Multi-turn clips (chained 10 s extensions, resumed with `previous_interaction_id`) are withdrawn. SPEC-v6's resumable-turn behaviour for clips is replaced by a single resumable generation.

## Problem Statement

Video is by far the most expensive part of the **Reveal**, and most of it is not needed.

1. **Every Reveal generates about 80 s of 1080p video**: 30 s + 20 s + 10 s for the podium plus a 20 s **Opening Clip**. Each of those seconds is billed by Gemini, and a Reveal is made once a year for a handful of people.
2. **The family remembers the winner.** 2nd and 3rd place already play as a fanfare and a name card; a long clip for each adds cost more than it adds delight.
3. **The chained-turn machinery is complicated and fragile.** A 30 s clip is three chained generations that have to be resumed across several background invocations (SPEC-v6 problem 2). Most of the clip code exists only to handle that.
4. **Regenerating re-bills unchanged video.** The Host often fixes one script line and ends up paying for every clip again.

## Solution

- **Opening Clip: 10 s, 720p.** Same sports-broadcast intro, half the length.
- **Podium Clip: 1st place only, 10 s, 720p.** The winner still gets the big cinematic unmask.
- **2nd and 3rd place keep the existing no-clip unmask**: fanfare, then the name card with Past Win flair straight away.
- **One generation per clip.** No chaining and no multi-turn resume. A clip is one Gemini interaction that is polled, and resumed by its stored interaction id if the request was cut off.
- **Unchanged clips are never re-generated** by "Regenerate entire Reveal" unless the Host explicitly asks to redo the video too.
- The rough effect is about **20 s of 720p video per Reveal instead of about 80 s of 1080p**. This spec does not state a dollar figure; check the current Gemini pricing for the model before estimating.

## User Stories

### Winner clip and opening

1. As a **Host**, I want the Reveal to open with a 10 s **Opening Clip**, so that the show still starts with energy but costs less to make.
2. As a **Host**, I want only the winner to get a **Podium Clip**, so that the biggest moment is the one with the video.
3. As a **Host**, I want the winner's clip to be 10 s long, so that it lands quickly and generates in one step.

### 2nd and 3rd place

4. As a **Host**, I want 2nd and 3rd place to unmask with the fanfare and a name card straight away, so that the podium still feels like a moment without waiting on a video.
5. As a **Host**, I want the Reveal preview to show only the clips that exist (Opening and 1st place), so that I am not shown clips that will never be made.
6. As a **Host**, I want an older Reveal that already has 2nd and 3rd place clips to keep working, so that last year's work is not broken.

### Cost control

7. As a **Host**, I want "Regenerate entire Reveal" to keep video clips whose inputs have not changed, so that I do not pay for the same clip twice.
8. As a **Host**, I want a separate, clearly worded option to redo unchanged clips, so that I can still ask for a fresh take on purpose.

### Reliability

9. As a **Host**, I want a failed or missing clip to fall back to the standard unmask, as before, so that the Reveal can always be played.
10. As a **Host**, I want a clip that was cut off mid-generation to resume from its stored interaction instead of starting again, so that a request timeout does not cost a second generation.

## Implementation Decisions

- `computeTargetClipSeconds`: place 1 returns 10; other places return `null` (no clip). Podium clip prompt plans produce exactly one 10 s turn. `PodiumClipPromptPlan.resolution` becomes `'720p'`.
- Opening Clip prompt plan: `targetSeconds` is fixed at 10 (single turn), `resolution: '720p'`.
- Reveal plan: only place 1 carries `targetClipSeconds` and a `clipSourceFingerprint`. Places 2 and 3 have no clip, so they use the existing "no clip" path in `resolvePodiumUnmaskPlaybackMode`.
- Seeding (`createOrUpdateRevealAction`, `regenerateStaleRevealPartsAction`, `regenerateEntireRevealAction`, `regenerateSingleRevealClipAction`) and `runRevealClipsBatchJob` only create rows and jobs for place 1 and the opening (place 0).
- The two clip jobs are merged into one single-turn `generateRevealClipJob` that takes the clip kind, prompt and reference images. `planNextRevealClipStep`, `previous_interaction_id` chaining and turn-resume logic are deleted. The job either starts one interaction, polls it within its time budget, or resumes polling a stored `gemini_interaction_id`.
- **No schema change.** `completed_turns`, `last_completed_interaction_id` and `gemini_interaction_id` stay for old rows; new clips only use `gemini_interaction_id`. Existing 2nd/3rd place clip rows from earlier Reveals are left in place; the player ignores clips for places that are not in the current plan.
- The clip list in the Reveal preview and the host page shows only the clips in the plan.
- See [ADR 0006](./adr/0006-leaner-reveal-video.md) for the decision record.

## Testing Decisions

- Unit tests (Vitest, pure code in `src/lib/competition/reveal.ts`): target seconds per place, single-turn prompt plans at 720p, opening plan fixed at 10 s, the Reveal plan carrying a clip only on place 1, and clip selection keeping unchanged clips.
- The single-turn clip job's start / resume / failure paths are tested against a mocked Gemini client.
- Verified by hand with a real Gemini key: a new Reveal produces exactly two clips; 2nd and 3rd place unmask immediately; an older Reveal with extra clip rows still plays.

## Out of Scope

- Changing the announcer voice, script, Moments or Location Briefing.
- Making the Opening Clip optional or letting the Host choose clip lengths.
- Higher resolutions, or a different video model.
- Removing the old clip columns from the database.

## Verification Plan

1. Create a Reveal for a competition with a podium. Confirm only the Opening Clip and the 1st-place Podium Clip are generated, both 720p and 10 s.
2. Play the Reveal: 2nd and 3rd place show fanfare and the name card straight away.
3. Run "Regenerate entire Reveal" and choose to keep clips: no clip generation is started.
4. Run it again and choose to redo clips: both clips regenerate.
5. Open an older Reveal that has 2nd and 3rd place clips: it still plays.
6. `npm run lint`, `npm run type-check`, `npm test` and `npm run build` pass.
