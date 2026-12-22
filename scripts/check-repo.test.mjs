import { describe, expect, it } from 'vitest'
import {
  changesTableShape,
  checkAdrNumbers,
  checkDatabaseTypes,
  checkMarkdownLinks,
  checkMigrationHistory,
  checkMigrationNames,
  relativeLinks,
} from './check-repo.mjs'

describe('checkMigrationNames', () => {
  const existing = ['202610170001_first.sql', '202611010002_second.sql']

  it('accepts well formed, unique, ordered names', () => {
    const added = '202612010003_third.sql'
    expect(checkMigrationNames([...existing, added], [added])).toEqual([])
  })

  it('rejects a badly formed name', () => {
    expect(checkMigrationNames(['add_things.sql'])).toHaveLength(1)
  })

  it('rejects a reused sequence number', () => {
    const problems = checkMigrationNames([...existing, '202612010002_clash.sql'])
    expect(problems[0]).toContain('already used by 202611010002_second.sql')
  })

  it('rejects a new migration that sorts before an existing one', () => {
    const added = '202610180009_late.sql'
    const problems = checkMigrationNames([...existing, added], [added])
    expect(problems[0]).toContain('must sort after 202611010002_second.sql')
  })
})

describe('checkMigrationHistory', () => {
  it('allows additions and rejects edits, deletions and renames', () => {
    const problems = checkMigrationHistory([
      { status: 'A', path: 'new.sql' },
      { status: 'M', path: 'edited.sql' },
      { status: 'D', path: 'deleted.sql' },
      { status: 'R', path: 'renamed.sql' },
    ])
    expect(problems.map((problem) => problem.split(':')[0])).toEqual([
      'edited.sql',
      'deleted.sql',
      'renamed.sql',
    ])
  })
})

describe('changesTableShape', () => {
  it.each([
    'create table public.things (id uuid primary key);',
    'CREATE TABLE IF NOT EXISTS public.things ();',
    'drop table public.things;',
    'alter table public.competitions add column if not exists notes text;',
    'alter table public.competitions add notes text;',
    'alter table public.competitions\n  drop column notes;',
    'alter table public.competitions rename column name to title;',
    'alter table public.competitions rename name to title;',
    'alter table public.competitions rename to contests;',
  ])('detects %s', (sql) => {
    expect(changesTableShape(sql)).toBe(true)
  })

  it.each([
    'alter table public.competitions enable row level security;',
    'alter table public.scores add constraint value_range check (value > 0);',
    'alter table public.scores drop constraint value_range;',
    'alter table public.scores rename constraint a to b;',
    'alter table public.scores alter column value drop not null;',
    'alter table public.scores alter column value set default 1;',
    'alter publication supabase_realtime add table public.scores;',
    'create or replace function f() returns int language sql as $$ select 1 $$;',
    '-- create table in a comment only\nselect 1;',
    "select 'create table x';",
  ])('ignores %s', (sql) => {
    expect(changesTableShape(sql)).toBe(false)
  })
})

describe('checkDatabaseTypes', () => {
  const migration = { path: 'm.sql', sql: 'create table t ();' }

  it('fails when a table changes and the types do not', () => {
    expect(checkDatabaseTypes([migration], false)).toHaveLength(1)
  })

  it('passes when the types changed too', () => {
    expect(checkDatabaseTypes([migration], true)).toEqual([])
  })
})

describe('Markdown links', () => {
  it('finds only relative links outside code', () => {
    const markdown = [
      '[a](./a.md) [b](https://example.com) [c](#heading) [d](<b c.md>)',
      '`[e](nope.md)`',
      '```',
      '[f](nope.md)',
      '```',
      '[ref]: ../g.md',
    ].join('\n')
    expect(relativeLinks(markdown)).toEqual(['./a.md', 'b c.md', '../g.md'])
  })

  it('resolves links from the linking file and reports missing ones', () => {
    const files = new Set(['docs/a.md', 'GLOSSARY.md'])
    const problems = checkMarkdownLinks(
      [{ file: 'docs/index.md', markdown: '[a](a.md#top) [g](../GLOSSARY.md) [x](missing.md)' }],
      (target) => files.has(target)
    )
    expect(problems).toEqual(['docs/index.md: broken link to missing.md'])
  })
})

describe('checkAdrNumbers', () => {
  it('rejects a reused number', () => {
    expect(checkAdrNumbers(['0001-a.md', '0002-b.md', '0002-c.md'])).toHaveLength(1)
  })
})
