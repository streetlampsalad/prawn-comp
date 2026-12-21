# Codebase Audit

Audit of the Prawn Peeling Judging app at commit `85e2259`. Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). This is a findings document plus a phased roadmap. **No app code was changed.** Each phase below is meant to become its own SPEC (see [SPEC-v8.md](./SPEC-v8.md) for the format) and its own PR.

Line numbers refer to commit `85e2259` and will drift.

## Decisions already made

These were settled with the Host before writing this audit:

| Topic | Decision |
|---|---|
| Reveal video cost | 720p. Podium Clip for **1st place only**, 10s, single turn. **Opening Clip** kept, shortened to 10s. About 20s of 720p video per Reveal instead of about 80s of 1080p. |
| 2nd / 3rd unmask | Use the existing no-clip path (fanfare, then the Name Card straight away). |
| Clip code | Remove multi-turn chaining. Merge the podium and opening clip jobs into one single-turn job. Keep the DB columns so old rows still load. |
| Spec Kit | **Not adopted.** Formalize the existing SPEC-vN / ADR / GLOSSARY flow instead. |
| TanStack Query | **Not adopted.** Fix the data flow with RSC scoping and React 19 `useOptimistic`. |
| Host dashboard | Stage tabs as nested routes with a shared header. Tab map below. |
| Order | Cost and performance first. |

## Summary

The app is in good shape functionally and the pure domain logic is well tested. The problems are cost, refresh churn and size:

1. **Reveal video is the biggest Gemini cost** and most of it is avoidable (1080p, 80s per Reveal, all of it re-billed on "Regenerate entire Reveal").
2. **The host page reloads constantly while a Reveal generates.** Clip jobs write a heartbeat every 2.5s, and each write triggers a full `router.refresh()` that re-runs 16 queries and re-signs every media URL.
3. **One 4,978-line client component** holds roughly 12 stacked sections and five dialogs. This is the main usability and maintainability problem on the host side.
4. **No CI, hand-cast DB types, a boilerplate README, and a 3,860-line actions file.**

### Ranked findings

| # | Finding | Area | Impact | Effort | Phase |
|---|---|---|---|---|---|
| 1 | Podium/Opening clips are 1080p and about 80s per Reveal | Gemini cost | High | Low | 2 |
| 2 | "Regenerate entire Reveal" deletes every clip and re-bills unchanged video | Gemini cost | High | Low | 1 |
| 3 | Clip heartbeat writes cause a near-continuous `router.refresh()` storm | Performance | High | Low | 1 |
| 4 | Verdict prompt order defeats Gemini prefix caching | Gemini cost | Medium | Low | 1 |
| 5 | Verdict re-uploads all media and re-downloads Reference Prawns every run | Gemini cost / latency | Medium | Medium | 1 |
| 6 | Host page reloads all 16 queries on every refresh | Performance | Medium | High | 3 |
| 7 | Host page is one 4,978-line component with about 12 stacked sections | UX / maintainability | High | High | 3 |
| 8 | Location Briefing re-runs search and maps grounding on every regenerate | Gemini cost | Low | Low | 1 |
| 9 | AI verdict polls a server action every 4s despite realtime | Performance | Low | Low | 1 |
| 10 | No optimistic updates; every mutation waits for a server round trip | UX | Medium | Medium | 3 |
| 11 | No CI | Process | Medium | Low | 0 |
| 12 | Gemini retry/poll loop copy-pasted five times; podium and opening jobs about 90% duplicated | Maintainability | Medium | Medium | 2, 4 |
| 13 | DB row types hand-cast with `as`; `actions.ts` is 3,860 lines | Maintainability | Medium | Medium | 4 |
| 14 | README is the create-next-app boilerplate | Docs | Low | Low | 0 |

## Findings

### 1. Gemini cost

The AI features are: Reveal script (text), announcer TTS, Podium and Opening video (Omni Flash), Cartoon Portraits (image), Location Briefing (text with grounding), and the AI Verdict (multimodal text). Video is by far the heaviest per call.

**1.1 Video length and resolution** (`src/lib/competition/reveal.ts`)
- `computeTargetClipSeconds` returns 30 / 20 / 10 seconds for 1st / 2nd / 3rd (`reveal.ts:354`). The Opening Clip is 20s (`reveal.ts:2236-2289`). Total is about 80s per Reveal.
- Resolution is hard-coded `'1080p'` in both prompt plans (`reveal.ts:1485`, `reveal.ts:1572`, `reveal.ts:2289`).
- Reveal clips play on a TV via `/reveal/[id]`. 720p is adequate at that size, and the decision above also removes 2nd/3rd clips and shortens the rest.
- **Recommendation:** 720p, one 10s clip for 1st place, 10s Opening Clip. See Phase 2. Verify the current per-second price for `gemini-omni-1.1-flash` at each resolution on the Gemini pricing page before estimating savings; this audit does not state a dollar figure.

**1.2 Full regenerate re-bills unchanged video** (`src/app/host/actions.ts:3433`)
- `regenerateEntireRevealAction` runs `delete().eq('reveal_id', …)` on `reveal_clips`, so every clip is regenerated even when nothing about it changed.
- Every clip row already carries a `source_fingerprint` (`reveal.ts` `clipSourceFingerprint`), and `runRevealClipsBatchJob` already skips ready clips whose fingerprint matches (`adapter.ts:1804-1817`). The delete bypasses that.
- **Recommendation:** on full regenerate, delete only clips whose fingerprint no longer matches the plan. Keep the same rule for lines and TTS audio.

**1.3 AI Verdict prompt order defeats caching** (`src/lib/gemini/calibration.ts:384-450`)
- The prompt currently starts with `COMPETITION RULES` and `JUDGING CRITERIA` (different for every competition), and only then the static `JUDGING_GUIDE` and the Reference Prawn images.
- Gemini's implicit caching works on a shared **prefix**, and is on by default for Gemini 2.5 and newer. Because the first part differs per competition, the large static block (guide plus every reference still) can never match a cached prefix.
- **Recommendation:** put the static content first (system instruction, judging guide, Reference Prawns), then the per-competition rules, criteria and Prawns last. This should not change output meaningfully, but the AI Judge backtest (`scripts/backtest-ai-judge.mjs`) must be re-run to confirm scoring is unchanged. Explicit caching is a separate option; check current model support before specifying it, since the docs note it is not supported on the newest model family.

**1.4 Verdict re-uploads everything on every run** (`src/lib/gemini/adapter.ts:185-222`, `:420-495`)
- Every run uploads every Prawn photo and video to the Files API, polls video until `ACTIVE`, then deletes the uploads at the end (`:583-587`).
- The product explicitly encourages re-judging with different models (ADR 0002), so the same media is re-uploaded for each model.
- Files API uploads are stored for 48 hours and the API itself is free, so keeping them costs nothing; the cost is time and failure risk (video processing waits up to 50s per file).
- Reference Prawn stills are fetched from Supabase Storage and base64-inlined on every run (`fetchReferencePrawnsWithInlineImages`). They never change between runs.
- **Recommendation:** cache the Files API handle per `prawn_media` row (storage path plus size or etag, plus the Files API name and expiry) and reuse it while it is under 48h old. Cache the encoded Reference Prawn parts in module scope per server instance. Only delete uploads when the competition's media changes or the Host deletes the competition.

**1.5 Location Briefing grounding** (`adapter.ts:2519-2707`)
- Each regenerate calls Gemini with `google_search` and `google_maps` tools. Grounding is billed separately from tokens on some models; check the current pricing.
- The briefing depends only on location, year and weather.
- **Recommendation:** skip regeneration when the location and year inputs are unchanged (store an input fingerprint on `reveals`), and keep the explicit "Regenerate" button as the override.

**1.6 Model choice for text jobs**
- The script and briefing default to `gemini-3.8-flash` (`adapter.ts:864`, `:2534`). These are short creative-writing outputs. Test a lighter-tier model against the existing prompts and keep Flash only if quality drops. Treat this as optional and measure before changing. _Followed up in [SPEC-v10](./SPEC-v10.md) and [ADR 0007](./adr/0007-gemini-model-choices.md), which measure the Lite option and also cover the Omni 1.1 retirement._

**1.7 What is already good**
- TTS audio is content-hashed, so unchanged lines are never re-synthesized (`adapter.ts:1198-1208`).
- Retry policy is centralized in `src/lib/gemini/errors.ts` and unit tested.
- The verdict flow strips all peeler identity before sending anything to Gemini.

### 2. Performance and data flow

**2.1 Refresh storm during Reveal generation** (highest-value fix in this section)
- Clip jobs write `updated_at` on the clip row on **every poll tick** (every 2.5s per clip) as a heartbeat (`adapter.ts:1637-1643`, `:2131-2137`).
- `reveal_clips` is in the realtime publication (`supabase/migrations/202611010013_reveal_foundation.sql`).
- The host page subscribes to `reveal_clips` and calls `router.refresh()` 200ms after any change (`competition-detail-client.tsx:1114-1138`).
- Result: while clips generate, the host page does a full server re-render several times per second. Each re-render runs 16 queries and re-signs all media URLs.
- **Recommendation:** remove the heartbeat. Where it is used for stale-job detection, replace it with writes on real state changes only (turn started, turn completed), or throttle to at most one write per 30s. Optionally filter the realtime subscription to rows where `status` or `completed_turns` changed.

**2.2 Every refresh reloads everything** (`src/app/host/competitions/[id]/page.tsx:47-237`)
- 16 parallel queries (competition, peelers, past wins, criteria, prawns, media, judges, scores, comments, verdicts, verdict scores, verdict comments, reveal, lines, clips, moments), plus up to two batches of `createSignedUrls`.
- The page is one `<Suspense>` boundary around the whole thing, so any change re-fetches all of it.
- **Recommendation:** split into nested routes (Phase 3). Each tab loads only its own data, so a realtime event in `reveal_clips` refreshes the Reveal tab and nothing else. Signed URLs for Prawn media are only needed on Setup and Judges.

**2.3 Verdict polling duplicates realtime** (`competition-detail-client.tsx:1196-1224`)
- A running verdict polls the `refreshAiVerdictAction` server action every 4s. `ai_verdicts` is already in realtime (`202610180009_ai_judge_foundation.sql`).
- The poll is still useful: `refreshVerdict` is what advances a verdict that Gemini finished in the background (`adapter.ts:714-839`). Keep it, but slow it to about 15s and let realtime handle display.

**2.4 No optimistic updates**
- A search for `useOptimistic` finds none. Every toggle and edit is a server action followed by `router.refresh()`, so the UI waits for the whole round trip plus a full re-render.
- **Candidates for `useOptimistic`:** disqualify Prawn, exclude Scorecard, hide comment in Reveal, AI-count-in-results toggle, active AI Verdict selection, criterion and Moment reorder, Prawn label rename, Reveal line text edits.
- **Keep non-optimistic:** anything that starts a Gemini job, deletes data, or changes stage (start/close/reopen judging), because those have side effects the Host must see confirmed.

**2.5 Why not TanStack Query**
- The data is server-owned, rendered by server components, and invalidated by realtime events. TanStack Query would add a second client cache that has to be kept in sync with the server-rendered tree and the realtime channel.
- The measurable problems (refresh storm, over-fetching, no optimistic UI) are all fixable with route scoping, a smaller heartbeat, and `useOptimistic`.
- Revisit only if a view needs client-driven pagination, infinite scroll or heavy background refetching. None of the current screens do.

**2.6 Smaller items**
- `maxDuration = 300` is set on the host competition page (`page.tsx:3`) and `/reveal/[id]`. After moving background work to `after()` this likely only needs to apply to the routes that actually run long jobs.
- Signed URL lifetimes are inconsistent: 1h on the host page, 6h for Moments on the host page, 4h on `/reveal/[id]`. A Host who leaves the page open past 1h will see broken thumbnails until the next refresh. Pick one lifetime per audience and document it.

### 3. Host dashboard UX

**What exists today** (`competition-detail-client.tsx`, 4,978 lines)
- One scrolling page with about 12 sections in the order: Details, Location, Moments, Welcome Banner, AI Judge, Start Judging, Ranking & Results (with Tie-break and The Reveal), Judges, Prawns & Media, Criteria & Weights, Rules, Delete.
- Setup tasks (Prawns, Criteria, Rules) sit at the **bottom**, below Results and Reveal that cannot be used until setup is done.
- Five modal `<dialog>`s (WhatsApp invite, replace Judge, close, reopen, delete) plus an AI model picker.
- The only wayfinding is a "Back to Host Dashboard" link and a live-status pill.

**Proposed structure: stage tabs as nested routes**

```
/host/competitions/[id]          → redirects to the tab for the current stage
/host/competitions/[id]/setup
/host/competitions/[id]/judges
/host/competitions/[id]/results
/host/competitions/[id]/reveal
/host/competitions/[id]/settings
```

| Tab | Contents |
|---|---|
| Setup | Details, Location, Rules, Criteria & Weights, Prawns & Media, Welcome Banner, Start Judging |
| Judges | Judges list, invite links (WhatsApp), replace/delete, scorecards, Host-entered scorecards |
| Results | Ranking, Host Tie-break, AI Judge, AI Verdict history, Close / Reopen |
| Reveal | Reveal builder (script, voices, clips), Moments of the Day, Location Briefing |
| Settings | Delete Competition |

**Default tab follows the stage:** `setup` → Setup, `judging` → Judges, `closed` → Results (or Reveal once a Reveal exists).

**Shared layout (`layout.tsx`)** holds the things that must always be visible:
- Competition name and year, **stage badge**, and the live-status pill (the realtime subscription lives here, scoped to the tables the current tab needs).
- A single **primary next action** that changes with the stage ("Add Prawns", "Start Judging", "N of M Judges submitted", "Close Competition", "Create Reveal").
- Per-tab **completion hints**, for example a dot on Setup until there is at least one Prawn and one Criterion. The existing check used by `startJudgingAction` can drive this.

**Other usability notes**
- Collapse rarely used sections by default (Welcome Banner, Rules once set, AI Verdict History).
- Move each dialog next to the tab that owns it, so it is not rendered on every tab.
- Keep the existing scoring "ordering" rules intact; this is a layout change, not a behavior change.

### 4. Spec Kit

GitHub Spec Kit gives a constitution plus `/specify` → `/plan` → `/tasks` commands and a `.specify/` directory. This repo already has an equivalent that it actually uses:

- Eight numbered specs (`docs/SPEC.md` through `SPEC-v8.md`), each with Problem Statement, Solution, User Stories and a clear "this spec withdraws / builds on" chain.
- Five ADRs (`docs/adr/0001` to `0005`), including `0002-gemini-ai-judge.md` which records the live-model-picker decision.
- A `GLOSSARY.md` that specs refer to with bold terms.

Adopting Spec Kit would add a second spec format and a second directory convention next to a working one, and the old specs would not fit its templates. **Decision: skip it.** Instead, formalize what exists (Phase 0):

- `docs/README.md` explaining the flow: problem → SPEC-vN → ADR for any hard-to-reverse choice → implementation PRs referencing the spec.
- `docs/templates/SPEC.template.md` and `docs/templates/ADR.template.md`, copied from the structure of SPEC-v8 and ADR 0002.
- Link the workflow from `AGENTS.md` and the README so future agent sessions follow it.

### 5. Code health and process

- **File size.** `src/app/host/actions.ts` 3,860 lines, `competition-detail-client.tsx` 4,978, `reveal-player-client.tsx` 2,702, `reveal.ts` 2,298, `domain.ts` 2,015, `adapter.ts` 2,713.
- **Duplication.** The retry and poll loop is repeated in five places (verdict, reveal script, TTS, podium clip, opening clip). `generateSinglePodiumClipJob` and `generateOpeningClipJob` are roughly 90% identical. Extract a shared `runInteractionWithRetry` helper built on `classifyGeminiError` and `evaluateGeminiRetryPolicy`.
- **Types.** Query results are cast with `as Competition[]` and similar. Generated Supabase types would catch column renames at compile time.
- **CI.** There is no `.github/` directory, so lint, type-check, tests and the build only run on a developer machine.
- **README.** Still the create-next-app boilerplate. The two useful sections (reference prawn seeding and the backtest script) are at the bottom.
- **Tests.** Good coverage of the pure modules (`domain`, `reveal`, `calibration`, `errors`, auth). Nothing covers server actions or the Gemini adapter orchestration. Phase 4's helper extraction should add tests for the shared retry loop.
- **Env.** `.env.example` covers every variable the app reads (`HOST_EMAIL`, Supabase URL and publishable key, `NEXT_PUBLIC_SITE_URL`, `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`). It does not list `SUPABASE_SERVICE_ROLE_KEY`, which `scripts/seed-reference-prawns.mjs` needs (the README mentions it).

## Phased roadmap

Each phase is a separate SPEC and PR. Phases 0 and 1 change no visible behavior.

### Phase 0: Foundations
- `.github/workflows/ci.yml` on pull requests: `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- Rewrite `README.md`: what the app is, setup, env vars, running migrations, scripts, link to `docs/`.
- `docs/README.md` plus SPEC and ADR templates (see section 4).
- **Done when:** a PR runs all four checks and the README lets a new contributor run the app.

### Phase 1: Performance and Gemini waste (no visible change)
- Remove or throttle the clip heartbeat (2.1).
- Full regenerate keeps clips, lines and audio whose fingerprint still matches (1.2).
- Reorder the verdict prompt so the static content is the prefix, then re-run the backtest (1.3).
- Reuse Files API uploads for 48h and cache encoded Reference Prawn parts (1.4).
- Location Briefing input fingerprint to skip unchanged regenerates (1.5).
- Slow the verdict poll to a fallback (2.3).
- **Done when:** generating a Reveal no longer causes repeated `router.refresh()` calls, a second verdict run on the same media does no uploads, and the backtest scores are unchanged.

### Phase 2: SPEC-v9, Leaner Reveal video
- 720p for all clips; 1st-place Podium Clip only, 10s; Opening Clip 10s.
- Merge the two clip jobs into one single-turn `generateRevealClipJob`; delete the multi-turn chaining (`planNextRevealClipStep`, `previous_interaction_id`, resume logic). Keep the `completed_turns` and related columns for old rows.
- Update `computeTargetClipSeconds`, the seeding in `actions.ts` (`:2610`, `:3098`, `:3280`, `:3482`), the clip list in the player (`reveal-player-client.tsx:2158-2176`), and the test expectations (`reveal.test.ts:391-410`, `:850`, `:2119`).
- New ADR 0006 superseding the clip-length and resolution parts of ADR 0004.
- **Done when:** a Reveal generates exactly two clips (Opening and 1st place), 2nd and 3rd show the Name Card immediately, and `npm test` passes with updated expectations.

### Phase 3: Stage-tab dashboard
- Add the shared layout and the five nested routes. Each route loads only its own data and signs only the URLs it needs.
- Split `CompetitionDetailClient` into per-tab components, each with its own dialogs.
- Move the realtime subscription to the layout and scope its table list to the active tab.
- Add `useOptimistic` to the toggles and reorders listed in 2.4.
- **Done when:** no tab loads data it does not display, a realtime event refreshes only the active tab, and the optimistic actions update instantly and roll back on error.

### Phase 4: Refactors
- Generate Supabase types (`supabase gen types typescript`) and type the clients in `src/lib/supabase/`. Remove the hand casts.
- Split `src/app/host/actions.ts` into `src/app/host/actions/{peelers,competition,judging,ai-judge,reveal,moments}.ts`.
- Extract the shared `runInteractionWithRetry` helper and add unit tests for it.
- **Done when:** no file in `src/app/host/` exceeds about 800 lines and no row type is cast by hand.

## Other suggestions (lower priority)

- Pick one signed-URL lifetime per audience (2.6).
- Limit `maxDuration` to the routes that run long jobs.
- Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.example` as an optional, script-only variable.
- Consider a small "estimated cost" hint on the Reveal and AI Judge buttons using token counts already stored in `ai_verdicts.tokens_used`, so the Host sees the cost of re-running before clicking.
