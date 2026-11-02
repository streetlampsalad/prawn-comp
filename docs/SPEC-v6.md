# Prawn Peeling Judging — Spec (v6): Reveal Polish, Portraits, Location & Moments

Builds on [SPEC-v5.md](./SPEC-v5.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0004](./adr/0004-reveal-web-with-podium-clips.md) (Reveal as web presentation with Podium Clips) and [ADR 0005](./adr/0005-peeler-likenesses-and-moment-photos.md) (Peeler likenesses and Moment photos may be sent to the AI). Where this spec contradicts SPEC-v5, this spec wins. In particular:

- SPEC-v5 story 33 and the Out of Scope item "Photos of Peelers or any people as AI inputs" are reversed by ADR 0005.
- SPEC-v5 stories 19, 44 and 52 change: the **Prawn Label** and the prawn's photos are hidden until the **Unmask**, and the podium `nameCard` beat is merged into the unmask.
- SPEC-v5 story 62 is narrowed. Only Ranking-related changes flag the Reveal as out of date. The new optional extras (Location, Location Briefing, Moments, Portraits) never flag it and never trigger regeneration.

## Problem Statement

The first real run of the **Reveal** (1 Nov 2026) was a hit: the PG family-roast announcer was funny and the persona worked. But several problems spoiled it:

1. **The audio kept restarting.** Announcer lines got about halfway, then started again. The browser also re-downloaded the media several times before the show started. *Root cause (from Supabase logs):* the show was played while generation was still writing rows. Each write triggered a realtime `router.refresh()`. That re-signed every storage URL and rebuilt the plan, which restarted the playing audio and video and re-ran preloading. Each voice file was downloaded 45–57 times in nine minutes.
2. **The 1st-place Podium Clip never finished.** It is still `generating`. All generation ran inside one request capped at 300 s, and the 30 s clip (three chained turns) was cut off, with nothing to resume it.
3. **The letter gives the game away.** Peelers know each other's Prawn Labels, so showing "Prawn C" (or a photo of the plate with the letter on it) before the unmask spoils it for the room. Only the judges didn't know.
4. **The podium repeats itself.** The Podium Clip unmask is followed by a name card with the same information. The announcer also talks over the clip's own audio.
5. **No people in the show.** The Reveal stars only prawns. The Host wants cartoon versions of the peelers.
6. **Little sense of occasion.** The Reveal doesn't know where the competition was held, what the weather was like, or what happened on the day (the present hand-out, a ridiculous outfit).

## Solution

- **Stable playback.** The Reveal player loads once and never live-refreshes. Each announcer line plays once per beat. A Reload button appears if generation is still running. The competition page stops live results updates once judging is Closed.
- **Resumable clips.** Each Podium Clip step runs in its own background invocation and resumes if cut off, so a clip can't be left stuck.
- **Hidden letters.** Before a place's Unmask, the Reveal talks only about the place and the commentary. The letter, Peeler, best prawn photo and **Cartoon Portrait** all appear together at the Unmask.
- **One podium unmask beat.** The clip plays, then the name card fades in over its last frame, then the announcer speaks.
- **Portraits.** The Host can upload an optional **Portrait** for any Peeler. It's turned once into a Host-approved **Cartoon Portrait**, which appears on unmask cards, in Podium Clips and in the Opening Clip line-up.
- **Location.** A competition can have a **Location** with a nickname and an address picked with autocomplete. When the Reveal is created, a **Location Briefing** (the weather on the day plus local facts) is written for the script, and a sports-broadcast **Opening Clip** starts the show.
- **Moments.** The Host can add itemised **Moments** (text and/or one photo or video) to a competition. They get their own "Moments of the Day" segment and can be called back in the script.
- **Same persona.** The announcer's PG family-roast tone, system instruction and voice style don't change. New features only give it more material.

## User Stories

### Persona

1. As a Host, I want the announcer's tone, persona and voice style to stay exactly as they were in the first Reveal, so that the humour the family enjoyed carries over.
2. As a Host, I want new material (Location, weather, Moments, cartoons) used *by* that persona rather than replacing it, so that the show still feels like the same announcer.

### Stable playback

3. As a Host, I want each announcer line to play once, all the way through, when I arrive on a beat, so that nothing repeats or cuts off.
4. As a Host, I want going back with ← to replay that beat's line, and `R` to replay the current line, so that I can repeat a line on purpose.
5. As a Host, I want the Reveal player to load its content once and never reload by itself, so that playback can't be interrupted.
6. As a Host, I want a "Still generating" banner with a Reload button when I open the player before generation has finished, so that I decide when to pick up new content.
7. As a Host, I want media preloaded once per page load, so that the TV doesn't re-download everything.
8. As a Host, I want a Podium Clip to play through once without restarting, so that the unmask lands.
9. As a Host, I want the competition page to stop live results updates and polling once the competition is Closed, so that nothing is refreshing in the background during the show.
10. As a Host, I want the Reveal generation progress on the competition page to update live only while generation is running, so that I can still watch it finish.

### Resumable Podium Clips

11. As a Host, I want every Podium Clip to finish generating or fail clearly, never stay "generating" forever, so that the podium isn't silently downgraded.
12. As a Host, I want a clip that was cut off partway to resume from where it stopped, so that a long 1st-place clip isn't lost to a time limit.

### Hidden letters

13. As a Host, I want the Prawn Label hidden throughout a place's beats until its Unmask, so that peelers who know the letters can't tell whose prawn it is.
14. As a Host, I want the prawn's photos and videos held back until its Unmask, because the plate shows the letter, so that the media can't give it away.
15. As a Host, I want the beats before the Unmask to cover just the place and the commentary (teaser → judge comments → Robo-Prawn → scores), so that the room guesses from the roast alone.
16. As a Host, I want the prawn called "Mystery Prawn" or "our 5th-place prawn" before its Unmask, on screen, in the script and in the voice, so that nothing slips.
17. As a Host, I want any mention of a letter inside a judge's or Robo-Prawn's comment swapped for "this prawn" before its Unmask, so that comments can't spoil it.
18. As a Host, I want the Unmask to show the letter, the Peeler's name, the best prawn photo, the Cartoon Portrait (if any) and Past Win flair all at once, so that it's one big moment.
19. As a Host, I want the Hall of Shame to keep showing disqualified prawns with their letter, Peeler and photo together, so that it still works as its own mini-unmask.

### Single podium unmask

20. As a Host, I want each podium place to have a single unmask beat: the Podium Clip plays, then a name card (letter, name, Final Score, best photo, Cartoon Portrait, Past Win flair) fades in over its last frame, so that nothing is repeated.
21. As a Host, I want the announcer's unmask line to play only after the clip ends, so that it doesn't talk over the clip's audio.
22. As a Host, I want a missing or failed Podium Clip to fall back to the standard unmask card, so that the podium always works.

### Portraits

23. As a Host, I want to upload, replace or remove an optional Portrait on any Peeler from the Peelers list, so that the AI can draw them.
24. As a Host, I want a Portrait to belong to the Peeler, not to any one competition, so that I upload it once.
25. As a Host, I want a Cartoon Portrait drawn automatically when I upload a Portrait, and the option to regenerate it until I like it, so that the likeness is something I've approved.
26. As a Host, I want removing a Portrait to delete both the photo and its Cartoon Portrait, so that nothing is kept that I've removed.
27. As a Host, I want Portraits and Cartoon Portraits never shown to judges, so that judging stays blind.
28. As a Host, I want the Cartoon Portrait, not the real photo, used as the reference for videos, so that clips look the same every year and the real photo goes to the AI only once.
29. As a Host, I want a Peeler's Cartoon Portrait to appear on their unmask card and star in their Podium Clip next to their prawn, so that the unmask features them.
30. As a Host, I want a Peeler without a Portrait to work exactly as before, so that Portraits stay optional.
31. As a Host, I want an existing Reveal to keep the Cartoon Portrait it was made with until I regenerate, so that uploads don't change a finished show.

### Location and Opening Clip

32. As a Host, I want to give a competition an optional Location with a free-text nickname (e.g. "Nan's backyard"), so that the Reveal can talk about where it happened.
33. As a Host, I want to set the Location's address with Google address search and autocomplete, so that facts can be looked up for the exact place.
34. As a Host, I want the Location referred to only by its nickname, and the address never shown or spoken, so that the family's address stays off the TV.
35. As a Host, I want a new competition to start with the previous competition's Location filled in, so that I don't re-enter it every year.
36. As a Host, I want a Location Briefing written when I create the Reveal, using the weather at the Location that day and a few local facts, so that the announcer has more to work with.
37. As a Host, I want to read and edit the Location Briefing in preview, so that I can fix anything wrong.
38. As a Host, I want the Reveal to begin with a 10–20 s sports-broadcast Opening Clip, with the announcer introducing the competition over it, so that the show opens with energy.
39. As a Host, I want the Opening Clip to show a line-up of this competition's Peelers as cartoons where Cartoon Portraits exist, with no hint of placings, so that everyone gets an intro.
40. As a Host, I want a missing Location, Briefing or failed Opening Clip to fall back to today's Intro, so that the show always plays.

### Moments

41. As a Host, I want to add Moments to a competition, each with optional text and an optional single photo or video (at least one of them), so that the Reveal can comment on what happened on the day.
42. As a Host, I want to edit, delete and reorder Moments at any stage, so that I can add them as the day goes.
43. As a Host, I want a Moment's text linked to its media, so that the commentary describes the right picture.
44. As a Host, I want Moments never shown to judges, so that judging stays blind.
45. As a Host, I want a "Moments of the Day" segment after the Intro with one beat per Moment, showing its media with an announcer line, so that the day gets roasted too.
46. As a Host, I want the script to call back to Moments elsewhere, but never in a way that ties a Moment to a prawn before that prawn's Unmask, so that Moments can't spoil a place.
47. As a Host, I want the Moments segment skipped when there are none, so that the Reveal works without them.

### Regeneration

48. As a Host, I want no change made after the Reveal is created to trigger regeneration of any kind, so that only I decide when content changes.
49. As a Host, I want changes to the optional extras (Location, Briefing, Moments, Portraits) not to flag the Reveal as out of date, so that only Ranking-related changes raise the warning.

## Implementation Decisions

### Playback (player)

- The player is a snapshot. It has no realtime subscription and never calls `router.refresh()` by itself. The only way to load new content is the "Still generating" banner's Reload button (or a manual page reload). The banner appears when the Reveal or any line or clip is still pending or generating.
- The announcer effect is keyed only by the arrival on a beat: beat index plus a monotonic "arrival" counter that goes up on every navigation and on `R`. It doesn't re-run because of object identity or a URL token. Audio and video elements are created per arrival and never rebuilt by re-renders.
- Preloading runs once per page load, keyed by the set of storage paths, not by signed URLs.
- Signed URL lifetime must cover a full show (at least the existing 2 h) plus generous slack.

### Competition page live updates

- The live results subscription and the 15 s polling fallback run only while the competition is in Judging. Once it is Closed, the page subscribes only to Reveal progress rows, and only while the Reveal is `generating`. It unsubscribes when the Reveal reaches `ready` or `failed`.

### Resumable generation

- Each clip turn (create, then poll) runs as its own background step that reschedules itself (`after()` on a fresh request, or a host-triggered resume) instead of one long loop. The stored `gemini_interaction_id` and turn index let a step resume an in-flight interaction instead of starting again.
- A clip that has been `generating` past a staleness threshold with no live job is resumed when the Host opens the competition page or the Reveal preview, or offered as "Resume".

### Hidden letters and the beat structure

- Place beats are `teaser`, `judgeComment` × n, `roboComment` (if active), `scores` and `unmask`. The `media` beat and the podium `nameCard` beat are removed. Beat keys for removed beats are dropped from plans.
- Before the `unmask`, beats carry no `prawnLabel` and no media for display. Display names are derived from the place ("our 5th-place prawn", "Mystery Prawn").
- Comment text shown or sent to the script before the unmask is masked by a pure function. It replaces letter mentions for **any** prawn in the competition ("Prawn C", "prawn c", "C's tail") with "this prawn". Host edits always win.
- The script prompt gets no letter or Peeler for any place except in that place's `unmask` context. A system-instruction rule bans letters, names, Moments linked to that prawn, and photo descriptions before the unmask.
- The "best photo" is the prawn's first photo by sort order. Prawn videos aren't shown in the Reveal.
- The unmask card shows the letter, the Peeler, the best photo, the Cartoon Portrait (if any), the Final Score and Past Win flair.
- Podium unmask: the clip plays, `ended` fades in the name card, and only then does the announcer audio start. Fallback is the standard unmask card.

### Portraits

- `peelers` gains `portrait_path` (nullable), `cartoon_portrait_path` (nullable), `cartoon_status` (`none` | `pending` | `ready` | `failed`), `cartoon_error` and `cartoon_model_id`. Files go in a new **private** bucket `peeler-portraits`, with RLS `is_host()` and signed URLs.
- Upload limits match prawn photos. Photos only (no video).
- The Cartoon Portrait is generated with a Gemini image model (Nano Banana family, model id from the live models list with a sensible default) through the Interactions API. It is drawn from the Portrait as a friendly, family-friendly cartoon in one fixed house style, so all Peelers match. It reuses the existing error classification and retry with backoff.
- Regenerate replaces the Cartoon Portrait. Remove deletes both files and clears the columns.
- When the Reveal is created, the Cartoon Portrait paths in use are **copied** into the Reveal's storage, so later changes don't affect it (story 31).
- Podium Clip prompts take the Cartoon Portrait as a second image reference: the cartoon Peeler celebrating with their prawn hero. Without a Cartoon Portrait the prompt is as before. The "no human faces" instruction becomes "no real people; only the cartoon character from the reference".

### Location, Briefing and Opening Clip

- `competitions` gains `location_nickname`, `location_address` (formatted), `location_place_id`, `location_lat` and `location_lng`, all nullable. On create, they're copied from the most recent previous competition.
- Address autocomplete uses Places API (New) Autocomplete and Place Details through **host-only server actions**, so the key never reaches the browser. Use session tokens for billing.
- New env var: **`GOOGLE_MAPS_API_KEY`**, server-only. The key's project needs **Places API (New)** and **Weather API** enabled. Add it to `.env.example` and Vercel (Production, Preview, Development).
- The Reveal is always played on the day of the competition, so when it's created the Briefing step calls the Weather API (current conditions plus the last 24 h of hourly history) for the stored lat/lng. It then makes one Gemini text call with Google Maps and Google Search grounding to write a short Briefing. The model gets only the nickname and the lat/lng, never the formatted address. It is told to call the place only by its nickname.
- New `reveals` columns: `location_briefing` (text, host-editable), `briefing_status` and `briefing_error`. The Briefing is written before the script and is part of the script's input. Editing the Briefing doesn't regenerate anything.
- The Opening Clip is a new `reveal_clips` row with `kind = 'opening'` (existing rows are `kind = 'podium'`), at about 10–20 s at 16:9 1080p via Omni Flash. The prompt asks for a sports-broadcast intro (stadium, banners with the competition name and the Location nickname, crowd, music, no dialogue), plus up to N Cartoon Portraits as a line-up. N is the model's practical image-reference limit; if there are more Peelers, the line-up is left out. The intro announcer line plays over the clip. Fallback is the existing Intro.

### Moments

- New table `competition_moments`: id, competition_id, sort_order, text (nullable), media_path (nullable), media_kind (`photo` | `video` | null), mime_type, created_at, updated_at. A check requires text or media.
- Files go in a new **private** bucket `competition-moments`, with RLS `is_host()` and signed URLs. Upload limits match prawn media.
- Moments are managed in a new section on the competition page and can be edited at any stage. They are never queried by judge routes.
- In the plan, a `moments` segment comes after `intro` (after the Opening Clip), with one `moment` beat per Moment (key `moment-<id>`). It's omitted when there are no Moments.
- In the script, Moment text and media (inline images, videos as file references) are given as material. A rule says Moments may be referenced anywhere except to link a Moment to a prawn before that prawn's unmask.

### Staleness and regeneration

- The plan fingerprint and the per-beat source fingerprints exclude Location, Briefing, Moments and Portraits. Ranking-related staleness (SPEC-v5 story 62) is unchanged. Nothing is ever regenerated without an explicit Host action.
- Regenerating the whole Reveal (or a single line, clip, Briefing or Opening Clip) picks up the current extras.

## Testing Decisions

- Test external behaviour through the highest seam, following SPEC-v5. Don't test prompt wording, animation or internal helpers.
- **Reveal plan builder:**
  - Place beats are teaser → comments → robo → scores → unmask, with no media or nameCard beats.
  - No pre-unmask beat carries a label or media.
  - The unmask carries the label, Peeler, best photo and Cartoon Portrait.
  - The moments segment is present with one beat per Moment, or omitted.
  - The Opening Clip appears in the intro only when present.
  - The fingerprint is unchanged by Location, Briefing, Moments and Portraits.
- **Comment masking (pure):** masks letters of any prawn in the competition, in different cases and phrasings, and leaves other words alone.
- **Prompt builders:**
  - The script prompt contains no label or Peeler outside the unmask context, contains the Location nickname and not the address, and includes Moment material.
  - The clip prompt includes a Cartoon Portrait reference when present.
  - The Opening Clip prompt omits the line-up above N.
- **Player arrival logic (pure reducer):** a re-render with new URLs or a new plan identity doesn't create a new arrival. ← and `R` do.
- **Competition-page subscription policy (pure):** given the stage and Reveal status, it returns which subscriptions should be active.
- **Not unit tested:** Google Maps and Weather calls, Gemini image and video calls, background steps. Check these with a manual end-to-end run on a test competition. Include a full show played **after** generation completes and one opened **during** generation, to confirm Reload behaviour.

## Out of Scope

- Automatic regeneration or out-of-date flags caused by the optional extras.
- Showing Portraits, Moments, the Location or the Reveal to judges.
- Showing or speaking the Location's address.
- Historical weather beyond the last 24 h (the Reveal is always played on the day).
- AI editing of prawn photos to remove the plate letter.
- Prawn videos in the Reveal.
- Spoken dialogue generated inside the Opening Clip or Podium Clips (the announcer voice covers speech).
- Changing the announcer persona or voice.

## Further Notes

- **Manual setup:** add `GOOGLE_MAPS_API_KEY` in Vercel (all environments) and `.env.local`. Enable Places API (New) and Weather API on its Google Cloud project, and restrict the key to those two APIs.
- **Weather API limits:** history covers only the past 24 h, which is fine because the Reveal is created on the day.
- **Omni Flash limits:** images of certain recognisable (famous) people are blocked, and images of minors are blocked in the EEA, Switzerland and the UK (not Australia). System instructions aren't supported, so put rules in the prompt. Fall back gracefully if a reference is refused.
- **Suggested build order:** stable playback → competition-page live updates → resumable clips → hidden letters → single podium unmask → Portraits → cartoons in the Reveal → Location → Briefing → Opening Clip → Moments → Moments in the Reveal.
