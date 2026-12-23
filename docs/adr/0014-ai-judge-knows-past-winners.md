# The AI Judge is told who won past years

Judge Robo-Prawn compared prawns with "2025-A", which means nothing to the family. "Gary's winning 2025 prawn" does. So every **AI Verdict** is now told the name of each past winner from **Past Wins**, alongside their **Reference Prawn**. Until now it never received Past Wins or **Peeler** names ([ADR 0003](./0003-ai-judge-reference-prawns.md), [ADR 0012](./0012-informed-and-adult-verdicts.md)).

This does not tell it who peeled any **Prawn** being judged. Their names are still never sent, and names that **Judges** type into comments are still removed.

## Considered Options

- **Name only years and places** ("the winning 2025 prawn"): rejected as the only form, because the Host asked for names. It is what we use for places other than first, where no name is recorded, and when a year has no Past Win.
- **Swap codes for names only after the model answers**: rejected. The sentences would read badly. We tell the model the names and keep the swap as a safety net.
- **Remove codes from the Judging Guide too**: rejected. The backtest relies on them to hide the tested year.

## Consequences

- Past winners' names now go to Gemini, or to Claude when the Host picks it.
- A past winner is probably peeling this year too. The prompt says the name belongs only to the old prawn, but a model could still guess, so the Host should read a verdict before sharing it.
- A comment can name a past winner in the **Reveal**, which already celebrates them in the Hall of Fame.
- Amends the "never sees peelers or Past Wins" consequence of ADR 0003 and the "Peeler names do not" consequence of ADR 0012.
