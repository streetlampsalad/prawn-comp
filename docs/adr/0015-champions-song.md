# The Champion's Song is an original anthem or the Host's own file

The Host asked for a cover of Queen's "We Are the Champions" with the words changed to suit the prawns, about 30 seconds long, to end the **Reveal**.

We make an **original** celebration anthem instead, with our own words around "champion of the prawns", and let the Host upload any audio file to play in its place. The AI song uses `lyria-3-clip-preview`, which makes a fixed 30-second MP3 with vocals for $0.04.

## Considered Options

- **Have Lyria sing a reworded "We Are the Champions"**: rejected. The song is in copyright, a parody would still copy it, and Google's filter can block the request.
- **Bundle a recording of the Queen song**: rejected. We have no licence to put it in the app. The Host can upload a file they have the right to play.
- **Upload only**: rejected. It leaves the Host to make the song every year.
- **`lyria-4`**: rejected. Its songs cannot be shorter than about 45 seconds, and the finale should stay quick.
- **Have the announcer voice speak a verse**: rejected. It is not a song.

## Consequences

- The champion's name goes to Google in the lyrics. It already does in the Reveal Script and video requests.
- A sung name can be mispronounced. The Host can respell it in the lyrics and make another.
- The model is a preview and may be withdrawn. Uploading still works if it is. Revisit when Google gives it a shutdown date or a stable successor that can make 30 seconds.
- Lyria needs the `v1beta` API and a paid key.
- Adds a row to the model table of [ADR 0007](./0007-gemini-model-choices.md).
