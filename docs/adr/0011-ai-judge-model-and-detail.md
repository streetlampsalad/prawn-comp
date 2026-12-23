# The AI Judge moves to Gemini 4 Neon, thinks harder and sees videos in more detail

The Host asked for the best model for judging photos and videos. No public benchmark compares the current models on both, so we measured them on the family's own competitions, 2020 to 2025. The **AI Judge** default is now `gemini-4-neon`. This replaces the AI Judge row in [ADR 0007](./0007-gemini-model-choices.md).

Every **AI Verdict** also asks for `high` thinking and `high` video detail (280 tokens a frame instead of 70). Photos were already sent in high detail.

## Results (2026-12-23)

Each year was judged blind, without that year's **Reference Prawns** (`scripts/backtest-ai-judge.mjs --mode new`). Agreement is the mean Spearman rank correlation with the family's order, where 1 is identical.

| Model | Runs | Valid | Winner matches | Agreement | Photo years | Video years | Time | Cost per verdict |
|---|---|---|---|---|---|---|---|---|
| `gemini-4-neon` | 12 | 12 | 8 of 12 | **0.791** | 0.718 | 0.936 | 51 s | US$0.19 |
| `gemini-helium` | 12 | 12 | 6 of 12 | 0.778 | 0.704 | 0.925 | 35 s | US$0.11 |
| Claude Opus 5.6 | 12 | 12 | 6 of 12 | 0.764 | 0.763 | 0.765 | 15 s | US$0.32 |
| `gemini-4-carbon` | 12 | 12 | 8 of 12 | 0.742 | 0.645 | 0.936 | 136 s | US$0.36 |
| `gemini-helium`, old settings | 6 | 6 | 3 of 6 | 0.691 | 0.600 | 0.871 | 31 s | US$0.10 |

The rule was set before the runs: highest agreement wins, but within 0.05 the model with more winner matches wins, then the cheaper one. All three Gemini 4 models are within 0.05. Neon and Carbon tie on winners, and Neon costs about half as much.

**These differences are small.** Six years is little data, and one model's agreement can move by 0.1 between runs. Neon is the best-supported choice, not a proven winner. The higher settings also did better than the old ones, but by an amount that could be chance.

## The earlier backtest leaked the answers

The **Judging Guide** names past winners and losers by label ("2022-B won"). The backtest left out the tested year's pictures but not those sentences, so models were given hints. The tested year's labels are now hidden. ADR 0007's figures, and our own first runs, had this leak: Neon scored 0.94 with it and 0.79 without. The app was never affected, because a new competition is not in the guide.

## Considered Options

- **`gemini-4-carbon`**: rejected. It is the dearest and slowest and did not agree better. It also put 2020 nearly in reverse once.
- **Stay on `gemini-helium`**: close, and cheaper, but it picked fewer winners. A Host can still choose it.
- **Claude Opus 5.6**: rejected. It had to beat Neon by at least 0.1 to justify a second provider, and it came in slightly behind with fewer winners. It did a little better on photos and clearly worse on videos, where it only sees 10 frames per Prawn because it cannot take video. It ran through the Claude Code CLI on a subscription, which may handle thinking and pictures differently from the API. The cost shown is what the API would have charged.
- **Default thinking and video detail**: rejected. A verdict runs once a year, so a few more cents matter less than missing a leftover leg.

## Consequences

- A verdict takes about a minute and costs about US$0.19. It runs in the background on Google's side, so a slow model can outlast our function's time limit. A run still unfinished after 20 minutes is marked failed.
- Gemini 2.x models reject the thinking setting, so it is left out for them.
- A **Competition** that already used another model keeps it selected. The picker marks the recommended model and offers to switch.
- The backtest covers blind judging only.
- Revisit when Neon gets a shutdown date, or after the 2026 results give a seventh year.
