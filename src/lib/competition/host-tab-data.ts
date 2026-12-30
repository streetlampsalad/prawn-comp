import type { HostTab } from './host-tabs'

/**
 * Which tables / derived assets a Host dashboard tab needs on top of the competition row
 * itself (which every tab loads). Each tab page only runs the queries it lists, so a
 * Setup edit no longer re-reads every score and Reveal clip, and a Judge's submission no
 * longer re-signs every media URL.
 */
export type HostDataKey =
  | 'peelers'
  | 'pastWins'
  | 'cartoonPortraits'
  | 'criteria'
  | 'prawns'
  | 'prawnMedia'
  | 'welcomeBanner'
  | 'judges'
  | 'scores'
  | 'comments'
  | 'aiVerdicts'
  | 'aiVerdictScores'
  | 'aiVerdictComments'
  | 'reveal'
  | 'revealLines'
  | 'revealClips'
  | 'moments'
  | 'resultsPosters'

const AI_VERDICT_KEYS: HostDataKey[] = [
  'aiVerdicts',
  'aiVerdictScores',
  'aiVerdictComments',
]

const HOST_TAB_DATA: Record<HostTab, readonly HostDataKey[]> = {
  // Details, Location, Welcome Banner (which can draw in cartoons and crown the last
  // winner), AI Judge switch (in Setup), Start Judging checklist,
  // Prawns & Media, Criteria, Rules.
  setup: [
    'peelers',
    'pastWins',
    'cartoonPortraits',
    'criteria',
    'prawns',
    'prawnMedia',
    'welcomeBanner',
    'judges',
    ...AI_VERDICT_KEYS,
  ],
  // Judge list, invites and progress; replacing a Judge needs the Peelers.
  judges: ['peelers', 'criteria', 'prawns', 'judges', 'scores'],
  // Ranking, Tie-break, AI Judge, Verdict history, Close/Reopen, Past Win, and the Results
  // Poster, which draws in cartoons.
  results: [
    'peelers',
    'pastWins',
    'cartoonPortraits',
    'resultsPosters',
    'criteria',
    'prawns',
    'judges',
    'scores',
    'comments',
    ...AI_VERDICT_KEYS,
  ],
  // The Reveal plan is built from the whole competition, plus the Reveal itself and Moments.
  reveal: [
    'peelers',
    'pastWins',
    'criteria',
    'prawns',
    'prawnMedia',
    'welcomeBanner',
    'judges',
    'scores',
    'comments',
    ...AI_VERDICT_KEYS,
    'reveal',
    'revealLines',
    'revealClips',
    'moments',
  ],
  // Delete only needs the competition row.
  settings: [],
}

export function resolveHostTabDataNeeds(tab: HostTab): ReadonlySet<HostDataKey> {
  return new Set(HOST_TAB_DATA[tab])
}
