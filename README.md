# Prawn Peeling Judging

A family prawn peeling competition app. Each Peeler peels one prawn; independently nominated Judges score the anonymised prawns from photos and videos; an optional AI Judge ("Judge Robo-Prawn") scores them too; and the Host can present the results as a TV-style **Reveal**.

Terms in **bold** (Host, Peeler, Prawn, Reveal, Moment, ...) are defined in [GLOSSARY.md](./GLOSSARY.md).

## Stack

- [Next.js](https://nextjs.org) (App Router, React 19, Cache Components), deployed on Vercel
- [Supabase](https://supabase.com) for Postgres, Auth, Storage and Realtime
- [Google Gemini](https://ai.google.dev) for the AI Judge, Reveal script, voices, video clips, Cartoon Portraits, Results Posters and Location Briefing
- Tailwind CSS 4, Vitest

> This repo uses a recent Next.js with breaking changes from older versions. Read the relevant guide in `node_modules/next/dist/docs/` before changing framework-level code (see [AGENTS.md](./AGENTS.md)).

## Getting started

Requires Node.js 20.9 or newer.

```bash
npm ci
cp .env.example .env.local   # then fill in the values below
npm run dev
```

Open <http://localhost:3000>.

### Environment variables

| Variable | Required | Used for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes | Supabase publishable (anon) key, safe for the browser |
| `HOST_EMAIL` (or `HOST_EMAILS`) | yes | Email address(es) allowed to sign in as Host. Comma, semicolon or space separated. All Host emails share one dashboard |
| `NEXT_PUBLIC_SITE_URL` | recommended | Public site origin, used for magic links and invite links. Falls back to the request host, then Vercel's URL, then `http://localhost:3000` |
| `GEMINI_API_KEY` | optional | Enables the AI Judge and all Reveal generation. Server-only. Without it the app works but AI features are disabled |
| `ANTHROPIC_API_KEY` | optional | Lets the Host pick a Claude model for the AI Judge if Gemini has problems. Server-only. Must be an API key from the [Claude Console](https://platform.claude.com/), not a Claude subscription token (`sk-ant-oat...`) |
| `GOOGLE_MAPS_API_KEY` | optional | Competition Location search and the weather part of the Location Briefing. Enable "Places API (New)" and "Weather API" |
| `SUPABASE_SERVICE_ROLE_KEY` | scripts only | Only for `scripts/seed-reference-prawns.mjs`. **Never expose to the browser or commit it** |

On Vercel, set the same variables under Project Settings, Environment Variables.

### Database

Schema changes live in `supabase/migrations/`, named `YYYYMMDDNNNN_description.sql`, and are applied in filename order. Apply them to your Supabase project with the Supabase CLI (`supabase link` then `supabase db push`) or by running each file in the SQL editor. The migrations also create the Storage buckets and enable Realtime on the tables the Host dashboard watches.

#### Database types

`src/lib/supabase/database.types.ts` is generated from the schema and must not be edited by hand. After adding or changing a migration, regenerate it from a local database that has every migration applied (Docker must be running):

```
supabase start
npm run db:types
```

`src/lib/supabase/database.ts` narrows the check-constrained `text` columns (such as `competitions.stage`) to the domain unions, and both Supabase clients are typed with it, so renaming or dropping a column fails `npm run type-check` wherever it is used. `supabase/config.toml` uses ports 553xx so it can run beside another local Supabase project.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint |
| `npm run db:types` | Regenerate the Supabase types from the local database |
| `npm run type-check` | Generate Next route types, then `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |
| `npm run verify` | Every CI gate: repo checks, lint, type-check, tests with coverage, build. Run it before pushing |
| `npm run check:repo` | Migration history, database types, Markdown links and ADR numbers |
| `npm run pr:merge -- <number>` | Wait for a pull request’s checks and merge it only if they are green |

## Quality gates

Every pull request runs:

- **CI** ([ci.yml](./.github/workflows/ci.yml)): `npm run verify` with placeholder public env values, and a gitleaks scan of the git history.
- **Vercel**: a preview build.
- **Claude review** ([claude-review.yml](./.github/workflows/claude-review.yml)): runs when the pull request is ready, and again when the `re-review` label is added. It needs the `CLAUDE_CODE_OAUTH_TOKEN` repository secret (create the token with `claude setup-token`); without it the review is skipped.

GitHub does not protect `main`, so merge with `npm run pr:merge`. No database or browser tests run yet. See [ADR 0009](./docs/adr/0009-agents-merge-on-green.md) and the rules for agents in [AGENTS.md](./AGENTS.md).

## Project layout

```
src/app/host/       Host dashboard (competitions, judges, results, Reveal builder), server actions
src/app/judge/      Judge scoring flow, reached by a private invite link
src/app/reveal/     TV-style Reveal player
src/lib/competition Pure domain logic: scoring, ranking, Reveal plan (well covered by tests)
src/lib/gemini/     Gemini adapter, prompts and calibration, error classification and retry policy
src/lib/supabase/   Supabase clients
supabase/           SQL migrations
docs/               Specs, ADRs and the audit (see below)
scripts/            One-off scripts (reference prawn seeding, AI Judge backtest)
```

## How changes are specified

Features are written up as numbered specs (`docs/SPEC-vN.md`), hard-to-reverse decisions are recorded as ADRs (`docs/adr/`), and terms live in the glossary. See [docs/README.md](./docs/README.md) for the workflow and templates, and [docs/AUDIT.md](./docs/AUDIT.md) for the current improvement roadmap.

## Reference Prawns seed script

To extract video frames, downscale reference stills, and upload them to the public `reference-prawns` Supabase Storage bucket:

```bash
# 1. Extract preview stills and candidate video frames locally without uploading:
node scripts/seed-reference-prawns.mjs --preview-only

# 2. Override a video prawn's timestamp (in seconds) if needed and upload to Supabase:
node scripts/seed-reference-prawns.mjs --frame 2024-A=1.5
```

Requires `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (or environment) when uploading.

## AI Judge backtest script

To replay the 2020–2025 competitions locally against `gemini-4-neon` (comparing the uncalibrated `old` prompt vs the calibrated `new` prompt with leave-one-year-out Reference Prawns) without writing anything to Supabase:

```bash
node scripts/backtest-ai-judge.mjs --mode both --model gemini-4-neon
```

The report is printed to the console and saved to `.scratch/backtest-report.md`.
