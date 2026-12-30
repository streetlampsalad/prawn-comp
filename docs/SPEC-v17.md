# Prawn Peeling Judging — Spec (v17): A Results Poster for the Judges

Builds on [SPEC-v16.md](./SPEC-v16.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0016](./adr/0016-ai-drawn-results-poster.md). Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

1. Once judging is **Closed**, the **Judges** never hear how it came out unless they were at the **Reveal**.
2. The **Host** has nothing to send them: the **Ranking** is a table on the dashboard.

## Solution

- A **Results Poster** on the **Results** tab: a tall movie poster with the champion at the top and the other **Peelers** cascading down by place, drawn by AI with their **Cartoon Portraits**.
- The **Host** checks it, then shares it to WhatsApp or downloads it.
- Not changing: scoring, the **Ranking**, the **Reveal**, what a **Judge** sees on their **Invite Link**, or the database.

## User Stories

1. As a **Host**, I want a picture of the final results, so that I can send it to the **Judges** on WhatsApp.
2. As a **Judge**, I want to read it on my phone without zooming, so that I can see who won.
3. As a **Judge**, I want to see the champion first and biggest, so that the result is obvious at a glance.
4. As a **Host**, I want to check every word before sending it, so that nobody's name or score is wrong.
5. As a **Host**, I want to fix one mistake without redrawing, so that a good poster is not lost.
6. As a **Host**, I want earlier posters kept, so that a worse redraw costs me nothing.
7. As a **Host**, I want an out-of-date poster blocked, so that I never send old results.

## Implementation Decisions

### What it says

- The **Competition** name and year, then each ranked **Prawn** in **Ranking** order: place (the winner is "CHAMPION"), **Peeler** name, **Final Score** rounded to a whole number, **Prawn Label** and **Top Pick** count. A count of none is left off.
- **Disqualified** prawns appear only as names in a "Hall of Shame" line.
- A **Peeler** with no **Cartoon Portrait** is drawn as a cartoon prawn, never an invented face. The model takes 14 pictures, so beyond that the lowest placed are drawn as prawns too.

### When it can be drawn

- The **Competition** is **Closed**, at least one ranked **Prawn** has a **Final Score**, and there is no **Shared Place**.

### Drawing

- `gemini-nano-banana-3`, 9:16 JPEG at 2K with high thinking, `store: false`.
- The model draws the whole poster, lettering included. Each attached cartoon is tied to one name, and every line of text is quoted to be copied exactly.
- The **Host** can describe the look, or ask for one change to a poster. A change sends the poster, the cartoons and every fact again.

### Keeping posters

- Files are `{competitionId}/posters/{time drawn}-{fingerprint of the results}.jpg` in the private `reveal-media` bucket. There is no table.
- The newest four are kept. A failed draw removes nothing. Deleting the **Competition** removes them.
- A poster whose fingerprint no longer matches is **out of date**: it cannot be shared, downloaded or changed.

### Sharing

- Share uses the phone's share sheet with the image file. Download is always offered. WhatsApp links cannot carry a picture, so the app sends nothing by itself.

## Testing Decisions

- Unit tests: what the poster says, when it may be drawn, the prompts, the 14-picture limit, the paths and fingerprint, and the Server Action.
- By hand: real posters from the model, and sharing from a phone.
- Not tested: how good the pictures are, and whether the lettering is right. The **Host** checks each poster.

## Out of Scope

- Sending the poster to **Judges** automatically.
- An automatic proof-read of the lettering.
- A public web page for the poster.

## Verification Plan

1. `npm run verify` passes.
2. On a **Closed** competition, draw a poster, compare every word with the list beside it, apply a change and switch between posters.
3. Change a **Host Tie-break** order: earlier posters show as out of date.
4. On a phone over HTTPS, press Share and send it to a WhatsApp chat.
