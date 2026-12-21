# Prawn Peeling Judging — Spec (v10): Current Gemini Models

Builds on [SPEC-v9.md](./SPEC-v9.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decision: [ADR 0007](./adr/0007-gemini-model-choices.md). Where this spec contradicts earlier specs, this spec wins. In particular:

- The **Podium Clip** and **Opening Clip** model named in SPEC-v5 and SPEC-v9 (`gemini-omni-1.1-flash`) becomes `gemini-omni-1.2-flash`.
- SPEC-v4's note that `gemini-4-argon` is a model the **Host** may pick no longer applies: that model is retired.

## Problem Statement

1. **Reveal video is on a retired model.** `gemini-omni-1.1-flash` shut down on 2026-12-10 and only works because Google routes it to Omni 1.2. The Omni docs also deprecate the `<IMAGE_REF_n>` tags our video prompts rely on.
2. **The AI Judge picker does not recognise Gemini 4 names.** The models are named (`carbon`, `neon`, `helium`, `hydrogen`), not numbered, so `gemini-helium` sorts to the bottom and the others have no tier.
3. **Model ids are scattered** across the code, so every retirement or price change is a search-and-replace.
4. **Cost is about to change.** `gemini-3.8-flash` doubles in price on 2027-01-01.

## Solution

- One registry (`src/lib/gemini/models.ts`) names the model for every feature. Call sites and the **Reveal** prompt builders read from it.
- Video moves to `gemini-omni-1.2-flash`. Video prompts describe each attached image by position and role instead of using `<IMAGE_REF_n>` tags, and are rebuilt from the images that actually loaded.
- The AI Judge picker understands the Gemini 4 family and prefers the configured default.
- The default AI Judge model and the cheaper Lite model for the script are chosen by measurement (backtest and a side-by-side read), not assumed. Result: `gemini-helium` for the judge, `gemini-3.5-flash-lite` for the script, and the Location Briefing stays on `gemini-3.8-flash` because the Lite model cannot combine Search and Maps.
- Not changing: the Interactions API usage, single 10 s 720p clips, `gemini-3.8-flash-tts` for the announcer, `gemini-nano-banana-2.1` for Cartoon Portraits.

## User Stories

### Host

1. As a **Host**, I want the **Reveal** video to keep working after Google retires an older video model, so that the **Opening Clip** and **Podium Clip** are still generated.
2. As a **Host**, I want the newest Gemini models listed first in the AI Judge model picker, so that I can pick a current model without scrolling.
3. As a **Host**, I want the default AI Judge model to be the cheapest one that still agrees with past results, so that re-judging costs little.
4. As a **Host**, I want the Reveal script to use a cheaper model when the output is just as good, so that a Reveal costs less.

### Maintainer

5. As a maintainer, I want every Gemini model id in one file, so that a retirement or price change is a one-line edit.

## Implementation Decisions

- `src/lib/gemini/models.ts` exports `GEMINI_MODELS` (`judgeDefault`, `revealScript`, `locationBriefing`, `tts`, `video`, `cartoonPortrait`) and `normalizeModelId`. `REVEAL_PODIUM_CLIP_MODEL_ID` and `PEELER_CARTOON_PORTRAIT_MODEL_ID` in `reveal.ts` read from it. `scripts/backtest-ai-judge.mjs` cannot import TypeScript, so its default model is kept in step by hand.
- `buildPodiumClipPrompts` takes `hasCartoonPortrait` and `hasPrawnPhoto`. `buildOpeningClipPrompts` describes the line-up by count. The clip job rebuilds the prompt when a reference image failed to load.
- `domain.ts` ranks the Gemini 4 family explicitly (carbon, then neon, then helium and hydrogen) above Gemini 3 models, and `selectDefaultJudgeModel` prefers `GEMINI_MODELS.judgeDefault` when it is listed.
- The Cartoon Portrait request sends `response_format: { type: 'image', aspect_ratio: '1:1', image_size: '1K' }`.
- No schema change and no migration. Clip fingerprints do not include the model, so existing ready clips are kept.
- The SDK stays on `@google/genai` 2.30.0, which meets the documented minimum. A 3.x upgrade is a separate change.

## Testing Decisions

- Unit tests: Gemini 4 sort order (including `gemini-helium`), default selection, the model registry, and video prompts for every combination of loaded reference images (no `<IMAGE_REF_n>` tags).
- By hand with a real key: one verdict, one **Reveal** with both clips, one Cartoon Portrait.
- Not tested: output quality of the models, which is judged by the backtest and by reading.

## Out of Scope

- Flex inference, Batch, and explicit caching (see ADR 0007).
- Moving the announcer voice to a Lite TTS model.
- Upgrading the SDK to 3.x.

## Verification Plan

1. `npm run lint`, `npm run type-check` and `npm test` pass.
2. The AI Judge picker lists Gemini 4 models first and pre-selects the configured default.
3. Generate a **Reveal**: both clips use `gemini-omni-1.2-flash` (`reveal_clips.model_id`), are 10 s at 720p, and show the prawn and cartoon correctly.
4. Done: backtest for `gemini-3.8-flash`, `gemini-helium` and `gemini-3.5-flash-lite`; numbers are in ADR 0007 and `judgeDefault` is `gemini-helium`.
5. Done: script and briefing compared on `gemini-3.5-flash-lite` and `gemini-3.8-flash`; `revealScript` moved, `locationBriefing` kept (see ADR 0007).
6. Regenerate one Cartoon Portrait and confirm a square 1K image.
