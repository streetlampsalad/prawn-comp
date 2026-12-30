# The AI Judge may see the other Judges' scorecards and may swear

> Amended by [ADR 0014](./0014-ai-judge-knows-past-winners.md): past winners' names are now sent. [SPEC-v14](../SPEC-v14.md) also softens the Adult tone and mentions a Judge only when way off.
> [SPEC-v16](../SPEC-v16.md) shortens a long Adult comment to one sentence for the Reveal. The family-friendly script writer still never sees it.

The Host wants Judge Robo-Prawn to use what the other **Judges** thought, and to join in when the family takes jabs at each other. Until now it was always blind ([ADR 0002](./0002-gemini-ai-judge.md)) and always kind ([ADR 0003](./0003-ai-judge-reference-prawns.md)). This amends both.

An **AI Verdict** can now be an **Informed Verdict**: it is shown the scores and comments of every Judge who has submitted when it starts, however many that is. The Host chooses for each run, and a **Blind Verdict** is still available. "Blind" now means blind to the other Judges. No verdict ever knows who peeled which **Prawn**.

A **Tone** setting on the **Competition** makes comments Family or Adult. Adult verdicts swear and roast the peeling, the Peelers (only ever as "the Prawn A peeler") and the Judges by name. Tone never changes a score.

## Considered Options

- **Wait until every Judge has submitted**: rejected. One slow Judge would hold up Robo-Prawn, so it runs with whoever is in.
- **Start by itself when the last Judge submits**: rejected. The Host may want it earlier, and cannot tell it who is not coming.
- **Send real Peeler names so the roasts are personal**: rejected. The comments would tie a person to a Prawn before the **Reveal**.
- **Have the Reveal's script writer clean up Adult lines**: rejected. The Host asked for them as written, and rewriting removes the joke.
- **Make the whole Reveal Adult**: rejected. Adult is for Robo-Prawn alone, so the other announcer lines stay suitable for everyone.

## Consequences

- An Informed Verdict is not an independent opinion. Counting one in results partly counts the Judges twice, and the app says so.
- Its accuracy cannot be backtested, because the Judges' scores are the answer key. Model choice rests on Blind Verdicts ([ADR 0011](./0011-ai-judge-model-and-detail.md)).
- Judge names and comments now go to Gemini, or to Claude when the Host picks it ([ADR 0013](./0013-claude-as-a-backup-ai-judge.md)). Comments hidden from the Reveal, who nominated whom, and Peeler names do not. Names are removed by matching the Peelers list, so a nickname that is not in it can get through.
- A Judge could type an instruction into a comment. Comments are quoted and marked as material, and the scores are still validated, but a determined joker might sway a comment.
- The Adult prompt rules out slurs, protected traits, bodies and looks, anything sexual about a person, and threats. A model can still misjudge, so the Host should read an Adult verdict before sharing it.
- A Reveal that may swear opens on an 18+ warning, however it is opened. That includes saved lines from an earlier Adult verdict that have not been regenerated.
- Adult lines skip the script writer, so masking Prawn letters is up to code. It now also catches "Peeler A" and "the Prawn A peeler".
