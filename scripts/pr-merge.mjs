// The only way agents merge into main. There is no branch protection, so this waits
// for every gate and merges only when all of them are green.
//
//   npm run pr:merge -- <number> [--migrations-applied] [--dry-run]
//
// Exit codes: 0 merged (or ready, with --dry-run), 1 blocked, 2 timed out waiting.

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const REQUIRED_CHECKS = ['Lint, type-check, test, build', 'Secret scan']
const VERCEL_STATUS = 'Vercel'
const REVIEW_WORKFLOW = 'claude-review.yml'
const POLL_MS = 20_000
const TIMEOUT_MS = 20 * 60_000

/** The newest entry wins, so a re-run replaces the result it re-ran. */
function latest(checks, name) {
  return checks
    .filter((check) => (check.name ?? check.context) === name)
    .sort((a, b) => String(a.startedAt ?? '').localeCompare(String(b.startedAt ?? '')))
    .at(-1)
}

/** 'pass', 'fail' or 'pending' for a check run or a commit status. */
function checkState(check) {
  if (!check) return 'pending'
  if (check.state) {
    if (check.state === 'SUCCESS') return 'pass'
    return check.state === 'PENDING' || check.state === 'EXPECTED' ? 'pending' : 'fail'
  }
  if (check.status !== 'COMPLETED') return 'pending'
  return check.conclusion === 'SUCCESS' ? 'pass' : 'fail'
}

/**
 * Decides what to do with a PR. `blockers` need someone to act; `waiting` will
 * clear by itself.
 */
export function evaluate(pr, { migrationsApplied = false } = {}) {
  const blockers = []
  const waiting = []
  const warnings = []
  const result = (action) => ({ action, blockers, waiting, warnings })

  if (pr.state !== 'OPEN') blockers.push(`The PR is ${pr.state.toLowerCase()}, not open.`)
  else if (pr.isDraft) blockers.push('The PR is a draft. Run `gh pr ready` first.')
  else if (pr.baseRefName !== 'main') blockers.push(`The PR targets ${pr.baseRefName}, not main.`)
  if (blockers.length) return result('block')

  // GitHub starts no PR checks on a conflicted branch, so waiting would never end.
  if (pr.mergeable === 'CONFLICTING') {
    blockers.push('The branch conflicts with main. Merge origin/main, resolve, and push.')
    return result('block')
  }
  if (pr.mergeable !== 'MERGEABLE') waiting.push('GitHub is still working out whether it can merge.')
  if (pr.behindBy > 0) {
    blockers.push(`The branch is ${pr.behindBy} commit(s) behind main. Merge origin/main and push.`)
  }

  for (const name of [...REQUIRED_CHECKS, VERCEL_STATUS]) {
    const state = checkState(latest(pr.checks, name))
    if (state === 'fail') blockers.push(`Check failed: ${name}.`)
    if (state === 'pending') waiting.push(`Check not finished: ${name}.`)
  }

  const reviews = pr.reviewRuns.filter((run) => run.conclusion !== 'skipped')
  if (reviews.length === 0 || reviews.some((run) => run.status !== 'completed')) {
    waiting.push(
      'The Claude review has not finished. If none is running, start one by adding the re-review label.'
    )
  } else if (!reviews.some((run) => run.conclusion === 'success')) {
    warnings.push('The Claude review did not succeed, so this change may be unreviewed.')
  }

  for (const thread of pr.threads.filter((thread) => !thread.isResolved)) {
    blockers.push(`Unresolved review comment on ${thread.path} (thread ${thread.id}): ${thread.url}`)
  }

  const migrations = pr.files.filter(
    (file) => file.status === 'added' && file.filename.startsWith('supabase/migrations/')
  )
  if (migrations.length && !migrationsApplied) {
    blockers.push(
      `The PR adds ${migrations.map((file) => file.filename).join(', ')}. Merging deploys the code but ` +
        'does not apply migrations. Get the owner’s approval, apply them to production, then pass ' +
        '--migrations-applied.'
    )
  }

  if (blockers.length) return result('block')
  return result(waiting.length ? 'wait' : 'merge')
}

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

const json = (...args) => JSON.parse(gh(...args))

function reviewThreads(owner, repo, number) {
  const query = `query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 100, after: $endCursor) {
          nodes { id isResolved path comments(first: 1) { nodes { url } } }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }`
  const pages = json(
    'api', 'graphql', '--paginate', '--slurp',
    '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `repo=${repo}`, '-F', `number=${number}`
  )
  return pages
    .flatMap((page) => page.data.repository.pullRequest.reviewThreads.nodes)
    .map(({ comments, ...thread }) => ({ ...thread, url: comments.nodes[0]?.url }))
}

function loadPr(number) {
  const { nameWithOwner } = json('repo', 'view', '--json', 'nameWithOwner')
  const [owner, repo] = nameWithOwner.split('/')
  const view = json(
    'pr', 'view', String(number), '--json',
    'state,isDraft,baseRefName,headRefName,headRefOid,mergeable,createdAt,statusCheckRollup'
  )
  const open = view.state === 'OPEN'
  return {
    ...view,
    checks: view.statusCheckRollup ?? [],
    behindBy: open
      ? json('api', `repos/${nameWithOwner}/compare/main...${view.headRefOid}`).behind_by
      : 0,
    files: json('api', `repos/${nameWithOwner}/pulls/${number}/files`, '--paginate', '--slurp').flat(),
    threads: reviewThreads(owner, repo, number),
    // The review does not run on every push, so look across the PR, not just its head.
    reviewRuns: open
      ? json(
          'run', 'list', '--workflow', REVIEW_WORKFLOW, '--branch', view.headRefName,
          '--limit', '50', '--json', 'status,conclusion,createdAt'
        ).filter((run) => run.createdAt >= view.createdAt)
      : [],
  }
}

async function main(argv) {
  const number = Number(argv.find((arg) => !arg.startsWith('--')))
  const unknown = argv.filter(
    (arg) => arg.startsWith('--') && !['--dry-run', '--migrations-applied'].includes(arg)
  )
  if (!Number.isInteger(number) || number <= 0 || unknown.length) {
    console.error('Usage: npm run pr:merge -- <number> [--migrations-applied] [--dry-run]')
    process.exit(1)
  }
  const dryRun = argv.includes('--dry-run')
  const options = { migrationsApplied: argv.includes('--migrations-applied') }
  const deadline = Date.now() + TIMEOUT_MS
  let previous = ''

  for (;;) {
    const pr = loadPr(number)
    const { action, blockers, waiting, warnings } = evaluate(pr, options)
    const report = [
      ...blockers.map((line) => `BLOCKED  ${line}`),
      ...waiting.map((line) => `waiting  ${line}`),
      ...warnings.map((line) => `warning  ${line}`),
    ].join('\n')
    if (report && report !== previous) console.log(report)
    previous = report

    if (action === 'block') process.exit(1)
    if (action === 'merge') {
      if (dryRun) {
        console.log(`PR ${number} is ready to merge (dry run, nothing merged).`)
        return
      }
      // --match-head-commit refuses the merge if anything was pushed after the checks.
      gh('pr', 'merge', String(number), '--merge', '--match-head-commit', pr.headRefOid)
      console.log(`Merged PR ${number}. Now confirm CI passes on main.`)
      return
    }
    if (dryRun) process.exit(2)
    if (Date.now() > deadline) {
      console.log('Timed out waiting. Check the runs with `gh pr checks`, then try again.')
      process.exit(2)
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2))
}
