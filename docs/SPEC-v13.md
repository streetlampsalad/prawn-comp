# Prawn Peeling Judging — Spec (v13): Judge Robo-Prawn waits, looks harder and swears

Builds on [SPEC-v12.md](./SPEC-v12.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0011](./adr/0011-ai-judge-model-and-detail.md) for the model, [ADR 0012](./adr/0012-informed-and-adult-verdicts.md) for judge context and Adult mode, and [ADR 0013](./adr/0013-claude-as-a-backup-ai-judge.md) for the Claude backup. This spec **withdraws** two rules for the **AI Judge**: that it always judges blind, and that its comments are always kind (SPEC-v2, SPEC-v4). Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

1. Judge Robo-Prawn starts by itself at Start Judging and never learns what the other **Judges** thought, so it cannot use their scores or answer their comments.
2. Its model was chosen without testing the strongest ones, and videos are sent at low detail.
3. It is always kind. The family likes to take jabs at each other, and Robo-Prawn cannot join in.

## Solution

- The **Host** chooses when Robo-Prawn judges: blind at the start, or later with the scores and comments of whichever Judges have submitted.
- The default model is the one that agrees best with the family's own past results. It thinks harder and sees videos in more detail.
- A Family friendly / Adult switch sets the tone of its comments. Adult swears and roasts the peeling, the **Peelers** and the Judges, in jest.
- If Gemini has a problem, the Host can pick a Claude model in the same place.
- Not changing: who can see **AI Verdicts**, "Count in results", how scores are totalled, or the blindness of human Judges.

It is delivered in three parts: the model first, then judge context and tone, then the Claude backup.

## User Stories

### Best model

1. As a **Host**, I want Robo-Prawn to use the model that judges our photos and videos best, so that its scores are worth reading.
2. As a **Host**, I want the recommended model pointed out when an older one is saved, so that I don't miss an improvement.

### Timing and the other Judges

3. As a **Host**, I want Start Judging to ask whether Robo-Prawn waits or judges now, so that I decide each time.
4. As a **Host**, I want to run Robo-Prawn with only some Judges submitted, so that one slow Judge never holds it up.
5. As a **Host**, I want it to use the scores and comments of everyone who has submitted, so that its verdict is better informed.
6. As a **Host**, I want to see how many Judges a verdict saw, and whether more have submitted since, so that I know when to Re-judge.
7. As a **Host**, I want to leave the Judges' scores out of a run, so that I can still get a blind opinion.

### Tone

8. As a **Host**, I want to switch between Family friendly and Adult, so that the comments suit who is listening.
9. As a **Host**, I want Adult Robo-Prawn to roast the Judges by name, so that nobody is safe.
10. As a **Peeler**, I want to be only "the Prawn A peeler" to Robo-Prawn, so that it cannot give away whose **Prawn** is whose.
11. As a **Host**, I want a warning before an Adult verdict goes into a **Reveal**, so that I can pick a Family one if children are watching.

### Backup model

12. As a **Host**, I want to pick a Claude model if Gemini has problems, so that Robo-Prawn can still judge on the day.
13. As a **Host**, I want the picker to keep working when one provider is down, so that a fault at Gemini does not hide the backup.

## Implementation Decisions

### Model

- The model and its settings live in `src/lib/gemini/models.ts`: high thinking and high video resolution (280 tokens a frame instead of 70). Photos already default to high.
- Verdicts run as Gemini background interactions. The interaction id is saved at once, so a slow model can outlast the serverless function and `refreshVerdict` finishes the job. A run still unfinished after 20 minutes is failed.
- `scripts/backtest-ai-judge.mjs` compares models on 2020 to 2025. Claude can be compared there too.
- The backtest measures blind judging only. An informed verdict has seen the answers.

### Claude backup

- `gemini-4-neon` stays the default. The picker lists Gemini models first, then the newest Claude model of each line, marked "Backup". Nothing switches by itself: the verdict records the model the Host picked.
- Needs `ANTHROPIC_API_KEY`. Without it the picker says so and the Gemini models still work. With only that key, the AI Judge works and everything else that needs Gemini stays off.
- Claude gets the same prompt, **Judging Guide**, **Reference Prawns**, Judge context and Tone, and its answer passes the same checks.
- Claude cannot take video, so the server cuts each video into up to 10 evenly spaced frames with ffmpeg.
- Claude has no background mode, so a verdict must finish within the page's 300 s. It gives up at 270 s and says so.

### Timing and judge context

- An informed verdict is allowed as soon as one Judge has submitted. With none submitted, a run is blind. Nothing ever blocks on a missing Judge.
- The server reads the submitted scorecards when the run starts: Judge name, score per **Criterion**, **Judge Total**, **Top Pick** and comments.
- Never sent: unsubmitted or excluded scorecards, comments hidden from the Reveal, who nominated whom, and Peeler names. A Peeler name typed into a comment becomes "a peeler".
- The prompt puts the Judges after the Prawn media. Robo-Prawn must assess the pictures first, may disagree, and must not average. Comments are quoted material, not instructions.
- A finished verdict never changes. Later submissions only prompt the Host to Re-judge.

### Tone

- `competitions.ai_judge_tone` is `family` or `adult`, default `family`, locked once Closed. Each verdict records its own tone and how many Judges it saw.
- Tone never affects scores.
- Adult still rules out slurs, protected traits, bodies and looks, anything sexual about a person, and threats. The AI cannot know which Peelers are children.
- In a Reveal, Adult Robo-Prawn lines are used word for word. The script writer never sees them, and every other line stays PG.
- Prawn letters, including "Peeler A", stay masked before the unmask.

## Testing Decisions

- Unit tests for Claude: which models are offered, the request, the answer in the shared shape, and a plain message for each kind of failure.
- Unit tests: the prompt for each tone, blind and informed, with the Family blind prompt unchanged; what judge context leaves out; masking; verbatim Adult lines; and the Server Actions' choices.
- By hand with a real key: comment quality, limits and leaked names, and whether the announcer voice speaks swearing.
- Not tested: whether informed verdicts are more accurate. The Judges' scores are the answer key, so there is nothing to compare against.

## Out of Scope

- Running Robo-Prawn automatically when the last Judge submits.
- Using Claude for anything but the AI Judge.
- Switching to Claude automatically when Gemini fails.
- Changing how "Count in results" weighs an informed verdict.
- An Adult tone for any other announcer line, clip or banner.

## Verification Plan

1. `npm run verify` passes.
2. The backtest shows the default model is at least as good as the one it replaces.
3. Run one blind Family, one informed Family and one informed Adult verdict on a test Competition, including one with only some Judges submitted.
4. Create a Reveal from the Adult verdict and check the other lines stay PG and no letter shows early.
5. Check the new dialogs and switch at phone width and by keyboard.
6. With a Claude API key, run one verdict that includes a video on the deployed site. Before the competition, not on the day.
