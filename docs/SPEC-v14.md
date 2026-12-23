# Prawn Peeling Judging — Spec (v14): Judge Robo-Prawn is more fun and judges the prawns

Builds on [SPEC-v13.md](./SPEC-v13.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0014](./adr/0014-ai-judge-knows-past-winners.md) for past winners' names. This spec **withdraws** the rule that the **AI Judge** never receives **Past Wins** (SPEC-v3, SPEC-v4, SPEC-v5), and SPEC-v13's savage Adult **Tone** that roasts the other **Judges**. Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

The **Host** ran the first Adult **AI Verdict** and found:

1. Its comments were closer to insults than playful ribbing.
2. Every comment went after the other Judges, including for not writing comments, which are optional. The prawns should be the main subject.
3. It called past prawns by codes such as "2025-A", which nobody remembers.

Two things to protect: its own judgement should count for far more than the other Judges' scores, and its scores should stay well spread with a clear **Top Pick**.

## Solution

- Adult becomes cheeky, with about one swear per comment. The joke is on the prawn, and it finds something to like.
- A Judge is mentioned only when way off, in either Tone.
- Past prawns get friendly names, such as "Gary's winning 2025 prawn" or "the last-place 2024 prawn".
- It scores from the pictures first. The Judges can move a score by 1 point at most.
- Not changing: the model, how scores are counted, what is never sent about this year's **Peelers**, or the Family blind persona and scoring rules.

## User Stories

1. As a **Peeler**, I want an Adult comment to be something I can laugh at, so that nobody feels insulted.
2. As a **Host**, I want the comments to be about the prawns, so that the verdict judges the competition.
3. As a **Judge**, I want Robo-Prawn to mention me only if I was way off, and never for skipping a comment, so that optional stays optional.
4. As a **Host**, I want past prawns named in a way the family remembers, so that the comparisons mean something.
5. As a **Host**, I want its own view of the pictures to decide its scores, so that it is a separate opinion.
6. As a **Host**, I want its scores to stay spread out with a clear Top Pick, so that the result is interesting.

## Implementation Decisions

- "Way off" means a **Criterion** score 4 or more points from Robo-Prawn's own, or a comment that contradicts what is plainly in the picture. At most one Judge per Prawn comment and one in the overall commentary.
- Every run is told each **Reference Prawn**'s friendly name and never to write its code. The **Judging Guide** still uses codes, so any code left in an answer is swapped in code before it is saved.
- Winners' names come from Past Wins and the Peelers list. If they cannot be read, or a year has none, the name is left off.
- These are prompt instructions, so the model can still slip. Only the code swap is guaranteed.

## Testing Decisions

- Unit tests: the friendly names, the code swap, the Judge-mention, score-movement and spread rules for each Tone, no Judge rules in blind runs, no harsh words left in the Adult prompt, and the Family blind persona unchanged.
- By hand with a real key: tone, how often Judges come up, and how far an informed verdict's scores move from a blind one's.

## Out of Scope

- Changing Verdicts already saved. Re-judge to get the new behaviour.
- The Reveal script writer's own tone.
- Enforcing the score limit in code, which would need a blind run alongside every informed one.

## Verification Plan

1. `npm run verify` passes.
2. On a past year's photos with made-up scorecards, run Adult informed, Adult blind and Family informed. Check tone, Judge mentions, names, spread and score movement.
3. Re-judge the real Competition and read the comments.
