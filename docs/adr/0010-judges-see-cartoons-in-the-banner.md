---
status: accepted
---

# Judges may see cartoons and the champion's crown in the Welcome Banner

The Host wants the generated **Welcome Banner** to feel like the family's own competition: the **Peelers** as their **Cartoon Portraits**, with last year's winner wearing a crown. **Judges** see the banner, and until now they never saw cartoons ([ADR 0005](./0005-peeler-likenesses-and-moment-photos.md)) or **Past Wins**.

We allow both in the Welcome Banner only, and only when the Host ticks them. ([ADR 0016](./0016-ai-drawn-results-poster.md) later added the Results Poster, sent after judging is Closed.) Judging stays blind because what Judges score is a **Prawn** under a **Prawn Label**, and nothing in the banner connects a person to either. Who is competing is no secret: every **Nominated Judge** was chosen by a Peeler. The **AI Judge** still receives neither.

## Considered Options

- **Keep people out of the banner**: rejected. It is what the Host asked for, and the family would see nothing of itself.
- **Cartoons but no crown**: rejected. The champion is family knowledge, and a crown says nothing about this year's prawns.
- **Keep the ban and hide the banner from Judges**: rejected. Greeting Judges is what the banner is for.

## Consequences

- A Judge may be reminded who won before and judge generously or harshly because of it. They cannot act on it without knowing the labels.
- Each **Peeler** is drawn peeling a prawn on their own plate, as the family peels. The prompt asks for every prawn and plate to look alike and unmarked, so the picture cannot suggest whose **Prawn** is whose. The model can still get this wrong, so the Host checks the **Banner Draft** before using it.
- Cartoons are now sent to the AI a second way, beside the Reveal clips. The real **Portraits** still are not.
- This adds one exception to the "never shown to judges" rule in ADR 0005 and extends [ADR 0008](./0008-ai-welcome-banner.md), which sent only the Host's chosen **Banner References**.
