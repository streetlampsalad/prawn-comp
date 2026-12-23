# Gemini powers the AI Judge, with the model picked live by the host

> Amended by [ADR 0012](./0012-informed-and-adult-verdicts.md): the AI Judge can also see the submitted Judges' scorecards. Amended by [ADR 0013](./0013-claude-as-a-backup-ai-judge.md): the picker also offers Claude models as a backup.

The optional AI Judge has to look at every prawn's photos and videos and return scores and commentary. We chose the Google Gemini API because it understands video natively and has a free tier, so a once-a-year family event costs next to nothing. The only cost is a `GEMINI_API_KEY` secret on the server.

The model is deliberately **not** hard-coded or kept in a fixed list. New Gemini models ship often, and the host may want to re-judge with a stronger model (e.g. Flash, then Argon) if the first verdict is weak. So the picker fetches `models.list` from Gemini every time it opens and filters it down to models that accept images and video and return text. Each run is stored as its own AI Verdict, recording the model used, so verdicts from different models can be compared and the host chooses which one counts.

## Consequences

- The Gemini API does not expose prices, quotas or rate limits, so the app links to AI Studio instead of showing them. If a model the host picks isn't allowed on their key, the run fails with Gemini's error rather than being blocked up front.
- Hiding unsuitable models depends on matching model names and supported actions, so the filter may need adjusting as Google's naming changes.
- On the free tier, Google may use submitted content to improve its products. We accepted this because the media is prawn photos and videos only.
- Verdicts run in the background so they don't depend on the host keeping the page open. Gemini background execution is preferred, with Next.js `after()` as the fallback (see SPEC-v2).
