# Reveal video is one 10 s clip for the winner plus a 10 s opening, at 720p

Video generation is the dominant cost of a **Reveal**. We cut it to the two clips that matter: a 10 s **Opening Clip** and a 10 s **Podium Clip** for **1st place only**, both at 720p, each generated in a single step. 2nd and 3rd place unmask with the fanfare and a name card. This is roughly 20 s of 720p video per Reveal instead of roughly 80 s of 1080p, and it lets us delete the chained-turn code that long clips needed.

This supersedes the clip length and resolution parts of [ADR 0004](./0004-reveal-web-with-podium-clips.md): "each of the top three places is unmasked by its own short Podium Clip", the 10 s / 20 s / 30 s lengths, and 1080p. The rest of ADR 0004 (a full-screen web presentation, a host-editable script, voices, the fallback when a clip fails) still stands.

## Considered Options

- **Keep three podium clips, drop to 720p only**: rejected. It cuts the price per second but still generates 50 s of video for a family that mostly remembers the winner.
- **Keep clips for the whole podium but shorten them to 10 s each**: rejected. 30 s plus a 10 s opening is still double what we need, and the 2nd and 3rd place unmask already works well without video.
- **Drop the Opening Clip too**: rejected for now. It sets the tone of the show for one short clip. It can be revisited if cost is still a concern.
- **Winner clip and opening only, 10 s each, 720p**: chosen.

## Consequences

- A new Reveal makes two video generations. 2nd and 3rd place use the existing no-clip unmask (fanfare, then the name card), which the player already supports as the fallback for a failed clip.
- Every clip is a single Gemini interaction, so chaining with `previous_interaction_id` and the resumable multi-turn logic are removed. A clip cut off by a request timeout still resumes by polling its stored interaction id. The old `completed_turns` and `last_completed_interaction_id` columns stay for existing rows.
- Existing Reveals with 2nd and 3rd place clips keep working; those clips are simply not part of a new plan.
- Gemini Omni 1.1 Flash supports 720p; check the current per-second price for it at each resolution before quoting savings.
- If the family wants more video later, the one-step clip job makes it cheap to add a clip for another place.
