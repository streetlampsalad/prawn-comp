# Prawn Peeling Judging — Spec (v16): Champion first, quicker comments and a Champion's Song

Builds on [SPEC-v15.md](./SPEC-v15.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). This spec **withdraws** the last-to-first order for 1st place, and the rule in [SPEC-v13.md](./SPEC-v13.md) that Adult Robo-Prawn lines are read out exactly as written. Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

Feedback from the 2026 **Reveal**:

1. Once 2nd place is unmasked, everyone knows who won, so the teaser, comments and scores for 1st place drag.
2. Judge Robo-Prawn's comments take too long to read out. Their length is fine on screen.
3. The show could end on a song for the champion.

## Solution

- 1st place is **unmasked** as soon as 2nd place is done: the **Podium Clip** and crowning first, then the comments and scores, then the final congratulations screen.
- Every comment the **Announcer** reads is one sentence at most.
- A **Champion's Song** plays on the final screen: an original AI anthem, or a file the **Host** uploads.
- Not changing: scoring, the **Ranking**, the order of the other places, the videos, or the saved **AI Verdict**.

## User Stories

### The Reveal

1. As a **Host**, I want the champion crowned straight after 2nd place, so that the surprise is not dragged out.
2. As the family, we want to hear the champion's comments and scores after the crowning, so that they are about a person we can cheer.
3. As a **Host**, I want long comments read as one sentence, so that the show keeps moving.
4. As a **Judge**, I want my whole comment on screen, so that nothing I wrote is lost.

### The Champion's Song

5. As a **Host**, I want a song for the champion at the end, so that the show finishes on a high.
6. As a **Host**, I want to listen to it and change its words first, so that the name is sung properly.
7. As a **Host**, I want to use my own recording instead, so that I am not stuck with what the AI makes.

## Implementation Decisions

### Champion first

- 1st place's beats are **Unmask**, Judge comments, Robo-Prawn, scores. It has no teaser. Other places are unchanged.
- After the Unmask, 1st place's screens and lines name the champion and no longer mask prawn letters. The Final Score and tie-break badge still wait for the scores beat.
- The crowning (heading and confetti) appears when the Podium Clip ends, or at once without one. While the clip plays, the line naming the champion is not shown.
- The script writer is told the new order, and that nothing before the champion's Unmask may name or hint at them.
- The Podium Clip's fingerprint does not change, so no video is made again. Lines saved for 1st place and the finale go out of date.
- A **Peeler Swap** now hands back every hand-edited 1st-place line that names either **Peeler**, as they can all name the champion.

### One-sentence comments

- The script writer writes one sentence, about 25 words at most, for each comment beat.
- The app also cuts comment lines to their first sentence, whatever wrote them. A very short opener ("Bloody hell!") stays with the sentence after it.
- An Adult Robo-Prawn comment that is already one short sentence is read as written. A longer one is shortened by a separate request that keeps his voice and swearing and adds nothing. If that fails, his first sentence is used. The family-friendly script writer still never sees it.
- Robo-Prawn's card shows the saved line, so hand edits show on screen. The full comment stays on the Results tab. Human Judges' cards still show their full words.
- Comment lines already saved for other places keep their length until they are regenerated.

### Champion's Song

See [ADR 0015](./adr/0015-champions-song.md).

- A migration adds the song's status, source, file, lyrics, error and champion fingerprint to the Reveal. The file is kept in the private `reveal-media` bucket.
- The AI song is made by Lyria as a 30-second MP3 of one verse and one chorus. The words are our own, around "champion of the prawns" and the champion's name.
- Creating or regenerating the Reveal makes the song if there is none, the last try failed or the champion has changed. It never replaces an upload.
- If the champion changes, the AI song is **out of date**, will not play, and is made again by **Regenerate Out-of-Date Parts**. A Reveal that never had a song is not out of date for that.
- In **Preview & Edit** the Host can listen, change the lyrics, make a new song, upload an MP3, M4A or WAV of up to 20 MB, or remove it. A file over 40 seconds gets a warning.
- A song that is replaced or removed is deleted from storage.
- If the Host uploads, removes or asks for another song while one is being made, the one being made is dropped.
- On the final screen the song follows the Announcer's line. It starts straight away if there is no voice. Leaving the screen or muting stops it, and **R** replays it.
- A failed or blocked song is reported in the panel and the Reveal works without it. A blocked request is not retried.

## Testing Decisions

- Unit tests: the beat order with 1, 2 and 5 prawns, no champion's name before the Unmask, the unchanged clip fingerprint, the one-sentence rules, the shortening request and its fallback, the song's lyrics, prompt, out-of-date and upload rules, and the Server Actions' refusals.
- By hand against a local database: the ending in the browser, the song controls and playback.
- Not tested automatically: what Gemini writes and sings. Listen to both before the day.

## Out of Scope

- A cover or parody of an existing song.
- Changing the order of any other place.
- Cutting or fading an uploaded file.

## Verification Plan

1. `npm run verify` passes.
2. Apply the migration. On a Closed Competition, press **Regenerate Out-of-Date Parts** and play from 2nd place to the end.
3. Make an AI song and listen to it. Upload a file and check it replaces the song. Remove it and check the final screen still works.
