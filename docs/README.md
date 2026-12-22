# Docs

How changes are specified and recorded in this repo. We use our own lightweight spec-driven flow rather than a tool such as GitHub Spec Kit: it already fits how the project works, and a second spec format would compete with it.

## The flow

1. **Problem**: write down what is wrong or missing, in the Host's or Judges' words.
2. **Spec** (`docs/SPEC-vN.md`): a numbered spec with Problem Statement, Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope and a Verification Plan. A new spec says which earlier specs it builds on or withdraws; where specs disagree, the newest wins. Copy [templates/SPEC.template.md](./templates/SPEC.template.md).
3. **ADR** (`docs/adr/NNNN-title.md`): record any hard-to-reverse or surprising decision (choice of service, model, data shape, a rejected alternative). Copy [templates/ADR.template.md](./templates/ADR.template.md). If an ADR replaces part of an older one, say so in both.
4. **Glossary** ([../GLOSSARY.md](../GLOSSARY.md)): every domain term used in a spec is defined here. Use these words exactly; add or change a term in the same PR as the spec that needs it.
5. **Issues**: break the spec into small vertical-slice GitHub issues (what to build, acceptance criteria, "Blocked by"). Each issue becomes one PR that references the spec.
6. **Implementation**: tests first for pure logic in `src/lib/`. `npm run verify` must pass before a PR is opened, and the PR is merged with `npm run pr:merge` once every gate is green (see [AGENTS.md](../AGENTS.md)).

## What lives where

| Path | Contents |
|---|---|
| `docs/SPEC.md`, `docs/SPEC-v2.md` ... | Specs, oldest to newest |
| `docs/adr/` | Architecture decision records |
| `docs/AUDIT.md` | Codebase audit and improvement roadmap |
| `docs/templates/` | Spec and ADR templates |
| `GLOSSARY.md` | Domain language |

## Conventions

- Specs and ADRs are never deleted. When superseded, the newer document says what it replaces.
- Keep ADRs short: the decision, the options considered, and the consequences.
- Terms in **bold** in specs are glossary terms.
