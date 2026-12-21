# The Reveal is a web presentation with a separate AI clip for each podium place

The family watches the **Reveal** together on the lounge-room TV. It has to be suspenseful and funny, and it has to show the real Ranking, judge comments, scores and Past Wins accurately. We chose a full-screen web presentation inside the app, which the host steps through by keyboard or clicker. Gemini writes and voices a host-editable **Reveal Script**. Each of the top three places is unmasked by its own short **Podium Clip** made with Gemini Omni Flash. _(The clip-per-place, clip length and 1080p resolution parts are superseded by [ADR 0006](./0006-leaner-reveal-video.md): only 1st place gets a 10 s clip, at 720p.)_ This gives exact data, suspense the host controls, and video flair where it counts.

## Considered Options

- **One fully AI-generated video**: rejected. Gemini Omni 1.1 Flash makes clips of 3–10 s and can only extend them to 40 s. The longer-running Veo 3.1 preview was shut down on 22 Oct 2026. A full Reveal would mean stitching many clips together. Video models can also garble names and numbers, the timing is fixed so the host can't hold a drumroll, and the host would have to watch it all to check it.
- **AI-generated Google Slides**: rejected. The Slides API can't create animations or transitions, so every year would need hand-built motion in a template. Prawn videos are also awkward to show in Slides.
- **One 40 s clip covering all three podium places**: rejected in favour of a clip per place. With one clip per place, the host keeps control of the pacing between places, each clip can be up to 40 s, and one failed clip doesn't break the others.

## Consequences

- Each Podium Clip stars the prawn (its photo as a reference image), with the Peeler's name as on-screen text. No photos of people are stored or sent to the AI. _(Replaced by [ADR 0005](./0005-peeler-likenesses-and-moment-photos.md).)_
- Any Podium Clip that fails or is missing falls back to the standard web animation for that place, so the Reveal can always be played.
- Video and voice generation run as resumable background steps, following the AI Verdict job pattern. These models may need a paid Gemini tier, unlike the free-tier AI Judge in ADR 0002.
- The Omni model named above (and in the title of this ADR's clip section) is now `gemini-omni-1.2-flash`; see [ADR 0007](./0007-gemini-model-choices.md).
