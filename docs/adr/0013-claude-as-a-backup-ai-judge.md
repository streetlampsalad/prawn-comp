# Claude is a backup for the AI Judge

Robo-Prawn judges once a year, live. If Gemini is down, out of credit or refuses that day, there is no second chance. [ADR 0011](./0011-ai-judge-model-and-detail.md) tested Claude Opus 5.6 and found it level with the winner, `gemini-4-neon`, so it is a proven stand-in.

The **Host** can now pick a Claude model in the same picker. `gemini-4-neon` stays the default. Claude gets the same prompt and its answer passes the same checks, so an **AI Verdict** means the same whichever provider wrote it. This amends ADR 0011, which left Claude out of the app.

## Considered Options

- **Switch to Claude automatically when Gemini fails**: rejected. The Host should know who judged, and a silent second run costs money. A failed verdict already offers "Pick another model".
- **Use the Host's Claude subscription**: not possible. Its token only works in Claude Code. The app needs an API key from the Claude Console.
- **Claude's own fallback to a second Claude model after a refusal**: rejected. The verdict would name a model that did not write it.
- **Cut videos into frames in the Host's browser at upload**: rejected. Videos already uploaded would have no frames, and every upload would pay for a backup that is rarely used.
- **ffmpeg from `ffmpeg-static`**: rejected. It downloads its program from GitHub during install, so a GitHub fault could break a deploy. `@ffmpeg-installer/ffmpeg` ships it inside the npm package. Its ffmpeg 4.1 is old, but the only videos it opens are ones the Host uploaded.
- **Claude for the Reveal script too**: rejected. The voice, clips and pictures need Gemini anyway.

## Consequences

- A Claude verdict costs about US$0.31 and is billed to a separate account, which needs its own credit.
- Claude only sees up to 10 frames of each video. In the backtest it did worse than Neon on videos (0.760 against 0.911) and better on photos.
- Only Claude Opus 5.6 was tested. The picker says so for the others.
- Claude has no background mode. If the server stops part way, the verdict is lost and is marked failed after 5.5 minutes.
- Claude Opus 5.6 keeps requests for 30 days. That includes Prawn pictures and, in an **Informed Verdict**, the Judges' names and comments.
- ffmpeg adds about 68 MB to each Host competition page's function, which has a 250 MB limit. It must be listed in `next.config.ts` to be deployed.
- `scripts/backtest-claude.mjs` keeps its own copy of the Claude request, because plain Node cannot import the app's TypeScript.
