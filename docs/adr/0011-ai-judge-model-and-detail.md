# The AI Judge moves to Gemini 4 Neon, thinks harder and sees videos in more detail

The Host asked for the best model for judging photos and videos. No public benchmark compares the current models on both, so we measured them on the family's own competitions, 2020 to 2025. The **AI Judge** default is now `gemini-4-neon`. This replaces the AI Judge row in [ADR 0007](./0007-gemini-model-choices.md).

Every **AI Verdict** also asks for `high` thinking and `high` video detail (280 tokens a frame instead of 70). Photos were already sent in high detail.

## Results (2026-12-23)

Each year was judged blind, without that year's **Reference Prawns** (`scripts/backtest-ai-judge.mjs --mode new`). Agreement is the mean Spearman rank correlation with the family's order, where 1 is identical.

| Model | Runs | Valid | Winner matches | Agreement | Photo years | Video years | Time | Cost per verdict |
|---|---|---|---|---|---|---|---|---|
| `gemini-4-neon` | 12 | 12 | 8 of 12 | 0.808 | 0.757 | 0.911 | 52 s | US$0.19 |
| Claude Opus 5.6 | 12 | 12 | 8 of 12 | **0.809** | 0.833 | 0.760 | 15 s | US$0.31 |
| `gemini-helium` | 12 | 12 | 6 of 12 | 0.762 | 0.682 | 0.921 | 34 s | US$0.10 |

Two setups were measured only in an earlier round, whose guide still held some hints (see below), and were not repeated to stay within the budget. In that round Neon scored 0.791 and Helium 0.778.

| Model | Runs | Valid | Winner matches | Agreement | Photo years | Video years | Time | Cost per verdict |
|---|---|---|---|---|---|---|---|---|
| `gemini-4-carbon` | 12 | 12 | 8 of 12 | 0.742 | 0.645 | 0.936 | 136 s | US$0.36 |
| `gemini-helium`, old settings | 6 | 6 | 3 of 6 | 0.691 | 0.600 | 0.871 | 31 s | US$0.10 |

The rule for Gemini models was set before the runs: highest agreement wins, but within 0.05 the model with more winner matches wins, then the cheaper one. Neon leads Helium by 0.046 and picked more winners. Carbon tied Neon on winners in the earlier round, at about twice the cost.

**These differences are small.** Six years is little data, and one model's agreement can move by 0.1 between runs. Neon is the best-supported choice, not a proven winner. The higher settings also did better than the old ones, but by an amount that could be chance.

## The earlier backtest leaked the answers

The **Judging Guide** names past winners and losers by label ("2022-B won"). The backtest left out the tested year's pictures but not those sentences, so models were given hints. ADR 0007's figures, and our own first runs, had this leak: Neon scored 0.94 with it.

Hiding only the labels was not enough. The guide still said that one other winner had its tail removed, which gave 2022 away. The backtest now also removes the descriptions that only the tested year explains. The general advice in the guide was still written with all six years in view, so a small hindsight advantage remains, equally for every model. The app was never affected, because a new competition is not in the guide.

## Considered Options

- **`gemini-4-carbon`**: rejected. It is the dearest and slowest and did not agree better. It also put 2020 nearly in reverse once.
- **Stay on `gemini-helium`**: close, and cheaper, but it picked fewer winners. A Host can still choose it.
- **Claude Opus 5.6 as the default**: rejected. (It was later added as a backup the Host can pick: [ADR 0013](./0013-claude-as-a-backup-ai-judge.md).) It had to beat the best Gemini model by at least 0.1 to justify a second provider, and it tied with Neon. It did better on photos and worse on videos, where it only sees 10 frames per Prawn because it cannot take video. It is worth another look if most entries are photos. It ran through the Claude Code CLI on a subscription, which may handle thinking and pictures differently from the API. The cost shown is what the API would have charged.
- **Default thinking and video detail**: rejected. A verdict runs once a year, so a few more cents matter less than missing a leftover leg.

## Consequences

- A verdict takes about a minute and costs about US$0.19. It runs in the background on Google's side, so a slow model can outlast our function's time limit. A run still unfinished after 20 minutes is marked failed.
- Gemini 2.x models reject the thinking setting, so it is left out for them.
- A **Competition** that already used another model keeps it selected. The picker marks the recommended model and offers to switch.
- The backtest covers blind judging only.
- Revisit when Neon gets a shutdown date, or after the 2026 results give a seventh year.
