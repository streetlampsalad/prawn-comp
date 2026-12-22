---
status: accepted
---

# Agents merge their own pull requests once every gate is green

Most changes are made by agents, and `main` deploys to production. The repository is private on GitHub's free plan, which offers no branch protection or rulesets, so GitHub cannot itself refuse a direct push or the merge of a failing pull request.

The gates are one command, `npm run verify`, a secret scan, the Vercel build and a Claude review, all run on the pull request. Agents merge with `npm run pr:merge`, which waits for them and refuses otherwise. No person approves a merge. Applying a migration to production still needs the owner.

## Considered Options

- **GitHub Pro with a ruleset**: rejected for now. It is the only option GitHub itself enforces, but the owner does not want to pay for branch rules yet.
- **Make the repository public for free rulesets**: rejected. It would publish the code, the history and the email addresses in migrations and tests.
- **The owner merges every pull request**: rejected. The owner wants agents to finish changes on their own.
- **Database and browser tests in CI**: rejected for now in favour of static checks, which are fast and need little upkeep.

## Consequences

- The rules hold only for agents that follow [AGENTS.md](../../AGENTS.md). A direct push or a plain `gh pr merge` still works.
- Nothing runs the database rules or the pages in a browser, so a change can pass every gate and still break production.
- The Claude review is advisory. An unresolved comment stops `pr:merge`, but an agent can answer and resolve it.
- Revisit this if a bad change reaches production: add database and browser tests, or move to GitHub Pro and require the checks in a ruleset.
