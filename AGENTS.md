<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Specs, ADRs and the glossary

Features are specified in numbered specs (`docs/SPEC-vN.md`), hard-to-reverse decisions are recorded as ADRs (`docs/adr/`), and domain terms live in `GLOSSARY.md`. Follow the flow and templates in `docs/README.md`, and use glossary terms exactly.

## Validating and merging changes

`main` deploys to production and GitHub does not protect it, so these rules are the protection (see `docs/adr/0009-agents-merge-on-green.md`).

1. Never push to `main`. Work on a branch and open a pull request.
2. Before pushing, run `npm run verify` and fix every failure. It is the same command CI runs.
3. When CI fails, read the log with `gh run view <run-id> --log-failed`.
4. Answer every review comment by fixing it or saying why it is wrong, then resolve the thread: `gh api graphql -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }' -f id=<thread-id>`. If a fix changed logic, ask for another review with `gh pr edit <number> --add-label re-review`.
5. Merge only with `npm run pr:merge -- <number>`, never `gh pr merge` or the GitHub website. It waits for the checks, which can take 20 minutes, so run it in the background.
6. Migrations are not applied by merging. Get the owner's approval, apply them to production, then pass `--migrations-applied`.
7. After merging, check that CI passed on `main`. If `main` is red, fix that before anything else.

Never weaken a gate to get a change through: do not lower a coverage floor, skip or delete a test, disable a lint rule, or edit the checks or workflows to make them pass. If a gate is wrong, say so and ask the owner.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
