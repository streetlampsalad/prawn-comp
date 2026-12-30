# Prawn Peeling Judging — Spec (v15): Peeler Swap after judging

Builds on [SPEC-v14.md](./SPEC-v14.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). This spec **withdraws**, for this one case only, the rule that **Prawns** are locked once **Judging** starts. Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

The **Host** recorded **Peelers** against the wrong **Prawn Labels** and only noticed after the **Competition** was **Closed**. The photos, **Scores** and comments were right for each **Prawn**, but the **Ranking** and **Reveal** named the wrong people, including in the winner's **Podium Clip**. Nothing in the app could correct it.

## Solution

- On a **Closed Competition** the Host can make a **Peeler Swap**: two Prawns exchange their Peelers.
- Only the Peelers move. Nothing is judged again.
- The Host then regenerates the out-of-date parts of the Reveal.
- Not changing: scoring, the **AI Judge**, the **Ranking** order, how the Reveal is generated, or the lock on Prawns during Judging.

## User Stories

### Host

1. As a **Host**, I want to swap the Peelers of two Prawns after judging, so that the results name the right people.
2. As a **Host**, I want every Score, comment, **Top Pick** and **AI Verdict** to stay with its Prawn, so that the **Judges** are not asked to judge again.
3. As a **Host**, I want to see who will own which Prawn before I confirm, so that I don't make a second mistake.
4. As a **Host**, I want only the Reveal parts that name those Peelers to be redone, so that I don't pay for the whole Reveal again.
5. As a **Host**, I want the winner's Podium Clip to star the right Peeler, so that the family sees the right champion.

## Implementation Decisions

- The control is in each Prawn's detail on the Results tab, including for **Disqualified** Prawns.
- The swap is one database function, `host_swap_prawn_peelers`, under the Host-only row policies. It refuses unless the Competition is Closed and both Prawns still have the Peelers the Host saw, so a repeated request cannot swap them back.
- A migration makes "one Prawn per Peeler per Competition" deferrable, so one update can exchange two Peelers. The rule itself is unchanged.
- A hand-edited **Unmask**, finale or Hall of Shame line that names either Peeler loses its hand-edited mark, so that regenerating rewrites it. Only the whole name counts. Other hand edits are kept.
- The Reveal is not regenerated automatically: a Podium Clip costs money and there may be more than one swap to make first. Three Prawns in a muddle take two swaps.
- A **Nominated Judge** stays with the Peeler who nominated them.

## Testing Decisions

- Unit tests: which Reveal parts become out of date after a swap with and without 1st place, that the judging is unchanged, and the Server Action's arguments and refusals.
- By hand against a local database: the swap and each refusal in SQL, and the control in the browser.

## Out of Scope

- Giving a Prawn to a Peeler who has no Prawn in the Competition.
- Swapping during Judging.
- Moving a **Past Win** already recorded for the wrong Peeler. Remove it from the family list and record it again.

## Verification Plan

1. `npm run verify` passes.
2. Apply the migration, then on a Closed Competition swap the winner with another Peeler and check the Ranking.
3. Press **Regenerate Out-of-Date Parts** and check the winner's Podium Clip in **Preview & Edit**.
