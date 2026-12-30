---
status: accepted
---

# The AI draws the whole Results Poster, names and scores included

The Host wants a movie poster of the final Ranking to send to the Judges on WhatsApp. Image models can misspell a name, get a number wrong or put a name under the wrong face, which matters on a results poster. The Host was offered a safer design and chose a poster the model draws in one piece, because it looks like a real movie poster.

We reduce the risk and leave the last check to the Host: each attached Cartoon Portrait is tied to one name, every line is quoted to be copied exactly, the app lists those lines beside the poster, a single mistake can be changed without redrawing, and a poster stops being shareable when the results change.

## Considered Options

- **AI art with the app's own text and cartoons on top**: rejected by the Host. Names and scores could never be wrong, but it looks less like one painted poster.
- **An app-made layout with no AI**: rejected. Free and exact, but not the movie poster asked for.
- **A second AI call to proof-read the lettering**: not built. It can be wrong too, and the Host has to look at the poster anyway.
- **A table for posters**: rejected. The file name carries the time drawn and a fingerprint of the results, which is all the app needs.

## Consequences

- The Host must check every poster. Likenesses get less reliable beyond about four faces.
- Peeler names, places, Final Scores, Prawn Labels and Top Pick counts now go to Google, together with the Cartoon Portraits. The request is sent with `store: false`. Real Portraits still are not sent.
- Judges who receive the poster see the cartoons, Past Wins' crown and results, after judging is Closed. This extends [ADR 0010](./0010-judges-see-cartoons-in-the-banner.md).
- A 2K image with high thinking costs more and takes longer than a Welcome Banner, for a job done a few times a year.
- Images carry Google's invisible SynthID watermark.
