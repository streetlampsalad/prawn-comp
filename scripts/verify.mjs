// Every quality gate, run the same way locally and in CI: `npm run verify`.
// All steps run even after a failure, so one pass reports everything to fix.

import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

// The build must work in a bare checkout and never reach a real service, so these
// override anything in .env.local.
const BUILD_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://placeholder.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  HOST_EMAIL: 'ci@example.com',
  HOST_EMAILS: 'ci@example.com',
  GEMINI_API_KEY: '',
  GOOGLE_MAPS_API_KEY: '',
}

const STEPS = [
  { name: 'Repo checks', command: 'node scripts/check-repo.mjs' },
  { name: 'Lint', command: 'npm run lint -- --max-warnings 0' },
  { name: 'Type-check', command: 'npm run type-check' },
  { name: 'Tests and coverage', command: 'npm test -- --coverage' },
  { name: 'Build', command: 'npm run build', env: BUILD_ENV },
]

const inActions = Boolean(process.env.GITHUB_ACTIONS)

const results = STEPS.map(({ name, command, env }) => {
  console.log(inActions ? `::group::${name}` : `\n=== ${name}: ${command}`)
  const started = Date.now()
  // A single command string with a shell, because `npm` is a .cmd file on Windows.
  const { status } = spawnSync(command, {
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
  if (inActions) console.log('::endgroup::')
  const passed = status === 0
  if (inActions && !passed) console.log(`::error title=${name} failed::Run \`${command}\``)
  return { name, command, passed, seconds: Math.round((Date.now() - started) / 1000) }
})

console.log('\nResults')
for (const { name, passed, seconds, command } of results) {
  console.log(`  ${passed ? 'pass' : 'FAIL'}  ${name} (${seconds}s)${passed ? '' : `  -> ${command}`}`)
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = results.map(
    ({ name, passed, seconds }) => `| ${name} | ${passed ? '✅ pass' : '❌ fail'} | ${seconds}s |`
  )
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    ['| Gate | Result | Time |', '|---|---|---|', ...rows, ''].join('\n')
  )
}

process.exit(results.every((result) => result.passed) ? 0 : 1)
