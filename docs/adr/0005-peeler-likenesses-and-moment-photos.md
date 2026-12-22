---
status: accepted
---

# Peeler likenesses and competition-day photos may be sent to the AI

ADR 0004 said no photos of people would be stored or sent to the AI, which kept family faces private but left the Reveal with nobody in it but prawns. The Host now wants peelers to appear as cartoons in the clips and wants competition-day photos (outfits, the morning present hand-out) to feed the commentary. So we now allow two kinds of people images, both Host-only and never shown to judges (but see [ADR 0010](./0010-judges-see-cartoons-in-the-banner.md) for cartoons in the Welcome Banner):

- an optional **Portrait** per peeler, turned once into a Host-approved **Cartoon Portrait**;
- **Moment** photos and videos.

This replaces the "no photos of people" consequence of ADR 0004. The rest of ADR 0004 still stands. [ADR 0008](./0008-ai-welcome-banner.md) later added a third kind: **Banner References**.

## Consequences

- Video generation uses the **Cartoon Portrait** as its reference image, never the real photo. The real photo goes to the AI only when the cartoon is drawn, so every year's clips look the same.
- Moment media is sent to the text model so the script can describe it. It is not used as a video reference.
- Omni Flash blocks images of certain recognisable (famous) people, and blocks images of minors in the EEA, Switzerland and the UK. The Host is in Australia, so family photos, including children, are accepted. If a cartoon or clip is refused, the Reveal falls back to the plain web unmask.
- A cartoon likeness must never appear before that peeler's **Unmask**, except in the Opening Clip line-up, where everyone appears together and nothing about placings is given away.
