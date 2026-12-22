# Prawn Peeling Judging — Spec (v12): Personalised Welcome Banners

Builds on [SPEC-v11.md](./SPEC-v11.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0010](./adr/0010-judges-see-cartoons-in-the-banner.md). This spec **withdraws** two rules for the **Welcome Banner** only: that **Judges** never see **Cartoon Portraits** (SPEC-v6 story 27) and never see **Past Wins** (SPEC-v3 story 42, SPEC-v5 story 67). Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

A generated **Welcome Banner** knows only the **Competition** name, year and **Location** nickname. Everything that makes the family's competition its own has to be typed or attached by hand, although the app already holds much of it.

## Solution

- "Generate with AI" gains checkboxes that pull in what the app already knows: each **Peeler**'s **Cartoon Portrait**, the **Reigning Champion**'s crown, the **Location** nickname and the **Rules**.
- Peelers with a **Prawn** in the Competition start ticked, as does the Location. The crown and Rules start unticked.
- Not changing: the description, **Banner References**, the **Banner Draft** flow, the judge and Reveal pages, or the database.

## User Stories

### Host

1. As a **Host**, I want to tick which **Peelers** appear as their cartoons, so that the banner shows our family.
2. As a **Host**, I want this year's Peelers ticked for me, so that the usual banner takes no setting up.
3. As a **Host**, I want to crown the **Reigning Champion**, so that the banner carries on the rivalry.
4. As a **Host**, I want the Rules to inspire the picture without being lettered into it, so that it feels like ours without misspelt text.
5. As a **Host**, I want to leave the Location out, so that a banner can have any setting.
6. As a **Host**, I want to type a tagline to be written in the picture, so that the banner can taunt the field.

### Judge

7. As a **Judge**, I want the banner never to connect a Peeler to a **Prawn**, so that my scoring stays blind.

## Implementation Decisions

- The default look is a fiercely contested championship poster: game faces and rivalry, not a happy family photo, and still family friendly. The **Host**'s description overrides it.
- **Peelers** are always drawn peeling with a knife and fork, never their hands, which is the family's rule.
- Each Peeler has their own plate. Every drawn prawn and plate looks alike and unmarked, so the picture cannot suggest whose **Prawn** is whose.
- A tagline has its own checkbox, off by default. It is up to 80 characters and is lettered in the picture, with or without the name and year. No other words are allowed. It is not kept, like the description.
- The browser sends Peeler ids and switches. The Server Action reads the cartoons, Past Wins, nickname and Rules itself.
- Cartoons are attached before Banner References, and the prompt says which is which by position. No Peeler name, **Prawn Label** or address is in the prompt.
- The **Reigning Champion** is the latest Past Win strictly before the Competition's year, so this Competition's winner can never show. The crown needs that Peeler ticked. Their cartoon is attached first, and nobody else is drawn with a crown, even if their portrait has one.
- At most 9 Peelers, because the model takes 14 images and 5 are kept for references. The model keeps about 4 likenesses well, so the panel says so above 4.
- Pictures are sent inline, at most 14.5 MB in all, under Gemini's 20 MB request limit.
- Rules are trimmed to 1,500 characters, and only the last saved Rules are used.
- A ticked Peeler whose cartoon cannot be read fails the generation. Nobody is silently left out.
- A change to a draft sends only the draft and the instruction.
- No schema change and no migration.

## Testing Decisions

- Unit tests: the prompt with each option, the image numbering, the champion's year boundary, the Peeler limits, and the Server Action's order, refusals and size limit.
- By hand with a real key: how good the likenesses are with 4 and with 7 Peelers, and that no Rules text or names appear.

## Out of Scope

- Sending criteria, **Moments**, Peeler names or any part of the address.
- Remembering the ticks between visits.
- Using cartoons or Past Wins anywhere else Judges can see.

## Verification Plan

1. `npm run verify` passes.
2. Generate with the default ticks, with everything ticked, and with nothing ticked.
3. Check the picture has no names, plate letters or Rules text.
4. Check the panel at phone width and with the keyboard.
