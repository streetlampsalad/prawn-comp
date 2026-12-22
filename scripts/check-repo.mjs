// Static repo checks that lint, types and tests do not cover: migration history,
// generated database types, Markdown links and ADR numbers.
//
//   node scripts/check-repo.mjs
//
// Changes are compared with CHECK_BASE_REF (set in CI), otherwise origin/main.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const MIGRATIONS_DIR = 'supabase/migrations'
const TYPES_FILE = 'src/lib/supabase/database.types.ts'
const ADR_DIR = 'docs/adr'
const MIGRATION_NAME = /^\d{8}(\d{4})_[a-z0-9_]+\.sql$/

/** File names in the migrations folder must be well formed, unique and in order. */
export function checkMigrationNames(names, addedNames = []) {
  const problems = []
  const bySequence = new Map()
  for (const name of names) {
    const match = MIGRATION_NAME.exec(name)
    if (!match) {
      problems.push(`${name}: name must look like YYYYMMDDNNNN_description.sql (lower case)`)
      continue
    }
    const other = bySequence.get(match[1])
    if (other) {
      problems.push(`${name}: sequence number ${match[1]} is already used by ${other}`)
    } else {
      bySequence.set(match[1], name)
    }
  }

  // A new migration that sorts before an applied one is refused by `supabase db push`.
  const added = new Set(addedNames)
  const latest = names.filter((name) => !added.has(name)).sort().at(-1)
  for (const name of addedNames) {
    if (latest && name < latest) {
      problems.push(`${name}: a new migration must sort after ${latest}`)
    }
  }
  return problems
}

/** Migrations that are already on the base branch have been applied and are frozen. */
export function checkMigrationHistory(changes) {
  const verbs = { M: 'edited', D: 'deleted', R: 'renamed', T: 'retyped' }
  return changes
    .filter((change) => change.status in verbs)
    .map(
      (change) =>
        `${change.path}: already on main, so it must not be ${verbs[change.status]}. Add a new migration instead`
    )
}

/** True when the SQL creates, drops or renames a table or column. */
export function changesTableShape(sql) {
  const statements = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .replace(/'(?:[^']|'')*'/g, "''")
    .split(';')

  return statements.some((statement) => {
    if (/\b(create|drop)\s+table\b/i.test(statement)) return true
    if (!/\balter\s+table\b/i.test(statement)) return false
    return (
      /\brename\s+(to|column)\b/i.test(statement) ||
      /\brename\s+(?!constraint\b)\S+\s+to\b/i.test(statement) ||
      /\b(add|drop)\s+(?!(constraint|primary|foreign|unique|check|exclude|default|not|expression|identity)\b)[a-z_"]/i.test(
        statement
      )
    )
  })
}

export function checkDatabaseTypes(addedMigrations, typesChanged) {
  if (typesChanged) return []
  return addedMigrations
    .filter((migration) => changesTableShape(migration.sql))
    .map(
      (migration) =>
        `${migration.path}: changes a table but ${TYPES_FILE} is unchanged. Run \`supabase start\` then \`npm run db:types\``
    )
}

/** Relative link targets in a Markdown document, ignoring code blocks and code spans. */
export function relativeLinks(markdown) {
  const prose = markdown
    .replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm, '')
    .replace(/`[^`\n]*`/g, '')
  const targets = [
    ...prose.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g),
    ...prose.matchAll(/^[ \t]*\[[^\]^]+\]:[ \t]+(<[^>]*>|\S+)/gm),
  ].map((match) => match[1].replace(/^<|>$/g, ''))

  return targets.filter((target) => !/^([a-z][a-z0-9+.-]*:|#)/i.test(target))
}

export function checkMarkdownLinks(documents, exists) {
  const problems = []
  for (const { file, markdown } of documents) {
    for (const target of relativeLinks(markdown)) {
      const bare = decodeURI(target.split(/[#?]/)[0])
      if (!bare) continue
      const resolved = bare.startsWith('/')
        ? bare.slice(1)
        : path.posix.join(path.posix.dirname(file), bare)
      if (!exists(resolved)) problems.push(`${file}: broken link to ${target}`)
    }
  }
  return problems
}

export function checkAdrNumbers(names) {
  const byNumber = new Map()
  const problems = []
  for (const name of names) {
    const number = /^(\d{4})-/.exec(name)?.[1]
    if (!number) continue
    const other = byNumber.get(number)
    if (other) problems.push(`${ADR_DIR}/${name}: ADR number ${number} is already used by ${other}`)
    else byNumber.set(number, name)
  }
  return problems
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function lines(output) {
  return output.split('\n').filter(Boolean)
}

/** Where the current work branched from the base, so only this change is judged. */
function findBase() {
  // GitHub sends all zeros as the "before" commit of a newly created branch.
  const requested = process.env.CHECK_BASE_REF?.replace(/^0+$/, '') || 'origin/main'
  try {
    return git('merge-base', requested, 'HEAD').trim()
  } catch {
    throw new Error(
      `Cannot find where this work branched from "${requested}". Run \`git fetch origin main\` (CI needs fetch-depth: 0).`
    )
  }
}

/** Committed, staged, unstaged and untracked changes under a path, compared with base. */
function changesSince(base, pathspec) {
  const tracked = lines(git('diff', '--name-status', '-M', base, '--', pathspec)).map((line) => {
    const [status, first, second] = line.split('\t')
    // For a rename, report the old path as renamed and the new one as added.
    if (status.startsWith('R')) return [{ status: 'R', path: first }, { status: 'A', path: second }]
    return [{ status: status[0], path: first }]
  })
  const untracked = lines(git('ls-files', '--others', '--exclude-standard', '--', pathspec)).map(
    (file) => ({ status: 'A', path: file })
  )
  return [...tracked.flat(), ...untracked]
}

function main() {
  const base = findBase()

  const migrationChanges = changesSince(base, MIGRATIONS_DIR)
  const added = migrationChanges.filter((change) => change.status === 'A')
  const migrationNames = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql'))

  const markdownFiles = lines(
    git('ls-files', '--cached', '--others', '--exclude-standard', '--', '*.md')
  ).filter((file) => existsSync(file) && !file.startsWith('docs/templates/'))

  const results = {
    Migrations: [
      ...checkMigrationNames(
        migrationNames,
        added.map((change) => path.posix.basename(change.path))
      ),
      ...checkMigrationHistory(migrationChanges),
    ],
    'Database types': checkDatabaseTypes(
      added
        .filter((change) => change.path.endsWith('.sql'))
        .map((change) => ({ path: change.path, sql: readFileSync(change.path, 'utf8') })),
      changesSince(base, TYPES_FILE).length > 0
    ),
    'Markdown links': checkMarkdownLinks(
      markdownFiles.map((file) => ({ file, markdown: readFileSync(file, 'utf8') })),
      existsSync
    ),
    'ADR numbers': checkAdrNumbers(readdirSync(ADR_DIR)),
  }

  let failed = false
  for (const [name, problems] of Object.entries(results)) {
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}`)
    for (const problem of problems) console.log(`       ${problem}`)
    failed ||= problems.length > 0
  }
  if (failed) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
