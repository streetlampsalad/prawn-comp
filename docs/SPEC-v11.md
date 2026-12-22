# Prawn Peeling Judging — Spec (v11): AI-generated Welcome Banners

Builds on [SPEC-v10.md](./SPEC-v10.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0008](./adr/0008-ai-welcome-banner.md). Where this spec contradicts earlier specs, this spec wins. In particular, SPEC-v10's `gemini-nano-banana-2.1` for **Cartoon Portraits** becomes `gemini-nano-banana-3`.

## Problem Statement

1. A **Welcome Banner** can only be uploaded, so a **Competition** without ready-made artwork has none.
2. Making one means leaving the app for a design or AI tool, then coming back to upload it.

## Solution

- The **Setup** tab offers "Generate with AI" beside the upload. Upload is unchanged.
- An optional description and optional **Banner References** guide the picture. A checkbox, on by default, puts the **Competition** name and year in the art.
- The result is a private **Banner Draft**. The **Host** can use it, discard it, start over, or describe a change to edit that same picture. The live **Welcome Banner** is untouched until the **Host** uses a draft.
- Banners and **Cartoon Portraits** use `gemini-nano-banana-3`.
- Not changing: the judge and Reveal pages, the database, or how uploaded banners work.

## User Stories

### Host

1. As a **Host**, I want to generate a **Welcome Banner** without typing or uploading anything, so that every **Competition** can have one quickly.
2. As a **Host**, I want to describe the look I am after, so that the banner suits this year.
3. As a **Host**, I want to attach **Banner References** such as a logo or a photo of the venue, so that the banner feels like ours.
4. As a **Host**, I want to choose whether the name and year are written in the picture, so that I can avoid lettering when the AI gets it wrong.
5. As a **Host**, I want to preview a **Banner Draft** before **Judges** can see it, so that a bad picture is never shown.
6. As a **Host**, I want to ask for a change to a draft, so that a picture I nearly like does not have to be redrawn.
7. As a **Host**, I want my references and words not to be kept, so that family photos do not linger.

## Implementation Decisions

- References are shrunk in the browser and uploaded straight to Storage under `{competitionId}/banner-refs/` in the `prawn-media` bucket (Server Action bodies are capped at 1 MB). They are deleted after generating, whether it succeeds or fails.
- Drafts are stored under `{competitionId}/banner-drafts/`. **Judges** cannot read either folder: the judge policy only allows the live banner and prawn media. Using a draft moves it to `{competitionId}/banner/`.
- Up to 5 references; description and change text up to 1,000 characters.
- Images are 16:9 JPEG at 1K, requested with `store: false`.
- The prompt never includes the venue address, **Peeler** names, **Prawn Labels** or results.
- A change sends the current draft and the instruction as a new request. The previous draft is removed only after the new one is saved.
- **Cartoon Portraits** move to `gemini-nano-banana-3` and ask for PNG output. Existing ones are kept.
- No schema change and no migration.

## Testing Decisions

- Unit tests: the banner prompt (empty input, text on and off, nothing private), input limits and path checks, and the Server Actions (references removed, old draft kept on failure, live banner unchanged until used).
- By hand with a real key: generate with and without references, apply a change, use and discard, and regenerate one **Cartoon Portrait**.
- Not tested: how good the pictures are, which the **Host** judges from the preview.

## Out of Scope

- Keeping references or descriptions for next year.
- A history of earlier drafts.
- Generating banners for anything other than the **Welcome Banner**.

## Verification Plan

1. `npm run lint`, `npm run type-check`, `npm test` and `npm run build` pass.
2. Generate with nothing filled in, then with a description and two references.
3. With a live banner in **Judging**, generate a draft: the invite link still shows the old banner until the draft is used.
4. Both temporary folders are empty after a draft is used or discarded.
5. Regenerate one **Cartoon Portrait** and confirm a square PNG.
