---
status: accepted
---

# The Host can generate a Welcome Banner with AI, as a draft first

A **Welcome Banner** could only be uploaded. The Host wants to make one inside the app, steered by optional words and reference images. **Judges** see the live banner as soon as it is recorded, so a generated picture is held as a private **Banner Draft** until the Host chooses to use it.

[ADR 0005](./0005-peeler-likenesses-and-moment-photos.md) allowed only Portraits and Moments of people to be sent to the AI. **Banner References** are chosen by the Host and may also show people, so they are now allowed too. They are deleted from Storage after each generation, and the request is sent with `store: false`, which Google would otherwise keep for up to 55 days.

[ADR 0010](./0010-judges-see-cartoons-in-the-banner.md) later let the Host put **Cartoon Portraits** and the champion's crown in a banner.

Banners and **Cartoon Portraits** use `gemini-nano-banana-3`. This replaces the Cartoon Portraits row in [ADR 0007](./0007-gemini-model-choices.md).

## Considered Options

- **Save a generated banner straight away**: rejected. Judges would see a misspelt or odd picture, and the previous banner would be deleted.
- **Keep references and words with the Competition**: rejected. It needs a schema change and keeps photos the Host only meant to use once.
- **Edit with `previous_interaction_id`**: rejected. It needs Google to store the request. Sending the draft image with the instruction does the same job.
- **Stay on `gemini-nano-banana-2.1`**: rejected. Nano Banana 3 is generally available at the same price per image.

## Consequences

- Changing a draft re-sends the picture, which adds a small input cost.
- A draft the Host leaves behind is removed on the next generation or when the Competition is deleted.
- Nano Banana 3 can answer with JPEG unless told otherwise, so each request names its output type.
- A real call on 2026-12-23 confirmed `store: false` with this model returns the image directly, with no interaction id. So a banner cannot be resumed by polling; it must finish within one request.
- Existing Cartoon Portraits are not redrawn, so their style may differ slightly from new ones until the Host regenerates them.
- Images carry Google's invisible SynthID watermark.
