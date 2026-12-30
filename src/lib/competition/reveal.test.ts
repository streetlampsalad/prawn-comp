import { describe, expect, it } from 'vitest'
import { calculateCompetitionResults } from './domain'
import {
  OPENING_CLIP_MAX_CARTOON_REFS,
  buildGoogleWeatherLookupUrls,
  buildLocationBriefingPrompt,
  buildAdultCondensePrompt,
  buildChampionSongLyrics,
  buildChampionSongPrompt,
  CHAMPION_SONG_UPLOAD_MAX_BYTES,
  checkChampionSongUpload,
  computeChampionSongFingerprint,
  generateChampionSongStoragePath,
  isChampionSongPath,
  needsChampionSong,
  planChampionSongRun,
  type RevealRecord,
  buildOpeningClipPrompts,
  buildPeelerCartoonPortraitPrompt,
  buildPodiumClipPrompts,
  computeTargetClipSeconds,
  selectPodiumClipPlaces,
  buildRevealPlan,
  buildRevealScriptPrompt,
  buildRevealTtsRequest,
  canCreateReveal,
  createInitialPlaybackArrivalState,
  evaluateRevealGenerationInProgress,
  evaluateRevealStaleness,
  formatGoogleWeatherSummary,
  generatePeelerCartoonStoragePath,
  generatePeelerPortraitStoragePath,
  generateRevealCartoonSnapshotPath,
  generateRevealClipStoragePath,
  generateRevealOpeningClipStoragePath,
  generateRevealTtsStoragePath,
  AI_VERDICT_POLL_FALLBACK_MS,
  AI_VERDICT_POLL_NO_REALTIME_MS,
  computeDeterministicHash,
  computeLocationBriefingFingerprint,
  resolveAiVerdictPollIntervalMs,
  isRevealClipHeartbeatOnlyChange,
  selectClipPlacesToRegenerate,
  isRevealClipStuckGenerating,
  REVEAL_CLIP_HEARTBEAT_INTERVAL_MS,
  REVEAL_CLIP_STUCK_THRESHOLD_MS,
  maskPrawnLabelsInComment,
  mayRevealSwear,
  VERBATIM_LINE_MODEL_ID,
  getVerbatimRevealLines,
  limitToOneSentence,
  parseAdultCondenseResponse,
  parseRevealScriptResponse,
  resolveRevealClipResumeInteractionId,
  reducePlaybackArrival,
  resolveBeatSoundEffect,
  resolveCompetitionLiveSubscriptionPolicy,
  resolvePodiumUnmaskPlaybackMode,
  type RevealClipRecord,
  type RevealLineRecord,
} from './reveal'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'

describe('canCreateReveal (Issue #58)', () => {
  it('allows creating a Reveal only when the competition is Closed, has ranked prawns, and has no unsettled Shared Place', () => {
    expect(
      canCreateReveal({
        stage: 'setup',
        hasUnsettledSharedPlace: false,
        rankedPrawnCount: 4,
      })
    ).toEqual({
      allowed: false,
      reason: 'Close the Competition first before creating the Reveal.',
    })

    expect(
      canCreateReveal({
        stage: 'judging',
        hasUnsettledSharedPlace: false,
        rankedPrawnCount: 4,
      })
    ).toEqual({
      allowed: false,
      reason: 'Close the Competition first before creating the Reveal.',
    })

    expect(
      canCreateReveal({
        stage: 'closed',
        hasUnsettledSharedPlace: true,
        rankedPrawnCount: 4,
      })
    ).toEqual({
      allowed: false,
      reason:
        'Settle every Shared Place with a Host Tie-break before creating the Reveal.',
    })

    expect(
      canCreateReveal({
        stage: 'closed',
        hasUnsettledSharedPlace: false,
        rankedPrawnCount: 0,
      })
    ).toEqual({
      allowed: false,
      reason: 'At least one ranked prawn is needed to create the Reveal.',
    })

    expect(
      canCreateReveal({
        stage: 'closed',
        hasUnsettledSharedPlace: false,
        rankedPrawnCount: 4,
      })
    ).toEqual({ allowed: true })
  })
})

describe('buildRevealPlan (Issue #58)', () => {
  const criteria = [
    { id: 'c1', weight: 1 },
    { id: 'c2', weight: 1 },
  ]

  const baseJudges = [
    {
      id: 'j1',
      name: 'Aunty Sue',
      nominator_peeler_id: 'pe1',
      nominator_name: 'Dave',
      submitted_at: '2026-12-25T05:00:00Z',
      excluded: false,
      entered_by_host: false,
      top_pick_prawn_id: 'p1',
    },
    {
      id: 'j2',
      name: 'Grandpa Bob',
      nominator_peeler_id: null,
      nominator_name: null,
      submitted_at: '2026-12-25T05:05:00Z',
      excluded: false,
      entered_by_host: true,
      top_pick_prawn_id: 'p1',
    },
    {
      id: 'j3-excl',
      name: 'Rigged Uncle',
      nominator_peeler_id: 'pe4',
      nominator_name: 'Sam',
      submitted_at: '2026-12-25T05:10:00Z',
      excluded: true,
      entered_by_host: false,
      top_pick_prawn_id: 'p4',
    },
  ]

  const fivePrawns = [
    {
      id: 'p1',
      label: 'A',
      peeler_id: 'pe1',
      peeler_name: 'Dave',
      disqualified: false,
      tiebreak_position: null,
      media: [
        {
          id: 'm1',
          storage_path: 'c1/p1/img.jpg',
          kind: 'photo' as const,
          mime_type: 'image/jpeg',
          caption: 'Clean tail',
          sort_order: 0,
          signed_url: 'https://example.com/p1.jpg',
        },
      ],
    },
    {
      id: 'p2',
      label: 'B',
      peeler_id: 'pe2',
      peeler_name: 'Kate',
      disqualified: false,
      tiebreak_position: 1,
      media: [],
    },
    {
      id: 'p3',
      label: 'C',
      peeler_id: 'pe3',
      peeler_name: 'Mum',
      disqualified: false,
      tiebreak_position: 2,
      media: [],
    },
    {
      id: 'p4',
      label: 'D',
      peeler_id: 'pe4',
      peeler_name: 'Sam',
      disqualified: false,
      tiebreak_position: null,
      media: [],
    },
    {
      id: 'p5-dq',
      label: 'E',
      peeler_id: 'pe5',
      peeler_name: 'Cheater Tom',
      disqualified: true,
      tiebreak_position: null,
      media: [],
    },
  ]

  // Scores:
  // p1 (A): j1=20, j2=20 -> 20.0 (1st)
  // p2 (B): j1=16, j2=16 -> 16.0 (tied with p3, settled by tiebreak_position=1 -> 2nd)
  // p3 (C): j1=16, j2=16 -> 16.0 (settled by tiebreak_position=2 -> 3rd)
  // p4 (D): j1=10, j2=12 -> 11.0 (4th)
  // p5-dq (E): disqualified -> Hall of Shame
  const baseScores = [
    { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c1', value: 10 },
    { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c2', value: 10 },
    { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c1', value: 10 },
    { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c2', value: 10 },

    { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c1', value: 8 },
    { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c2', value: 8 },
    { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c1', value: 8 },
    { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c2', value: 8 },

    { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c1', value: 8 },
    { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c2', value: 8 },
    { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c1', value: 8 },
    { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c2', value: 8 },

    { judge_id: 'j1', prawn_id: 'p4', criterion_id: 'c1', value: 5 },
    { judge_id: 'j1', prawn_id: 'p4', criterion_id: 'c2', value: 5 },
    { judge_id: 'j2', prawn_id: 'p4', criterion_id: 'c1', value: 6 },
    { judge_id: 'j2', prawn_id: 'p4', criterion_id: 'c2', value: 6 },

    { judge_id: 'j3-excl', prawn_id: 'p4', criterion_id: 'c1', value: 10 },
    { judge_id: 'j3-excl', prawn_id: 'p4', criterion_id: 'c2', value: 10 },
  ]

  const baseComments = [
    {
      judge_id: 'j1',
      prawn_id: 'p4',
      comment: 'Looks like it lost a fight with a lawnmower',
      hidden_in_reveal: false,
    },
    {
      judge_id: 'j2',
      prawn_id: 'p4',
      comment: 'Too mean to show on TV',
      hidden_in_reveal: true,
    },
    {
      judge_id: 'j3-excl',
      prawn_id: 'p4',
      comment: 'Best prawn ever from excluded judge',
      hidden_in_reveal: false,
    },
    {
      judge_id: 'j1',
      prawn_id: 'p1',
      comment: 'Absolute work of art!',
      hidden_in_reveal: false,
    },
  ]

  const pastWins = [
    { id: 'w1', peeler_id: 'pe1', peeler_name: 'Dave', year: 2023 },
    { id: 'w2', peeler_id: 'pe1', peeler_name: 'Dave', year: 2025 },
    // Current competition year (2026) recorded early must be excluded!
    { id: 'w3', peeler_id: 'pe1', peeler_name: 'Dave', year: 2026 },
    // Older pre-reference year (2019) has no Reference Prawn photo
    { id: 'w0', peeler_id: 'pe2', peeler_name: 'Kate', year: 2019 },
  ]

  it('builds segments in order (intro -> hallOfFame -> hallOfFame/Shame -> countdown last..4th -> podium 3rd..1st -> finale) with exact filtering and Past Win flair', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const referencePrawns = deriveReferencePrawns()

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: 'https://example.com/banner.jpg',
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: {
        id: 'ai-v1',
        model_id: 'gemini-3.8-flash',
        overall_commentary: 'What a thrilling year of prawn peeling!',
        top_pick_prawn_id: 'p1',
        comments: [
          { prawn_id: 'p4', comment: 'Beep boop, Prawn D had a rough day!' },
          { prawn_id: 'p1', comment: 'Supreme shell removal!' },
        ],
      },
      pastWins,
      referencePrawns,
      referenceBucketPublicUrlBase:
        'https://proj.supabase.co/storage/v1/object/public/reference-prawns',
    })

    expect(plan.segments.map((s) => s.kind)).toEqual([
      'intro',
      'hallOfFame',
      'hallOfShame',
      'countdown',
      'podium',
      'finale',
    ])

    // Intro checks: judge roll call includes counted judges with nominator or Bonus Judge, excluding excluded judges
    const intro = plan.segments.find((s) => s.kind === 'intro')!
    expect(intro.kind === 'intro' && intro.judgesRollCall).toEqual([
      {
        id: 'j1',
        name: 'Aunty Sue',
        nominatorName: 'Dave',
        isBonus: false,
      },
      {
        id: 'j2',
        name: 'Grandpa Bob',
        nominatorName: null,
        isBonus: true,
      },
    ])

    // Hall of Fame checks: excludes 2026, sorted ascending (2019, 2023, 2025), pairs 2023 -> 2023-C.jpg and 2025 -> 2025-A.jpg, 2019 -> null
    const hof = plan.segments.find((s) => s.kind === 'hallOfFame')!
    expect(hof.kind === 'hallOfFame' && hof.champions).toEqual([
      {
        year: 2019,
        peelerId: 'pe2',
        peelerName: 'Kate',
        referencePrawnLabel: null,
        referenceImageUrl: null,
      },
      {
        year: 2023,
        peelerId: 'pe1',
        peelerName: 'Dave',
        referencePrawnLabel: 'C',
        referenceImageUrl:
          'https://proj.supabase.co/storage/v1/object/public/reference-prawns/2023-C.jpg',
      },
      {
        year: 2025,
        peelerId: 'pe1',
        peelerName: 'Dave',
        referencePrawnLabel: 'A',
        referenceImageUrl:
          'https://proj.supabase.co/storage/v1/object/public/reference-prawns/2025-A.jpg',
      },
    ])

    // Hall of Shame checks: includes p5-dq
    const hos = plan.segments.find((s) => s.kind === 'hallOfShame')!
    expect(
      hos.kind === 'hallOfShame' && hos.disqualifiedPrawns.map((p) => p.prawnId)
    ).toEqual(['p5-dq'])

    // Countdown checks: 4th place only (since 3rd, 2nd, 1st are on podium)
    const countdown = plan.segments.find((s) => s.kind === 'countdown')!
    expect(
      countdown.kind === 'countdown' && countdown.places.map((p) => p.place)
    ).toEqual([4])

    const place4 = countdown.kind === 'countdown' ? countdown.places[0] : null!
    // Beats for place 4: teaser, judgeComment (only j1; j2 is hidden, j3-excl is excluded), roboComment, scores, unmask (no media beat before unmask)
    expect(place4.beats.map((b) => b.kind)).toEqual([
      'teaser',
      'judgeComment',
      'roboComment',
      'scores',
      'unmask',
    ])
    const p4CommentBeats = place4.beats.filter((b) => b.kind === 'judgeComment')
    expect(p4CommentBeats).toHaveLength(1)
    expect(
      p4CommentBeats[0].kind === 'judgeComment' && p4CommentBeats[0].judgeName
    ).toBe('Aunty Sue')

    const p4RoboBeat = place4.beats.find((b) => b.kind === 'roboComment')!
    expect(
      p4RoboBeat.kind === 'roboComment' && p4RoboBeat.countedInResults
    ).toBe(false)

    // Podium checks: 3rd (p3), 2nd (p2), 1st (p1)
    const podium = plan.segments.find((s) => s.kind === 'podium')!
    expect(
      podium.kind === 'podium' &&
        podium.places.map((p) => ({
          place: p.place,
          prawnId: p.prawnId,
          settledByTiebreak: p.settledByTiebreak,
          targetClipSeconds: p.targetClipSeconds,
        }))
    ).toEqual([
      {
        place: 3,
        prawnId: 'p3',
        settledByTiebreak: true,
        targetClipSeconds: null,
      },
      {
        place: 2,
        prawnId: 'p2',
        settledByTiebreak: true,
        targetClipSeconds: null,
      },
      {
        place: 1,
        prawnId: 'p1',
        settledByTiebreak: false,
        targetClipSeconds: 10,
      },
    ])

    // 1st place Dave has Past Wins in 2023 and 2025 (2026 excluded) -> 2x champion, defending champion
    const place1 = podium.kind === 'podium' ? podium.places[2] : null!
    expect(place1.pastWinFlair).toEqual({
      winCount: 2,
      years: [2023, 2025],
      isDefendingChampion: true,
      badgeText: '🏆 2× Champion (2023, 2025) · Defending Champion',
    })
    // The champion is crowned straight after 2nd place, then judged (SPEC-v16)
    expect(place1.beats.map((b) => b.kind)).toEqual([
      'unmask',
      'judgeComment',
      'roboComment',
      'scores',
    ])
  })

  describe('champion first (SPEC-v16)', () => {
    const planFor = (prawns: typeof fivePrawns) =>
      buildRevealPlan({
        competition: {
          id: 'comp-2026',
          name: 'Prawn Cup',
          year: 2026,
          welcomeBannerUrl: null,
          aiJudgeCountInResults: false,
        },
        results: calculateCompetitionResults({
          prawns,
          criteria,
          judges: baseJudges,
          scores: baseScores,
          countedAiVerdict: null,
        }),
        prawns,
        judges: baseJudges,
        comments: [
          { judge_id: 'j1', prawn_id: 'p1', comment: 'Prawn A beats Prawn B.' },
          { judge_id: 'j1', prawn_id: 'p2', comment: 'Lovely work.' },
        ],
        activeAiVerdict: {
          id: 'ai-v1',
          model_id: 'gemini-test',
          overall_commentary: null,
          top_pick_prawn_id: 'p1',
          comments: [{ prawn_id: 'p1', comment: 'Prawn A is flawless.' }],
        },
        pastWins: [],
        referencePrawns: [],
        referenceBucketPublicUrlBase: '',
      })

    it.each([1, 2, 5])('unmasks the champion before judging it, with %i prawns', (count) => {
      const plan = planFor(fivePrawns.slice(0, count))
      const championKeys = plan.flatBeats.filter((b) => b.place === 1).map((b) => b.beatKey)
      expect(championKeys).toEqual([
        'place-1/unmask',
        'place-1/comment-j1',
        'place-1/robo',
        'place-1/scores',
      ])
      // Everything before the Unmask keeps the champion secret.
      const unmaskAt = plan.flatBeats.findIndex((b) => b.beatKey === 'place-1/unmask')
      for (const beat of plan.flatBeats.slice(0, unmaskAt)) {
        expect(beat.defaultText).not.toContain('Dave')
      }
      expect(plan.flatBeats.at(-1)?.segmentKind).toBe('finale')
    })

    it('leaves letters in the champion comments and names the champion with the score', () => {
      const champion = planFor(fivePrawns).flatBeats.filter((b) => b.place === 1)
      const byKind = new Map(champion.map((b) => [b.placeBeat?.kind, b]))
      expect(byKind.get('judgeComment')?.defaultText).toContain('Prawn A beats Prawn B.')
      expect(byKind.get('roboComment')?.defaultText).toContain('Prawn A is flawless.')
      expect(byKind.get('scores')?.defaultText).toContain('Dave')
    })

    it('keeps the winner\'s Podium Clip fingerprint, so no video is redone', () => {
      const podium = planFor(fivePrawns).segments.find((s) => s.kind === 'podium')
      const winner = podium?.kind === 'podium' ? podium.places.at(-1) : undefined
      expect(winner?.clipSourceFingerprint).toBe(
        computeDeterministicHash({
          place: 1,
          prawnId: 'p1',
          prawnLabel: 'A',
          peelerName: 'Dave',
          targetClipSeconds: 10,
          firstMediaPath: 'c1/p1/img.jpg',
        })
      )
    })

    it('makes the saved champion Unmask and finale lines out of date, but not 2nd place', () => {
      const plan = planFor(fivePrawns)
      // How both were fingerprinted before the champion moved to the front.
      const before = (place: number) => {
        const beat = plan.flatBeats.find((b) => b.beatKey === `place-${place}/unmask`)!
        const entry = beat.placeEntry!
        return computeDeterministicHash({
          beatKey: beat.beatKey,
          place,
          prawnId: entry.prawnId,
          prawnLabel: entry.prawnLabel,
          peelerId: entry.peelerId,
          peelerName: entry.peelerName,
          finalScore: entry.finalScore,
          pastWinFlair: entry.pastWinFlair,
          isPodium: true,
          targetClipSeconds: entry.targetClipSeconds,
        })
      }
      const fingerprint = (beatKey: string) =>
        plan.flatBeats.find((b) => b.beatKey === beatKey)?.sourceFingerprint
      expect(fingerprint('place-2/unmask')).toBe(before(2))
      expect(fingerprint('place-1/unmask')).not.toBe(before(1))

      const finale = plan.segments.find((s) => s.kind === 'finale')!
      const oldFinale = computeDeterministicHash({
        segment: 'finale',
        ranking: (finale.kind === 'finale' ? finale.rankedPrawns : []).map((r) => ({
          place: r.place,
          prawnId: r.prawnId,
          peelerId: r.peelerId,
          peelerName: r.peelerName,
          finalScore: r.finalScore,
          settledByTiebreak: r.settledByTiebreak,
        })),
      })
      expect(fingerprint('finale')).not.toBe(oldFinale)
    })

    it('tells the script writer the champion is already unmasked on the later beats', () => {
      const prompt = buildRevealScriptPrompt({ plan: planFor(fivePrawns) })
      expect(prompt.systemInstruction).toMatch(/1st place is unmasked FIRST/)
      expect(prompt.inputText).toMatch(/Dave is now unmasked/)
      expect(prompt.inputText).toMatch(/song/i)
    })
  })

  it('omits Hall of Shame when no prawns are Disqualified, omits roboComment when no AI Verdict is active, and shrinks podium for 1-3 prawns', () => {
    const threePrawns = fivePrawns.slice(0, 3)
    const results = calculateCompetitionResults({
      prawns: threePrawns,
      criteria,
      judges: baseJudges.slice(0, 2),
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-small',
        name: 'Small Comp',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: threePrawns,
      judges: baseJudges.slice(0, 2),
      comments: [],
      activeAiVerdict: null,
      pastWins: [],
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    // No hallOfShame
    expect(plan.segments.map((s) => s.kind)).toEqual([
      'intro',
      'hallOfFame',
      'countdown',
      'podium',
      'finale',
    ])

    // With 3 prawns: countdown has 3rd place, podium shrinks to top 2 (2nd and 1st)
    const countdown = plan.segments.find((s) => s.kind === 'countdown')!
    expect(
      countdown.kind === 'countdown' && countdown.places.map((p) => p.place)
    ).toEqual([3])

    const podium = plan.segments.find((s) => s.kind === 'podium')!
    expect(
      podium.kind === 'podium' && podium.places.map((p) => p.place)
    ).toEqual([2, 1])

    // No roboComment beat when activeAiVerdict is null
    for (const place of podium.kind === 'podium' ? podium.places : []) {
      expect(place.beats.some((b) => b.kind === 'roboComment')).toBe(false)
    }
  })

  it('produces a deterministic planFingerprint that changes when and only when content-affecting inputs change', () => {
    const threePrawns = fivePrawns.slice(0, 3)
    const results = calculateCompetitionResults({
      prawns: threePrawns,
      criteria,
      judges: baseJudges.slice(0, 2),
      scores: baseScores,
      countedAiVerdict: null,
    })

    const baseInput = {
      competition: {
        id: 'comp-fp',
        name: 'Fingerprint Comp',
        year: 2026,
        welcomeBannerUrl: 'https://example.com/signed-token-1',
        aiJudgeCountInResults: false,
      },
      results,
      prawns: threePrawns,
      judges: baseJudges.slice(0, 2),
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    }

    const plan1 = buildRevealPlan(baseInput)
    // Changing ephemeral signed URL does NOT change fingerprint
    const planSame = buildRevealPlan({
      ...baseInput,
      competition: {
        ...baseInput.competition,
        welcomeBannerUrl: 'https://example.com/signed-token-2',
      },
    })
    expect(plan1.planFingerprint).toBe(planSame.planFingerprint)

    // Hiding a visible comment on a ranked prawn DOES change fingerprint
    const planHiddenChanged = buildRevealPlan({
      ...baseInput,
      comments: baseComments.map((c) =>
        c.prawn_id === 'p1' ? { ...c, hidden_in_reveal: true } : c
      ),
    })
    expect(planHiddenChanged.planFingerprint).not.toBe(plan1.planFingerprint)
  })

  it('builds a Reveal Script prompt that requests every beatKey, enforces PG prawn-only roasts & no early spoilers, and excludes hidden/excluded comments and current-year Past Wins (Issue #59)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: {
        id: 'ai-v1',
        model_id: 'gemini-3.8-flash',
        overall_commentary: 'What a thrilling year of prawn peeling!',
        top_pick_prawn_id: 'p1',
        comments: [
          { prawn_id: 'p4', comment: 'Beep boop, Prawn D had a rough day!' },
          { prawn_id: 'p1', comment: 'Supreme shell removal!' },
        ],
      },
      pastWins,
      referencePrawns: deriveReferencePrawns(),
      referenceBucketPublicUrlBase: '',
    })

    const prompt = buildRevealScriptPrompt({ plan })

    // 1. Every beat key in plan.flatBeats is requested in the schema
    expect(prompt.beatKeys).toEqual(plan.flatBeats.map((b) => b.beatKey))
    expect(prompt.responseSchema).toBeDefined()

    // 2. System instruction enforces PG family-roast tone, roasting prawns/peeling never the Peeler, and no early Peeler spoilers on teaser/pre-unmask beats
    expect(prompt.systemInstruction).toMatch(/PG/i)
    expect(prompt.systemInstruction).toMatch(/roast the prawn/i)
    expect(prompt.systemInstruction).toMatch(/never.*roast.*Peeler/i)
    expect(prompt.systemInstruction).toMatch(/teaser/i)
    expect(prompt.systemInstruction).toMatch(/never.*spoil|do not reveal.*Peeler/i)

    // 3. Input text includes counted non-hidden comments (with prawn labels masked before unmask), nominator relationships, Robo-Prawn commentary, and Past Wins (2019, 2023, 2025)
    expect(prompt.inputText).toContain(
      'Looks like it lost a fight with a lawnmower'
    )
    expect(prompt.inputText).toContain('Absolute work of art!')
    expect(prompt.inputText).toContain('Nominated by Dave')
    expect(prompt.inputText).toContain('Bonus Judge')
    expect(prompt.inputText).toContain('Beep boop, this prawn had a rough day!')
    expect(prompt.inputText).toContain('2019')
    expect(prompt.inputText).toContain('2023')
    expect(prompt.inputText).toContain('2025')

    // 4. Excludes hidden comments and excluded judge comments
    expect(prompt.inputText).not.toContain('Too mean to show on TV')
    expect(prompt.inputText).not.toContain(
      'Best prawn ever from excluded judge'
    )
    expect(prompt.inputText).not.toContain('Rigged Uncle')

    // 5. Can also build a prompt for a single beatKey regeneration
    const singlePrompt = buildRevealScriptPrompt({
      plan,
      onlyBeatKeys: ['place-4/teaser'],
    })
    expect(singlePrompt.beatKeys).toEqual(['place-4/teaser'])

    // 6. parseRevealScriptResponse validates and falls back to defaultText for missing beat keys
    const rawJson = JSON.stringify({
      lines: [
        {
          beat_key: 'intro',
          text: 'Welcome to the grand crustacean showdown!',
        },
        {
          beat_key: 'place-4/teaser',
          text: 'In 4th place, Prawn D had a rough encounter with a butter knife!',
        },
      ],
    })
    const parsed = parseRevealScriptResponse({
      rawJson,
      plan,
      requestedBeatKeys: ['intro', 'place-4/teaser'],
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.linesByBeatKey.get('intro')).toBe(
        'Welcome to the grand crustacean showdown!'
      )
      expect(parsed.linesByBeatKey.get('place-4/teaser')).toBe(
        'In 4th place, Prawn D had a rough encounter with a butter knife!'
      )
    }
  })

  it('builds Gemini 3.8 TTS single-speaker requests, storage paths, and sound effect cues (Issue #60)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const ttsReq = buildRevealTtsRequest({
      text: 'Welcome to the grand crustacean showdown!',
    })
    expect(ttsReq.model).toBe('gemini-3.8-flash-tts')
    expect(ttsReq.response_format).toEqual({
      type: 'audio',
      mime_type: 'audio/wav',
      sample_rate: 24000,
    })
    expect(ttsReq.generation_config.speech_config).toEqual([{ voice: 'Puck' }])
    expect(ttsReq.input[0].content[0].text).toBe(
      'Welcome to the grand crustacean showdown!'
    )
    expect(ttsReq.input[0].content[0].annotations[0]).toEqual({
      type: 'speech_metadata',
      style: expect.stringMatching(/theatrical|announcer|lively/i),
    })

    const storagePath = generateRevealTtsStoragePath({
      competitionId: 'comp-2026',
      beatKey: 'place-1/unmask',
      sourceFingerprint: 'abcdef1234567890',
    })
    expect(storagePath).toBe(
      'comp-2026/tts/place-1__unmask-abcdef1234567890.wav'
    )

    // Sound effects mapping
    const hosBeat = plan.flatBeats.find((b) => b.segmentKind === 'hallOfShame')!
    expect(resolveBeatSoundEffect(hosBeat, 4)).toBe('sadTrombone')

    const p4ScoresBeat = plan.flatBeats.find(
      (b) => b.beatKey === 'place-4/scores'
    )!
    expect(resolveBeatSoundEffect(p4ScoresBeat, 4)).toBe('drumroll')

    const p4UnmaskBeat = plan.flatBeats.find(
      (b) => b.beatKey === 'place-4/unmask'
    )!
    expect(resolveBeatSoundEffect(p4UnmaskBeat, 4)).toBe('sadTrombone')

    const p1UnmaskBeat = plan.flatBeats.find(
      (b) => b.beatKey === 'place-1/unmask'
    )!
    expect(resolveBeatSoundEffect(p1UnmaskBeat, 4)).toBe('fanfare')

    const finaleBeat = plan.flatBeats.find((b) => b.segmentKind === 'finale')!
    expect(resolveBeatSoundEffect(finaleBeat, 4)).toBe('applause')
  })

  it('builds Gemini Omni 1.2 Flash Podium Clip prompt plans and storage paths for 3rd (10s), 2nd (20s), and 1st (30s) places (Issue #61)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const podiumSeg = plan.segments.find((s) => s.kind === 'podium')!
    expect(podiumSeg.kind).toBe('podium')
    if (podiumSeg.kind !== 'podium') return

    const place3 = podiumSeg.places.find((p) => p.place === 3)!
    const place2 = podiumSeg.places.find((p) => p.place === 2)!
    const place1 = podiumSeg.places.find((p) => p.place === 1)!

    // SPEC-v9: only 1st place has a Podium Clip; 2nd and 3rd use the no-clip unmask
    expect(place3.targetClipSeconds).toBeNull()
    expect(place3.clipSourceFingerprint).toBeNull()
    expect(place2.targetClipSeconds).toBeNull()
    expect(place2.clipSourceFingerprint).toBeNull()
    expect(place1.targetClipSeconds).toBe(10)
    expect(place1.clipSourceFingerprint).toBeTruthy()
    expect(selectPodiumClipPlaces(podiumSeg.places).map((p) => p.place)).toEqual([1])
    expect(computeTargetClipSeconds(1)).toBe(10)
    expect(computeTargetClipSeconds(2)).toBeNull()
    expect(computeTargetClipSeconds(3)).toBeNull()

    // 1st place: one 720p 10s turn (no chained extensions), title text in the same shot
    const plan1 = buildPodiumClipPrompts(place1, 2026)
    expect(plan1.model).toBe('gemini-omni-1.2-flash')
    expect(plan1.aspectRatio).toBe('16:9')
    expect(plan1.resolution).toBe('720p')
    expect(plan1.targetSeconds).toBe(10)
    expect(plan1.turns).toHaveLength(1)
    expect(plan1.turns[0].durationSeconds).toBe(10)
    expect(plan1.turns[0].prompt).toContain('the reference image')
    expect(plan1.turns[0].prompt).not.toMatch(/<IMAGE_REF_\d>/)
    expect(plan1.turns[0].prompt).not.toMatch(/Extend this video/i)
    expect(plan1.turns[0].prompt).toContain(place1.peelerName)
    expect(plan1.turns[0].prompt).toContain('2026 CHAMPION')
    expect(plan1.turns[0].prompt).toContain('Defending Champion')
    expect(plan1.turns[0].prompt).toMatch(/no human faces|do not show any human/i)

    // With a Cartoon Portrait the second reference is the cartoon Peeler
    const plan1Cartoon = buildPodiumClipPrompts(place1, 2026, {
      hasCartoonPortrait: true,
    })
    expect(plan1Cartoon.turns).toHaveLength(1)
    expect(plan1Cartoon.turns[0].prompt).toContain('first reference image')
    expect(plan1Cartoon.turns[0].prompt).toContain('second reference image')
    expect(plan1Cartoon.turns[0].prompt).not.toMatch(/<IMAGE_REF_\d>/)
    expect(plan1Cartoon.turns[0].prompt).toMatch(/no real people/i)

    // Storage path
    const clipPath = generateRevealClipStoragePath({
      competitionId: 'comp-2026',
      place: 1,
      sourceFingerprint: '1234567890abcdef',
    })
    expect(clipPath).toBe('comp-2026/clips/place-1-1234567890abcdef.mp4')
  })

  it('detects per-beat and per-clip staleness when comment visibility, tie-breaks, or AI verdicts change while keeping unaffected beats clean (Issue #62)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const initialPlan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const storedReveal = {
      id: 'rev-1',
      competition_id: 'comp-2026',
      status: 'ready' as const,
      plan_fingerprint: initialPlan.planFingerprint,
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    }

    const storedLines = initialPlan.flatBeats.map((b, idx) => ({
      id: `line-${idx}`,
      reveal_id: 'rev-1',
      beat_key: b.beatKey,
      text: b.defaultText,
      edited_by_host: b.beatKey === 'intro',
      source_fingerprint: b.sourceFingerprint,
      model_id: 'gemini-3.8-flash',
      audio_path: `${b.beatKey}.wav`,
      audio_status: 'ready' as const,
      audio_error: null,
    }))

    const podiumSeg = initialPlan.segments.find((s) => s.kind === 'podium')!
    const storedClips =
      podiumSeg.kind === 'podium'
        ? podiumSeg.places.map((p) => ({
            id: `clip-${p.place}`,
            reveal_id: 'rev-1',
            place: p.place,
            prawn_id: p.prawnId,
            target_seconds: p.targetClipSeconds ?? 10,
            status: 'ready' as const,
            model_id: 'gemini-omni-1.2-flash',
            gemini_interaction_id: `v1_${p.place}`,
            storage_path: `clips/place-${p.place}.mp4`,
            error_message: null,
            source_fingerprint: p.clipSourceFingerprint ?? '',
          }))
        : []

    // 1. Freshly generated Reveal is completely up to date
    const cleanReport = evaluateRevealStaleness({
      plan: initialPlan,
      reveal: storedReveal,
      revealLines: storedLines,
      revealClips: storedClips,
      hasUnsettledSharedPlace: false,
    })
    expect(cleanReport.isOutOfDate).toBe(false)
    expect(cleanReport.staleBeatKeys).toEqual([])
    expect(cleanReport.staleClipPlaces).toEqual([])

    // 2. If 2nd and 3rd place swap via Host Tie-break, only 2nd/3rd place beats, finale, and 2nd/3rd Podium Clips become stale — intro, hallOfFame, 4th place, and 1st place Podium Clip remain clean!
    const swappedPrawns = fivePrawns.map((p) => {
      if (p.id === 'p3') return { ...p, tiebreak_position: 1 }
      if (p.id === 'p2') return { ...p, tiebreak_position: 2 }
      return p
    })
    const swappedResults = calculateCompetitionResults({
      prawns: swappedPrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })
    const swappedPlan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results: swappedResults,
      prawns: swappedPrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const swappedReport = evaluateRevealStaleness({
      plan: swappedPlan,
      reveal: storedReveal,
      revealLines: storedLines,
      revealClips: storedClips,
      hasUnsettledSharedPlace: false,
    })
    expect(swappedReport.isOutOfDate).toBe(true)
    expect(swappedReport.planFingerprintChanged).toBe(true)
    // Unaffected beats remain clean
    expect(swappedReport.staleBeatKeys).not.toContain('intro')
    expect(swappedReport.staleBeatKeys).not.toContain('hall-of-fame')
    expect(swappedReport.staleBeatKeys).not.toContain('place-4/teaser')
    expect(swappedReport.staleBeatKeys).not.toContain('place-1/unmask')
    // Swapped places 2 and 3 + finale are flagged stale
    expect(swappedReport.staleBeatKeys).toContain('place-3/unmask')
    expect(swappedReport.staleBeatKeys).toContain('place-2/unmask')
    expect(swappedReport.staleBeatKeys).toContain('finale')
    // 2nd and 3rd place have no clip (SPEC-v9), and the 1st place clip is NOT stale
    expect(swappedReport.staleClipPlaces).toEqual([])
    expect(swappedReport.summaryText).toMatch(/out of date/i)
  })

  it('after a Peeler Swap, marks only the parts that name those Peelers as out of date (SPEC-v15)', () => {
    const planFor = (prawns: typeof fivePrawns) =>
      buildRevealPlan({
        competition: {
          id: 'comp-2026',
          name: '2026 Bares Family Prawn Peeling Competition',
          year: 2026,
          welcomeBannerUrl: null,
          aiJudgeCountInResults: false,
        },
        results: calculateCompetitionResults({
          prawns,
          criteria,
          judges: baseJudges,
          scores: baseScores,
          countedAiVerdict: null,
        }),
        prawns,
        judges: baseJudges,
        comments: baseComments,
        activeAiVerdict: null,
        pastWins,
        referencePrawns: [],
        referenceBucketPublicUrlBase: '',
      })
    const places = (plan: ReturnType<typeof planFor>) =>
      plan.segments.flatMap((s) =>
        s.kind === 'countdown' || s.kind === 'podium' ? s.places : []
      )

    const before = planFor(fivePrawns)
    const staleAfterSwapping = (placeA: number, placeB: number) => {
      const [a, b] = [placeA, placeB].map((place) => {
        const { prawnId } = places(before).find((p) => p.place === place)!
        return fivePrawns.find((p) => p.id === prawnId)!
      })
      const after = planFor(
        fivePrawns.map((p) => {
          if (p.id === a.id) return { ...p, peeler_id: b.peeler_id, peeler_name: b.peeler_name }
          if (p.id === b.id) return { ...p, peeler_id: a.peeler_id, peeler_name: a.peeler_name }
          return p
        })
      )
      const report = evaluateRevealStaleness({
        plan: after,
        reveal: {
          id: 'rev-1',
          competition_id: 'comp-2026',
          status: 'ready',
          plan_fingerprint: before.planFingerprint,
          created_at: '2026-11-01T00:00:00Z',
          updated_at: '2026-11-01T00:00:00Z',
        },
        revealLines: before.flatBeats.map((beat) => ({
          id: beat.beatKey,
          reveal_id: 'rev-1',
          beat_key: beat.beatKey,
          text: beat.defaultText,
          edited_by_host: false,
          source_fingerprint: beat.sourceFingerprint,
          model_id: null,
          audio_path: `${beat.beatKey}.wav`,
          audio_status: 'ready',
          audio_error: null,
        })),
        revealClips: places(before).map((p) => ({
          id: `clip-${p.place}`,
          reveal_id: 'rev-1',
          place: p.place,
          prawn_id: p.prawnId,
          target_seconds: 10,
          status: 'ready',
          model_id: null,
          gemini_interaction_id: null,
          storage_path: `place-${p.place}.mp4`,
          error_message: null,
          source_fingerprint: p.clipSourceFingerprint ?? '',
        })),
      })
      return { after, report }
    }

    const winnerSwap = staleAfterSwapping(1, 4)
    expect(winnerSwap.report.staleBeatKeys).toEqual([
      'place-4/unmask',
      // The champion's lines come after the Unmask, so they name the Peeler (SPEC-v16).
      'place-1/unmask',
      'place-1/comment-j1',
      'place-1/scores',
      'finale',
    ])
    expect(winnerSwap.report.staleClipPlaces).toEqual([1])
    // Judging is untouched: each place keeps its Prawn, Final Score and comments.
    const judged = (plan: ReturnType<typeof planFor>) =>
      places(plan).map((p) => ({
        place: p.place,
        prawnId: p.prawnId,
        finalScore: p.finalScore,
        topPickCount: p.topPickCount,
        comments: p.beats.flatMap((b) => (b.kind === 'judgeComment' ? [b.comment] : [])),
      }))
    expect(judged(winnerSwap.after)).toEqual(judged(before))

    // Away from 1st place there is no video to pay for again.
    const lowerSwap = staleAfterSwapping(2, 4)
    expect(lowerSwap.report.staleBeatKeys).toEqual([
      'place-4/unmask',
      'place-2/unmask',
      'finale',
    ])
    expect(lowerSwap.report.staleClipPlaces).toEqual([])
  })

  it('tracks beat playback arrivals across begin, next, prev, jump, and replay (R) while ignoring prop/plan re-renders (Issue #64)', () => {
    const initial = createInitialPlaybackArrivalState(false)
    expect(initial).toEqual({
      hasBegun: false,
      beatIndex: 0,
      arrivalSeq: 0,
    })

    // Prop refresh or new signed URL token does not change arrivalSeq
    const afterRefresh = reducePlaybackArrival(
      initial,
      { type: 'PROP_REFRESH' },
      5
    )
    expect(afterRefresh).toBe(initial)

    // Replay before begun does nothing
    const replayBeforeBegun = reducePlaybackArrival(
      initial,
      { type: 'REPLAY' },
      5
    )
    expect(replayBeforeBegun).toBe(initial)

    // Begin starts at beat 0 with arrivalSeq = 1
    const begun = reducePlaybackArrival(initial, { type: 'BEGIN' }, 5)
    expect(begun).toEqual({
      hasBegun: true,
      beatIndex: 0,
      arrivalSeq: 1,
    })

    // Prop refresh while playing does not increment arrivalSeq
    const refreshWhilePlaying = reducePlaybackArrival(
      begun,
      { type: 'PROP_REFRESH' },
      5
    )
    expect(refreshWhilePlaying).toBe(begun)

    // Next advances beatIndex and increments arrivalSeq
    const beat1 = reducePlaybackArrival(begun, { type: 'NEXT' }, 5)
    expect(beat1).toEqual({
      hasBegun: true,
      beatIndex: 1,
      arrivalSeq: 2,
    })

    // Prev goes back to beat 0 and increments arrivalSeq so the beat replays
    const backTo0 = reducePlaybackArrival(beat1, { type: 'PREV' }, 5)
    expect(backTo0).toEqual({
      hasBegun: true,
      beatIndex: 0,
      arrivalSeq: 3,
    })

    // Prev at beat 0 does not increment arrivalSeq
    const prevAtStart = reducePlaybackArrival(backTo0, { type: 'PREV' }, 5)
    expect(prevAtStart).toBe(backTo0)

    // Replay (R) keeps beatIndex and increments arrivalSeq
    const replayed = reducePlaybackArrival(backTo0, { type: 'REPLAY' }, 5)
    expect(replayed).toEqual({
      hasBegun: true,
      beatIndex: 0,
      arrivalSeq: 4,
    })

    // Jump to beat 4 sets beatIndex = 4 and increments arrivalSeq
    const jumped = reducePlaybackArrival(
      replayed,
      { type: 'JUMP', beatIndex: 4 },
      5
    )
    expect(jumped).toEqual({
      hasBegun: true,
      beatIndex: 4,
      arrivalSeq: 5,
    })

    // Next at last beat does not increment arrivalSeq
    const nextAtEnd = reducePlaybackArrival(jumped, { type: 'NEXT' }, 5)
    expect(nextAtEnd).toBe(jumped)
  })

  it('detects whether Reveal generation is still in progress for the Still Generating banner (Issue #64)', () => {
    expect(
      evaluateRevealGenerationInProgress({
        reveal: {
          id: 'rev-1',
          competition_id: 'comp-2026',
          status: 'ready',
          plan_fingerprint: 'fp',
          created_at: '',
          updated_at: '',
        },
        revealLines: [
          {
            id: 'l1',
            reveal_id: 'rev-1',
            beat_key: 'intro',
            text: 'Hi',
            edited_by_host: false,
            source_fingerprint: 'fp',
            model_id: 'gemini-3.8-flash',
            audio_path: 'intro.wav',
            audio_status: 'ready',
            audio_error: null,
          },
        ],
        revealClips: [
          {
            id: 'c1',
            reveal_id: 'rev-1',
            place: 1,
            prawn_id: 'p1',
            target_seconds: 30,
            status: 'ready',
            model_id: 'gemini-omni-1.2-flash',
            gemini_interaction_id: 'int-1',
            storage_path: 'place-1.mp4',
            error_message: null,
            source_fingerprint: 'fp',
          },
        ],
      }).inProgress
    ).toBe(false)

    const partial = evaluateRevealGenerationInProgress({
      reveal: {
        id: 'rev-1',
        competition_id: 'comp-2026',
        status: 'ready',
        plan_fingerprint: 'fp',
        created_at: '',
        updated_at: '',
      },
      revealLines: [
        {
          id: 'l1',
          reveal_id: 'rev-1',
          beat_key: 'intro',
          text: 'Hi',
          edited_by_host: false,
          source_fingerprint: 'fp',
          model_id: 'gemini-3.8-flash',
          audio_path: null,
          audio_status: 'pending',
          audio_error: null,
        },
      ],
      revealClips: [
        {
          id: 'c1',
          reveal_id: 'rev-1',
          place: 1,
          prawn_id: 'p1',
          target_seconds: 30,
          status: 'generating',
          model_id: 'gemini-omni-1.2-flash',
          gemini_interaction_id: 'int-1',
          storage_path: null,
          error_message: null,
          source_fingerprint: 'fp',
        },
      ],
    })
    expect(partial.inProgress).toBe(true)
    expect(partial.pendingVoicesCount).toBe(1)
    expect(partial.pendingClipsCount).toBe(1)
  })

  it('resolves competition-page live subscription policy across Setup, Judging, and Closed stages (Issue #65)', () => {
    // 1. Setup: no live results or Reveal progress
    expect(
      resolveCompetitionLiveSubscriptionPolicy({
        stage: 'setup',
        reveal: null,
        revealLines: [],
        revealClips: [],
      })
    ).toEqual({
      subscribeLiveResults: false,
      enablePollingFallback: false,
      subscribeRevealProgress: false,
      tables: [],
    })

    // 2. Judging: live results + 15s polling fallback
    const judgingPolicy = resolveCompetitionLiveSubscriptionPolicy({
      stage: 'judging',
      reveal: null,
      revealLines: [],
      revealClips: [],
    })
    expect(judgingPolicy.subscribeLiveResults).toBe(true)
    expect(judgingPolicy.enablePollingFallback).toBe(true)
    expect(judgingPolicy.subscribeRevealProgress).toBe(false)
    expect(judgingPolicy.tables).toEqual([
      'competitions',
      'prawns',
      'judges',
      'scores',
      'prawn_comments',
      'ai_verdicts',
      'ai_verdict_scores',
      'ai_verdict_comments',
    ])

    // 3. Closed without a Reveal: no subscriptions or polling
    expect(
      resolveCompetitionLiveSubscriptionPolicy({
        stage: 'closed',
        reveal: null,
        revealLines: [],
        revealClips: [],
      })
    ).toEqual({
      subscribeLiveResults: false,
      enablePollingFallback: false,
      subscribeRevealProgress: false,
      tables: [],
    })

    // 4. Closed while Reveal is generating (or has pending voices/clips): only Reveal progress tables, no 15s polling
    expect(
      resolveCompetitionLiveSubscriptionPolicy({
        stage: 'closed',
        reveal: {
          id: 'rev-1',
          competition_id: 'comp-2026',
          status: 'generating',
          plan_fingerprint: 'fp',
          created_at: '',
          updated_at: '',
        },
        revealLines: [],
        revealClips: [],
      })
    ).toEqual({
      subscribeLiveResults: false,
      enablePollingFallback: false,
      subscribeRevealProgress: true,
      tables: ['reveals', 'reveal_lines', 'reveal_clips'],
    })

    // 5. Closed when Reveal and all lines/clips are ready or failed: unsubscribes completely
    expect(
      resolveCompetitionLiveSubscriptionPolicy({
        stage: 'closed',
        reveal: {
          id: 'rev-1',
          competition_id: 'comp-2026',
          status: 'ready',
          plan_fingerprint: 'fp',
          created_at: '',
          updated_at: '',
        },
        revealLines: [
          {
            id: 'l1',
            reveal_id: 'rev-1',
            beat_key: 'intro',
            text: 'Hi',
            edited_by_host: false,
            source_fingerprint: 'fp',
            model_id: 'gemini-3.8-flash',
            audio_path: 'intro.wav',
            audio_status: 'ready',
            audio_error: null,
          },
        ],
        revealClips: [
          {
            id: 'c1',
            reveal_id: 'rev-1',
            place: 1,
            prawn_id: 'p1',
            target_seconds: 30,
            status: 'failed',
            model_id: 'gemini-omni-1.2-flash',
            gemini_interaction_id: 'int-1',
            storage_path: null,
            error_message: 'Err',
            source_fingerprint: 'fp',
          },
        ],
      })
    ).toEqual({
      subscribeLiveResults: false,
      enablePollingFallback: false,
      subscribeRevealProgress: false,
      tables: [],
    })
  })

  it('resolves which Gemini interaction a single-turn clip should resume, and detects stuck generating clips (Issue #66, SPEC-v9)', () => {
    const base = {
      resumeExisting: true,
      sourceFingerprint: 'fp-1',
    }

    // 1. Fresh clip, or no stored row -> start a new interaction
    expect(
      resolveRevealClipResumeInteractionId({ ...base, existingRow: null })
    ).toBeNull()
    expect(
      resolveRevealClipResumeInteractionId({
        ...base,
        existingRow: { source_fingerprint: 'fp-1', gemini_interaction_id: null },
      })
    ).toBeNull()

    // 2. Created and in flight -> keep polling it instead of starting over
    expect(
      resolveRevealClipResumeInteractionId({
        ...base,
        existingRow: {
          source_fingerprint: 'fp-1',
          gemini_interaction_id: ' int-1 ',
        },
      })
    ).toBe('int-1')

    // 3. Legacy chained row with only last_completed_interaction_id -> reuse that finished video
    expect(
      resolveRevealClipResumeInteractionId({
        ...base,
        existingRow: {
          source_fingerprint: 'fp-1',
          gemini_interaction_id: null,
          last_completed_interaction_id: 'int-legacy-turn-0',
        },
      })
    ).toBe('int-legacy-turn-0')

    // 4. Changed inputs or an explicit "start over" never resume
    expect(
      resolveRevealClipResumeInteractionId({
        ...base,
        existingRow: {
          source_fingerprint: 'fp-OLD',
          gemini_interaction_id: 'int-1',
        },
      })
    ).toBeNull()
    expect(
      resolveRevealClipResumeInteractionId({
        ...base,
        resumeExisting: false,
        existingRow: {
          source_fingerprint: 'fp-1',
          gemini_interaction_id: 'int-1',
        },
      })
    ).toBeNull()

    // 5. Stuck detection based on staleness threshold (e.g. 20s)
    const nowMs = Date.parse('2026-11-01T08:50:00Z')
    expect(
      isRevealClipStuckGenerating({
        status: 'generating',
        updatedAt: '2026-11-01T08:47:56Z',
        nowMs,
        staleThresholdMs: 20_000,
      })
    ).toBe(true)

    expect(
      isRevealClipStuckGenerating({
        status: 'generating',
        updatedAt: '2026-11-01T08:49:50Z',
        nowMs,
        staleThresholdMs: 20_000,
      })
    ).toBe(false)

    expect(
      isRevealClipStuckGenerating({
        status: 'ready',
        updatedAt: '2026-11-01T08:45:00Z',
        nowMs,
        staleThresholdMs: 20_000,
      })
    ).toBe(false)
  })

  it('hides prawnLabel, peelerName, and photos on all pre-unmask beats, masks label mentions in judge/Robo-Prawn comments, and reveals bestPhoto on unmask while omitting prawn videos (Issue #67)', () => {
    // 1. Direct maskPrawnLabelsInComment unit cases
    const labels = ['A', 'B', 'C', 'D']
    expect(
      maskPrawnLabelsInComment(
        'Prawn C had a great peel, and prawn c was super clean!',
        labels
      )
    ).toBe('this prawn had a great peel, and this prawn was super clean!')
    expect(
      maskPrawnLabelsInComment(
        "C's tail was mangled, whereas A's head was intact.",
        labels
      )
    ).toBe(
      "this prawn's tail was mangled, whereas this prawn's head was intact."
    )
    expect(
      maskPrawnLabelsInComment(
        'A work of art! Looks like it lost a fight with a lawnmower, unlike C.',
        labels
      )
    ).toBe(
      'A work of art! Looks like it lost a fight with a lawnmower, unlike this prawn.'
    )

    // 2. Plan construction with mixed video + photo media and label-spoiling comments
    const prawnsWithVideoAndPhotos = fivePrawns.map((p) =>
      p.id === 'p4'
        ? {
            ...p,
            media: [
              {
                id: 'v-p4',
                storage_path: 'c1/p4/spin.mp4',
                kind: 'video' as const,
                mime_type: 'video/mp4',
                caption: '360 spin',
                sort_order: 0,
                signed_url: 'https://example.com/p4-spin.mp4',
              },
              {
                id: 'img-p4-best',
                storage_path: 'c1/p4/photo1.jpg',
                kind: 'photo' as const,
                mime_type: 'image/jpeg',
                caption: 'Plate shot',
                sort_order: 1,
                signed_url: 'https://example.com/p4-photo1.jpg',
              },
              {
                id: 'img-p4-second',
                storage_path: 'c1/p4/photo2.jpg',
                kind: 'photo' as const,
                mime_type: 'image/jpeg',
                caption: 'Side angle',
                sort_order: 2,
                signed_url: 'https://example.com/p4-photo2.jpg',
              },
            ],
          }
        : p
    )

    const results = calculateCompetitionResults({
      prawns: prawnsWithVideoAndPhotos,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: prawnsWithVideoAndPhotos,
      judges: baseJudges,
      comments: [
        {
          judge_id: 'j1',
          prawn_id: 'p4',
          comment: "Prawn D lost its tail, and D's vein is still there!",
          hidden_in_reveal: false,
        },
      ],
      activeAiVerdict: {
        id: 'ai-v1',
        model_id: 'gemini-3.8-flash',
        overall_commentary: null,
        top_pick_prawn_id: 'p1',
        comments: [
          {
            prawn_id: 'p4',
            comment: 'Beep boop, Prawn D had a rough day compared to Prawn A!',
          },
        ],
      },
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    // No 'media' beat exists anywhere in plan.flatBeats
    expect(plan.flatBeats.some((b) => b.placeBeat?.kind === ('media' as never))).toBe(
      false
    )

    const countdown = plan.segments.find((s) => s.kind === 'countdown')!
    const place4 = countdown.kind === 'countdown' ? countdown.places[0] : null!

    // Prawn videos are omitted from RevealPlaceEntry.media; bestPhoto is the first photo by sort_order
    expect(place4.media.every((m) => m.kind === 'photo')).toBe(true)
    expect(place4.bestPhoto?.id).toBe('img-p4-best')

    // Pre-unmask beats for place 4 (teaser, judgeComment, roboComment, scores) never mention "Prawn D" or "Sam"
    for (const beat of place4.beats) {
      if (beat.kind !== 'unmask') {
        expect(beat.defaultText).not.toMatch(/\bPrawn D\b/i)
        expect(beat.defaultText).not.toContain('Sam')
        expect('prawnLabel' in beat).toBe(false)
      }
      if (beat.kind === 'judgeComment') {
        expect(beat.comment).toBe(
          "this prawn lost its tail, and this prawn's vein is still there!"
        )
      }
      if (beat.kind === 'roboComment') {
        expect(beat.comment).toBe(
          'Beep boop, this prawn had a rough day compared to this prawn!'
        )
      }
      if (beat.kind === 'unmask') {
        expect(beat.prawnLabel).toBe('D')
        expect(beat.peelerName).toBe('Sam')
        expect(beat.bestPhoto?.id).toBe('img-p4-best')
        expect(beat.defaultText).toContain('Prawn D')
        expect(beat.defaultText).toContain('Sam')
      }
    }

    // Prompt for a pre-unmask beat explicitly forbids spoiling both letter and Peeler
    const scriptPrompt = buildRevealScriptPrompt({ plan })
    expect(scriptPrompt.systemInstruction).toMatch(
      /never.*spoil.*letter|do not.*mention.*letter/i
    )
  })

  it('masks every way Robo-Prawn names a Peeler by letter, but keeps past years (SPEC-v13)', () => {
    const labels = ['A', 'B', 'C']
    const mask = (text: string) => maskPrawnLabelsInComment(text, labels)
    expect(mask('Nice one, Peeler A!')).toBe("Nice one, this prawn's peeler!")
    expect(mask('The Prawn A peeler was drunk.')).toBe("this prawn's peeler was drunk.")
    expect(mask("Prawn C's peeler used a spoon.")).toBe("this prawn's peeler used a spoon.")
    expect(mask('Prawns A and B are worse than A.')).toBe(
      'this prawn and this prawn are worse than this prawn.'
    )
    expect(mask('Prawns A, B & C beat the prawns A or B.')).toBe(
      'this prawn, this prawn & this prawn beat this prawn or this prawn.'
    )
    for (const plainEnglish of [
      'These prawns a week old would look better.',
      'They treated their prawns a bit rough.',
      'Prawns a, frankly, dog would refuse.',
    ]) {
      expect(mask(plainEnglish)).toBe(plainEnglish)
    }
    expect(mask('I gave the peeler a chance. A shocker, like 2020-C.')).toBe(
      'I gave the peeler a chance. A shocker, like 2020-C.'
    )
    expect(mask('A glossy C-curl. C is the best, and Prawn C has a neat C-shape.')).toBe(
      'A glossy C-curl. this prawn is the best, and this prawn has a neat C-shape.'
    )
    expect(
      maskPrawnLabelsInComment("Prawn C wins, C's tail rules", labels, { replacement: 'one prawn' })
    ).toBe("one prawn wins, one prawn's tail rules")
  })

  it('reads a small "a" as English when Robo-Prawn wrote it, but not when a Judge did', () => {
    const labels = ['A', 'B', 'I']
    const maskAi = (text: string) =>
      maskPrawnLabelsInComment(text, labels, { replacement: 'one prawn', aiWritten: true })
    for (const plainEnglish of [
      'Sue gave each prawn a 9, the soft sod.',
      'Not one prawn a chef would serve.',
      'Who gave that prawn a haircut?',
      'It is the only prawn i would eat.',
      'Get that prawn a peeler with thumbs.',
    ]) {
      expect(maskAi(plainEnglish)).toBe(plainEnglish)
    }
    expect(maskAi("Prawn A won. The Prawn A peeler cried, and prawn b's tail fell off.")).toBe(
      "one prawn won. one prawn's peeler cried, and one prawn's tail fell off."
    )
    expect(maskPrawnLabelsInComment('prawn a was robbed', labels)).toBe('this prawn was robbed')
  })

  it('reads "peeler I have" as the pronoun when there is a Prawn I (SPEC-v13)', () => {
    const mask = (text: string) => maskPrawnLabelsInComment(text, ['A', 'B', 'I'])
    for (const plainEnglish of [
      'Worst peeler I have ever seen.',
      "Easily the worst peeler I've met.",
    ]) {
      expect(mask(plainEnglish)).toBe(plainEnglish)
    }
    expect(mask('Sack peeler I. Then Peeler I again, and peeler A, too.')).toBe(
      "Sack this prawn's peeler. Then this prawn's peeler again, and this prawn's peeler, too."
    )
    // A capital "A" mid-sentence is a letter, not the article.
    expect(mask('Shame on peeler A for that vein. I reckon peeler A was in a rush.')).toBe(
      "Shame on this prawn's peeler for that vein. I reckon this prawn's peeler was in a rush."
    )
  })

  describe('Adult Robo-Prawn (SPEC-v13)', () => {
    const buildPlan = (
      tone: 'family' | 'adult',
      comment = 'The Prawn D peeler is a bloody menace.'
    ) =>
      buildRevealPlan({
        competition: {
          id: 'comp-2026',
          name: 'Prawn Cup',
          year: 2026,
          welcomeBannerUrl: null,
          aiJudgeCountInResults: false,
        },
        results: calculateCompetitionResults({
          prawns: fivePrawns,
          criteria,
          judges: baseJudges,
          scores: baseScores,
          countedAiVerdict: null,
        }),
        prawns: fivePrawns,
        judges: baseJudges,
        comments: [],
        activeAiVerdict: {
          id: 'ai-v1',
          model_id: 'gemini-test',
          overall_commentary: 'Bloody hell, Prawn D was a crime scene.',
          top_pick_prawn_id: 'p1',
          tone,
          comments: [{ prawn_id: 'p4', comment }],
        },
        pastWins,
        referencePrawns: [],
        referenceBucketPublicUrlBase: '',
      })
    const spoken = `Judge Robo-Prawn chimes in: "this prawn's peeler is a bloody menace."`

    it('speaks a short comment word for word and keeps it out of the PG script writer prompt', () => {
      const plan = buildPlan('adult')
      const [[roboKey, text], ...others] = [...getVerbatimRevealLines(plan)]
      expect(others).toEqual([])
      expect(text).toBe(spoken)

      const prompt = buildRevealScriptPrompt({ plan })
      expect(prompt.beatKeys).not.toContain(roboKey)
      expect(prompt.beatKeys).toHaveLength(plan.flatBeats.length - 1)
      expect(prompt.inputText).not.toMatch(/bloody/i)

      expect(getVerbatimRevealLines(plan, [roboKey]).get(roboKey)).toBe(spoken)
      expect(buildRevealScriptPrompt({ plan, onlyBeatKeys: [roboKey] }).beatKeys).toEqual([])
      expect(getVerbatimRevealLines(plan, ['intro']).size).toBe(0)
    })

    it('warns whenever swearing could be shown or read out', () => {
      const saved = (plan: ReturnType<typeof buildPlan>, isCurrent: boolean) =>
        plan.flatBeats.map((beat) => ({
          beat_key: beat.beatKey,
          source_fingerprint: isCurrent ? beat.sourceFingerprint : 'old',
          model_id: 'gemini-test',
        }))
      const adult = buildPlan('adult')
      const family = buildPlan('family')
      // Adult became active after a Family Reveal was made: the screen would swear.
      expect(
        mayRevealSwear({ plan: adult, activeTone: 'adult', hasAdultVerdict: true, revealLines: [] })
      ).toBe(true)
      // Back to Family, but the saved voice lines are still the old ones.
      const familyActive = { plan: family, activeTone: 'family' as const }
      expect(
        mayRevealSwear({
          ...familyActive,
          hasAdultVerdict: true,
          revealLines: saved(family, false),
        })
      ).toBe(true)
      // Regenerated since, or never Adult at all.
      expect(
        mayRevealSwear({
          ...familyActive,
          hasAdultVerdict: true,
          revealLines: saved(family, true),
        })
      ).toBe(false)
      expect(
        mayRevealSwear({
          ...familyActive,
          hasAdultVerdict: false,
          revealLines: saved(family, false),
        })
      ).toBe(false)
      // The Host kept an edited Adult line, which gives it the current fingerprint.
      expect(
        mayRevealSwear({
          ...familyActive,
          hasAdultVerdict: true,
          revealLines: saved(family, true).map((line, i) =>
            i === 1 ? { ...line, model_id: VERBATIM_LINE_MODEL_ID } : line
          ),
        })
      ).toBe(true)
    })

    const longComment =
      'Bloody hell! The Prawn D peeler left the whole vein in. I have seen tidier work from a seagull. Get out of my kitchen.'
    const longSpoken = `Judge Robo-Prawn chimes in: "Bloody hell! this prawn's peeler left the whole vein in."`

    it('asks a separate prompt to shorten only his long comments', () => {
      expect(buildAdultCondensePrompt({ plan: buildPlan('adult') })).toBeNull()
      expect(buildAdultCondensePrompt({ plan: buildPlan('family', longComment) })).toBeNull()

      const plan = buildPlan('adult', longComment)
      const [[roboKey, fallback]] = [...getVerbatimRevealLines(plan)]
      expect(fallback).toBe(longSpoken)

      const prompt = buildAdultCondensePrompt({ plan })!
      expect(prompt.beatKeys).toEqual([roboKey])
      expect(prompt.inputText).toContain('seagull')
      expect(prompt.systemInstruction).toMatch(/one sentence/i)
      expect(prompt.systemInstruction).toMatch(/swear/i)
      expect(buildAdultCondensePrompt({ plan, onlyBeatKeys: ['intro'] })).toBeNull()
      // The PG script writer still never sees him.
      expect(buildRevealScriptPrompt({ plan }).inputText).not.toContain('seagull')
    })

    it('introduces his shortened comment itself and ignores anything else in the reply', () => {
      const plan = buildPlan('adult', longComment)
      const { beatKeys } = buildAdultCondensePrompt({ plan })!
      const reply = JSON.stringify({
        lines: [
          { beat_key: beatKeys[0], text: '"A seagull peels better, you muppet. Out."' },
          { beat_key: 'intro', text: 'Not asked for.' },
        ],
      })
      expect([...parseAdultCondenseResponse({ rawJson: reply, beatKeys })]).toEqual([
        [beatKeys[0], 'Judge Robo-Prawn chimes in: "A seagull peels better, you muppet."'],
      ])
      expect(parseAdultCondenseResponse({ rawJson: 'refused', beatKeys }).size).toBe(0)
      expect(parseAdultCondenseResponse({ rawJson: '{"lines":[]}', beatKeys }).size).toBe(0)
    })

    it('still sends a Family verdict to the script writer', () => {
      const plan = buildPlan('family')
      expect(getVerbatimRevealLines(plan).size).toBe(0)
      const prompt = buildRevealScriptPrompt({ plan })
      expect(prompt.beatKeys).toHaveLength(plan.flatBeats.length)
      expect(prompt.inputText).toContain('bloody menace')
    })

    it('hides Prawn letters in the overall commentary, which shows before the countdown', () => {
      const intro = buildPlan('adult').segments.find((segment) => segment.kind === 'intro')
      expect(intro?.kind === 'intro' && intro.aiJudgeSummary?.overallCommentary).toBe(
        'Bloody hell, one prawn was a crime scene.'
      )
    })
  })

  describe("champion's song (SPEC-v16)", () => {
    const planFor = (prawns = fivePrawns) =>
      buildRevealPlan({
        competition: {
          id: 'comp-2026',
          name: 'Prawn Cup',
          year: 2026,
          welcomeBannerUrl: null,
          aiJudgeCountInResults: false,
        },
        results: calculateCompetitionResults({
          prawns,
          criteria,
          judges: baseJudges,
          scores: baseScores,
          countedAiVerdict: null,
        }),
        prawns,
        judges: baseJudges,
        comments: [],
        activeAiVerdict: null,
        pastWins,
        referencePrawns: [],
        referenceBucketPublicUrlBase: '',
      })
    const plan = planFor()
    // Prawn A wins; give it Prawn B's Peeler, as a Peeler Swap would.
    const swapped = planFor(
      fivePrawns.map((p) => {
        if (p.id === 'p1') return { ...p, peeler_id: fivePrawns[1].peeler_id, peeler_name: fivePrawns[1].peeler_name }
        if (p.id === 'p2') return { ...p, peeler_id: fivePrawns[0].peeler_id, peeler_name: fivePrawns[0].peeler_name }
        return p
      })
    )
    const fingerprint = computeChampionSongFingerprint(plan)!
    const aiSong = {
      song_status: 'ready',
      song_source: 'ai',
      song_path: 'comp-2026/song/a.mp3',
      song_lyrics: 'Words the Host wrote',
      song_fingerprint: fingerprint,
    } as const
    const upload = { ...aiSong, song_source: 'upload' } as const

    const staleness = (forPlan: typeof plan, song: Partial<RevealRecord>) => {
      const podium = forPlan.segments.find((s) => s.kind === 'podium')
      return evaluateRevealStaleness({
        plan: forPlan,
        reveal: {
          id: 'rev-1',
          competition_id: 'comp-2026',
          status: 'ready',
          plan_fingerprint: forPlan.planFingerprint,
          created_at: '',
          updated_at: '',
          ...song,
        },
        revealLines: forPlan.flatBeats.map((beat) => ({
          id: beat.beatKey,
          reveal_id: 'rev-1',
          beat_key: beat.beatKey,
          text: beat.defaultText,
          edited_by_host: false,
          source_fingerprint: beat.sourceFingerprint,
          model_id: null,
          audio_path: null,
          audio_status: 'ready' as const,
          audio_error: null,
        })),
        revealClips: selectPodiumClipPlaces(podium?.kind === 'podium' ? podium.places : []).map(
          (place) => ({
            id: `clip-${place.place}`,
            reveal_id: 'rev-1',
            place: place.place,
            prawn_id: place.prawnId,
            target_seconds: 10,
            status: 'ready' as const,
            model_id: 'gemini-test',
            gemini_interaction_id: null,
            storage_path: 'clip.mp4',
            error_message: null,
            source_fingerprint: place.clipSourceFingerprint ?? '',
          })
        ),
      })
    }

    it("writes the champion their own words, not somebody else's song", () => {
      const lyrics = buildChampionSongLyrics('Dave')
      expect(lyrics).toMatch(/\[Verse\][\s\S]*\[Chorus\]/)
      expect(lyrics).toContain('Dave, champion of the prawns')
      expect(lyrics).not.toMatch(/we are the champions|of the world/i)

      const prompt = buildChampionSongPrompt(lyrics)
      expect(prompt).toContain(`Lyrics:\n${lyrics}`)
      expect(prompt).toContain('30-second')
      expect(prompt).not.toMatch(/queen|freddie/i)
    })

    it('marks an AI song out of date when the champion changes', () => {
      expect(staleness(plan, aiSong).isOutOfDate).toBe(false)
      const report = staleness(swapped, aiSong)
      expect(report.isSongStale).toBe(true)
      expect(report.isOutOfDate).toBe(true)
      expect(report.summaryText).toContain("the Champion's Song")
    })

    it("never calls an uploaded song, or no song, out of date", () => {
      expect(staleness(swapped, upload).isOutOfDate).toBe(false)
      expect(staleness(swapped, {}).isOutOfDate).toBe(false)
      expect(staleness(swapped, { song_status: 'none', song_path: null }).isSongStale).toBe(false)
    })

    it('makes a song only when it is missing, failed or for the wrong person', () => {
      expect(needsChampionSong(null, fingerprint)).toBe(true)
      expect(needsChampionSong(aiSong, fingerprint)).toBe(false)
      expect(needsChampionSong({ ...aiSong, song_path: null }, fingerprint)).toBe(true)
      expect(needsChampionSong({ ...aiSong, song_status: 'failed' }, fingerprint)).toBe(true)
      expect(needsChampionSong(aiSong, computeChampionSongFingerprint(swapped))).toBe(true)
      expect(needsChampionSong(upload, computeChampionSongFingerprint(swapped))).toBe(false)
      expect(needsChampionSong(null, null)).toBe(false)
    })

    it('keeps edited lyrics for the same champion and never keeps a song that names the wrong one', () => {
      const run = (params: { to?: typeof plan; lyrics?: string; song?: typeof aiSong | typeof upload }) =>
        planChampionSongRun({
          plan: params.to ?? plan,
          reveal: params.song ?? aiSong,
          lyrics: params.lyrics,
        })!
      expect(run({})).toMatchObject({ lyrics: 'Words the Host wrote', dropCurrentSong: false, fingerprint })
      expect(run({ lyrics: '  New words ' }).lyrics).toBe('New words')

      const after = run({ to: swapped })
      expect(after.dropCurrentSong).toBe(true)
      expect(after.lyrics).toBe(
        buildChampionSongLyrics(swapped.segments.flatMap((s) => (s.kind === 'finale' && s.winner ? [s.winner.peelerName] : []))[0])
      )
      // An upload stays until a new song is ready.
      expect(run({ to: swapped, song: upload }).dropCurrentSong).toBe(false)
    })

    it('counts a song being made as generation in progress', () => {
      const inProgress = (song_status: 'generating' | 'ready') =>
        evaluateRevealGenerationInProgress({
          reveal: { id: 'rev-1', competition_id: 'comp-2026', status: 'ready', plan_fingerprint: '', created_at: '', updated_at: '', song_status },
          revealLines: [],
          revealClips: [],
        }).inProgress
      expect(inProgress('generating')).toBe(true)
      expect(inProgress('ready')).toBe(false)
    })

    it('accepts an MP3, M4A or WAV up to 20 MB', () => {
      expect(checkChampionSongUpload({ name: 'Anthem.MP3', size: 1000 })).toEqual({ ok: true, extension: 'mp3', contentType: 'audio/mpeg' })
      expect(checkChampionSongUpload({ name: 'a.m4a', size: 1000 }).ok).toBe(true)
      expect(checkChampionSongUpload({ name: 'a.wav', size: CHAMPION_SONG_UPLOAD_MAX_BYTES }).ok).toBe(true)
      expect(checkChampionSongUpload({ name: 'a.wav', size: CHAMPION_SONG_UPLOAD_MAX_BYTES + 1 }).ok).toBe(false)
      expect(checkChampionSongUpload({ name: 'a.mp4', size: 1000 }).ok).toBe(false)
      expect(checkChampionSongUpload({ name: 'mp3', size: 1000 }).ok).toBe(false)
      expect(checkChampionSongUpload({ name: 'a.mp3', size: 0 }).ok).toBe(false)
    })

    it("only takes an uploaded file from that Competition's song folder", () => {
      const path = generateChampionSongStoragePath({ competitionId: 'comp-1', name: 'upload-9', extension: 'mp3' })
      expect(path).toBe('comp-1/song/upload-9.mp3')
      expect(isChampionSongPath('comp-1', path)).toBe(true)
      expect(isChampionSongPath('comp-2', path)).toBe(false)
      expect(isChampionSongPath('comp-1', 'comp-1/song/../../comp-2/song/x.mp3')).toBe(false)
      expect(isChampionSongPath('comp-1', 'comp-1/song/')).toBe(false)
    })
  })

  describe('one-sentence spoken comments (SPEC-v16)', () => {
    it('keeps only the first sentence', () => {
      expect(limitToOneSentence('A tidy little number.')).toBe('A tidy little number.')
      expect(limitToOneSentence('The tail is still on there. Shame on you.')).toBe(
        'The tail is still on there.'
      )
      expect(limitToOneSentence('Scored 9.5 out of 10 for that one! Next.')).toBe(
        'Scored 9.5 out of 10 for that one!'
      )
      expect(limitToOneSentence('  no full stop\n  at all ')).toBe('no full stop at all')
      expect(limitToOneSentence('   ')).toBe('')
      // The words that introduce a comment don't count towards its length.
      expect(limitToOneSentence('Dave says: "Bloody hell! What a mangled prawn that is."')).toBe(
        'Dave says: "Bloody hell! What a mangled prawn that is."'
      )
      expect(limitToOneSentence('Robo says "Poor prawn. It never had a chance."')).toBe(
        'Robo says "Poor prawn. It never had a chance."'
      )
      // Nor does a pause.
      expect(limitToOneSentence('Looked promising at first... then I saw the vein. Sad.')).toBe(
        'Looked promising at first... then I saw the vein.'
      )
      // A title's full stop doesn't end the sentence.
      expect(limitToOneSentence('Poor old Mr. Prawn never stood a chance. Sad.')).toBe(
        'Poor old Mr. Prawn never stood a chance.'
      )
      expect(limitToOneSentence('Looks like Mrs. Jones ran over it.')).toBe(
        'Looks like Mrs. Jones ran over it.'
      )
      expect(limitToOneSentence('Very tidy effort. A little vein left behind.')).toBe(
        'Very tidy effort.'
      )
      expect(limitToOneSentence('lovely peel on that one there. head is a shambles.')).toBe(
        'lovely peel on that one there.'
      )
      expect(limitToOneSentence('A shambles of a peel, e.g. the whole vein.')).toBe(
        'A shambles of a peel, e.g. the whole vein.'
      )
    })

    it('keeps a very short opener with the sentence after it', () => {
      expect(limitToOneSentence('Bloody hell! That prawn is a mess. Truly.')).toBe(
        'Bloody hell! That prawn is a mess.'
      )
    })

    it('closes a quote that the cut left open', () => {
      expect(limitToOneSentence('He called it "a masterpiece of peeling. I disagree."')).toBe(
        'He called it "a masterpiece of peeling."'
      )
      expect(limitToOneSentence('She said “what a lovely little prawn. Truly.”')).toBe(
        'She said “what a lovely little prawn.”'
      )
    })

    const longText = 'The head came off very cleanly. The vein did not. Try again next year.'
    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: 'Prawn Cup',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results: calculateCompetitionResults({
        prawns: fivePrawns,
        criteria,
        judges: baseJudges,
        scores: baseScores,
        countedAiVerdict: null,
      }),
      prawns: fivePrawns,
      judges: baseJudges,
      comments: [{ judge_id: 'j1', prawn_id: 'p4', comment: longText }],
      activeAiVerdict: {
        id: 'ai-v1',
        model_id: 'gemini-test',
        overall_commentary: 'Fine.',
        top_pick_prawn_id: 'p1',
        tone: 'family',
        comments: [{ prawn_id: 'p4', comment: longText }],
      },
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })
    const comments = plan.flatBeats.filter(
      (b) => b.placeBeat?.kind === 'judgeComment' || b.placeBeat?.kind === 'roboComment'
    )

    it('reads out one sentence while the full comment stays for the screen', () => {
      expect(comments.map((b) => b.defaultText)).toEqual([
        'Aunty Sue says: "The head came off very cleanly."',
        'Judge Robo-Prawn chimes in: "The head came off very cleanly."',
      ])
      expect(
        comments[0].placeBeat?.kind === 'judgeComment' && comments[0].placeBeat.comment
      ).toBe(longText)
    })

    it('cuts a comment line the script writer let run on, and no other line', () => {
      const ramble = 'Aunty Sue liked the head. She did not like the vein.'
      const keys = [comments[0].beatKey, comments[1].beatKey, 'intro']
      const parsed = parseRevealScriptResponse({
        rawJson: JSON.stringify({ lines: keys.map((beat_key) => ({ beat_key, text: ramble })) }),
        plan,
        requestedBeatKeys: keys,
      })
      expect(parsed.ok && keys.map((key) => parsed.linesByBeatKey.get(key))).toEqual([
        'Aunty Sue liked the head.',
        'Aunty Sue liked the head.',
        ramble,
      ])
    })

    it('tells the script writer to use one sentence for comment beats', () => {
      expect(buildRevealScriptPrompt({ plan }).systemInstruction).toMatch(
        /"judgeComment" and "roboComment" beat is exactly one sentence/
      )
    })
  })

  it('condenses each podium reveal into a single unmask beat and sequences video clip playback before announcer audio and name card overlay (Issue #68)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    // 1. No 'nameCard' beat exists anywhere in plan.flatBeats
    expect(
      plan.flatBeats.some((b) => b.placeBeat?.kind === ('nameCard' as never))
    ).toBe(false)

    const podium = plan.segments.find((s) => s.kind === 'podium')!
    expect(podium.kind).toBe('podium')
    if (podium.kind === 'podium') {
      for (const place of podium.places) {
        const unmaskAt = place.place === 1 ? 0 : place.beats.length - 1
        expect(place.beats[unmaskAt]?.kind).toBe('unmask')
        expect(place.beats.filter((b) => b.kind === 'unmask')).toHaveLength(1)
      }
    }

    // 2. When a podium clip is ready and has a signed URL, resolvePodiumUnmaskPlaybackMode returns 'video_then_overlay' (deferring announcer audio until video ends)
    expect(
      resolvePodiumUnmaskPlaybackMode({
        isPodium: true,
        clipStatus: 'ready',
        clipSignedUrl: 'https://example.com/clip-1.mp4',
      })
    ).toEqual({
      mode: 'video_then_overlay',
      deferAnnouncerAudioUntilVideoEnded: true,
      showNameCardImmediately: false,
    })

    // 3. When a podium clip is missing, generating, or failed, or on a non-podium place, it falls back to 'immediate_card' (playing announcer audio on arrival)
    expect(
      resolvePodiumUnmaskPlaybackMode({
        isPodium: true,
        clipStatus: 'failed',
        clipSignedUrl: null,
      })
    ).toEqual({
      mode: 'immediate_card',
      deferAnnouncerAudioUntilVideoEnded: false,
      showNameCardImmediately: true,
    })

    expect(
      resolvePodiumUnmaskPlaybackMode({
        isPodium: false,
        clipStatus: 'ready',
        clipSignedUrl: 'https://example.com/clip.mp4',
      })
    ).toEqual({
      mode: 'immediate_card',
      deferAnnouncerAudioUntilVideoEnded: false,
      showNameCardImmediately: true,
    })
  })

  it('builds Peeler Portrait & Cartoon Portrait storage paths and Nano Banana cartoon generation prompts (Issue #69)', () => {
    expect(
      generatePeelerPortraitStoragePath({
        peelerId: 'peeler-123',
        mimeType: 'image/png',
      })
    ).toBe('peeler-123/portrait.png')

    expect(
      generatePeelerPortraitStoragePath({
        peelerId: 'peeler-123',
        mimeType: 'image/jpeg',
      })
    ).toBe('peeler-123/portrait.jpg')

    expect(
      generatePeelerCartoonStoragePath({
        peelerId: 'peeler-123',
      })
    ).toBe('peeler-123/cartoon.png')

    const req = buildPeelerCartoonPortraitPrompt({
      peelerName: 'Dave',
    })
    expect(req.model).toBe('gemini-nano-banana-3')
    expect(req.aspectRatio).toBe('1:1')
    expect(req.prompt).toMatch(/cartoon/i)
    expect(req.prompt).toMatch(/family-friendly|stylized/i)
  })

  it('includes Peeler Cartoon Portraits only on unmask/finale, leaves fingerprints unchanged, and describes the cartoon as the second reference image in Podium Clip prompts when present (Issue #70)', () => {
    expect(
      generateRevealCartoonSnapshotPath({
        competitionId: 'comp-2026',
        peelerId: 'peeler-1',
      })
    ).toBe('comp-2026/cartoons/peeler-1.png')

    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const planWithoutCartoons = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const planWithCartoons = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns.map((p) =>
        p.peeler_id === 'pe1'
          ? {
              ...p,
              peeler_cartoon_url: 'https://example.com/cartoon-peeler-1.png',
              peeler_cartoon_path: 'comp-2026/cartoons/pe1.png',
            }
          : p
      ),
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    // 1. Fingerprints must be completely unchanged by Portrait / Cartoon Portrait changes
    expect(planWithCartoons.planFingerprint).toBe(
      planWithoutCartoons.planFingerprint
    )
    expect(
      planWithCartoons.flatBeats.map((b) => b.sourceFingerprint)
    ).toEqual(planWithoutCartoons.flatBeats.map((b) => b.sourceFingerprint))

    const podiumWith = planWithCartoons.segments.find(
      (s) => s.kind === 'podium'
    )!
    const podiumWithout = planWithoutCartoons.segments.find(
      (s) => s.kind === 'podium'
    )!
    expect(podiumWith.kind).toBe('podium')
    expect(podiumWithout.kind).toBe('podium')
    if (podiumWith.kind === 'podium' && podiumWithout.kind === 'podium') {
      expect(podiumWith.places.map((p) => p.clipSourceFingerprint)).toEqual(
        podiumWithout.places.map((p) => p.clipSourceFingerprint)
      )

      const firstPlaceWith = podiumWith.places.find((p) => p.place === 1)!
      const firstPlaceWithout = podiumWithout.places.find((p) => p.place === 1)!

      expect(firstPlaceWith.peelerCartoonUrl).toBe(
        'https://example.com/cartoon-peeler-1.png'
      )
      expect(firstPlaceWith.peelerCartoonStoragePath).toBe(
        'comp-2026/cartoons/pe1.png'
      )
      expect(firstPlaceWithout.peelerCartoonUrl).toBeNull()

      // 2. Pre-unmask beats never carry peelerCartoonUrl; unmask beat carries it
      for (const beat of firstPlaceWith.beats) {
        if (beat.kind === 'unmask') {
          expect(beat.peelerCartoonUrl).toBe(
            'https://example.com/cartoon-peeler-1.png'
          )
        } else {
          expect('peelerCartoonUrl' in beat).toBe(false)
        }
      }

      // 3. Podium Clip prompts: unchanged when absent, names the cartoon as the second reference image when present
      const promptsWithout = buildPodiumClipPrompts(firstPlaceWithout, 2026)
      const promptsWith = buildPodiumClipPrompts(firstPlaceWith, 2026)

      expect(promptsWithout.turns[0].prompt).toContain('shown in the reference image')
      expect(promptsWithout.turns[0].prompt).not.toContain('second reference image')
      expect(promptsWithout.turns[0].prompt).toContain(
        'Do not show any human faces or people; the prawn is the sole hero character.'
      )

      expect(promptsWith.turns[0].prompt).toContain('first reference image')
      expect(promptsWith.turns[0].prompt).toContain('second reference image')
      expect(promptsWith.turns[0].prompt).toMatch(
        /no real people.*only show the cartoon character and the prawn/i
      )
      // Omni 1.2 deprecates control tags: prompts must never carry them
      expect(promptsWith.turns[0].prompt).not.toMatch(/<IMAGE_REF_\d>/)
      expect(promptsWithout.turns[0].prompt).not.toMatch(/<IMAGE_REF_\d>/)

      // Missing prawn photo: the cartoon is the only attached image
      const promptCartoonOnly = buildPodiumClipPrompts(firstPlaceWith, 2026, {
        hasCartoonPortrait: true,
        hasPrawnPhoto: false,
      }).turns[0].prompt
      expect(promptCartoonOnly).toContain('shown in the reference image')
      expect(promptCartoonOnly).not.toContain('first reference image')
    }

    const finaleWith = planWithCartoons.segments.find(
      (s) => s.kind === 'finale'
    )!
    if (finaleWith.kind === 'finale') {
      expect(finaleWith.winner?.peelerCartoonUrl).toBe(
        'https://example.com/cartoon-peeler-1.png'
      )
    }
  })

  it('builds Google Weather lookup URLs, Location Briefing prompt, and includes Location Nickname + Briefing in the Reveal Script prompt without ever exposing the street address or changing fingerprints (Issue #72)', () => {
    // 1. Weather lookup URLs & summary
    expect(
      buildGoogleWeatherLookupUrls({
        apiKey: 'test-maps-key',
        lat: -33.8688,
        lng: 151.2093,
      })
    ).toEqual({
      currentConditionsUrl:
        'https://weather.googleapis.com/v1/currentConditions:lookup?key=test-maps-key&location.latitude=-33.8688&location.longitude=151.2093',
      hourlyHistoryUrl:
        'https://weather.googleapis.com/v1/history/hours:lookup?key=test-maps-key&location.latitude=-33.8688&location.longitude=151.2093&hours=24',
    })

    const weatherSummary = formatGoogleWeatherSummary({
      currentRaw: {
        weatherCondition: { description: { text: 'Sunny' } },
        temperature: { degrees: 28.4, unit: 'CELSIUS' },
        relativeHumidity: 62,
        wind: { speed: { value: 18, unit: 'KILOMETERS_PER_HOUR' } },
      },
      historyRaw: {
        historyHours: [
          {
            temperature: { degrees: 21.0 },
            weatherCondition: { description: { text: 'Clear' } },
          },
          {
            temperature: { degrees: 29.5 },
            weatherCondition: { description: { text: 'Partly cloudy' } },
          },
        ],
      },
    })
    expect(weatherSummary).toContain('Sunny')
    expect(weatherSummary).toContain('28.4')
    expect(weatherSummary).toContain('21')
    expect(weatherSummary).toContain('29.5')

    // 2. Location Briefing prompt uses only nickname + lat/lng + weatherSummary, NEVER the street address
    const briefingPrompt = buildLocationBriefingPrompt({
      competitionDisplayName:
        '2026 Bares Family Prawn Peeling Competition',
      year: 2026,
      locationNickname: "Nan's backyard",
      lat: -33.8688,
      lng: 151.2093,
      weatherSummary,
    })
    expect(briefingPrompt.prompt).toContain("Nan's backyard")
    expect(briefingPrompt.prompt).toContain('-33.8688')
    expect(briefingPrompt.prompt).toContain('151.2093')
    expect(briefingPrompt.prompt).toContain('Sunny')
    expect(briefingPrompt.prompt).not.toContain('42 Wallaby Way')
    expect(briefingPrompt.systemInstruction).toMatch(/nickname/i)
    expect(briefingPrompt.systemInstruction).toMatch(
      /never.*street address|never.*formatted address/i
    )

    // 3. Script prompt includes Location nickname and Briefing, never the formatted address, and plan fingerprints stay unchanged
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const plan = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const scriptWithoutLocation = buildRevealScriptPrompt({ plan })
    expect(scriptWithoutLocation.inputText).not.toContain('LOCATION')

    const scriptWithLocation = buildRevealScriptPrompt({
      plan,
      locationNickname: "Nan's backyard",
      locationBriefing:
        "A scorching 29°C summer afternoon at Nan's backyard with a coastal sea breeze.",
    })
    expect(scriptWithLocation.inputText).toContain("Nan's backyard")
    expect(scriptWithLocation.inputText).toContain(
      "A scorching 29°C summer afternoon at Nan's backyard with a coastal sea breeze."
    )
    expect(scriptWithLocation.inputText).not.toContain('42 Wallaby Way')
    // Persona and system instruction remain intact
    expect(scriptWithLocation.systemInstruction).toContain(
      'PG family-roast Announcer'
    )
  })

  it('builds Opening Clip prompts (with competition name, Location nickname, and Cartoon Portrait line-up up to N=4) and attaches the Opening Clip to Intro only when ready (Issue #73)', () => {
    expect(OPENING_CLIP_MAX_CARTOON_REFS).toBe(4)

    expect(
      generateRevealOpeningClipStoragePath({
        competitionId: 'comp-2026',
        sourceFingerprint: 'abc123def456',
      })
    ).toBe('comp-2026/clips/opening-abc123def456.mp4')

    // 1. Opening Clip prompt with Location nickname + 3 Cartoon Portraits (<= N=4) describes the 3 reference images and never the street address
    const withThreeCartoons = buildOpeningClipPrompts({
      competitionDisplayName:
        '2026 Bares Family Prawn Peeling Competition',
      year: 2026,
      locationNickname: "Nan's backyard",
      locationBriefing: "Sunny 28°C afternoon at Nan's backyard.",
      cartoonCount: 3,
    })
    expect(withThreeCartoons.place).toBe(0)
    expect(withThreeCartoons.targetSeconds).toBe(10)
    expect(withThreeCartoons.aspectRatio).toBe('16:9')
    expect(withThreeCartoons.resolution).toBe('720p')
    expect(withThreeCartoons.turns).toHaveLength(1)
    expect(withThreeCartoons.turns[0].prompt).toContain(
      '2026 Bares Family Prawn Peeling Competition'
    )
    expect(withThreeCartoons.turns[0].prompt).toContain("Nan's backyard")
    expect(withThreeCartoons.turns[0].prompt).not.toContain('42 Wallaby Way')
    expect(withThreeCartoons.turns[0].prompt).toContain(
      '3 stylized cartoon Peelers, one for each of the 3 reference images'
    )
    expect(withThreeCartoons.turns[0].prompt).not.toMatch(/<IMAGE_REF_\d>/)
    expect(withThreeCartoons.turns[0].prompt).toMatch(/no spoken dialogue/i)
    expect(withThreeCartoons.turns[0].prompt).toMatch(
      /no hint of placings|equal footing/i
    )

    // 2. Above N=4 (e.g. 5 cartoons), the Peeler line-up is left out completely
    const withFiveCartoons = buildOpeningClipPrompts({
      competitionDisplayName:
        '2026 Bares Family Prawn Peeling Competition',
      year: 2026,
      locationNickname: "Nan's backyard",
      cartoonCount: 5,
    })
    expect(withFiveCartoons.turns).toHaveLength(1)
    expect(withFiveCartoons.turns[0].prompt).not.toContain('reference image')
    expect(withFiveCartoons.turns[0].prompt).toContain("Nan's backyard")

    // 3. Plan builder: intro carries openingClipUrl ONLY when the opening clip is 'ready' with a signed_url, and leaves fingerprints unchanged
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const planGenerating = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
        locationNickname: "Nan's backyard",
        openingClipStatus: 'generating',
        openingClipUrl: 'https://example.com/opening.mp4',
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const introGenerating = planGenerating.segments.find(
      (s) => s.kind === 'intro'
    )!
    expect(introGenerating.kind).toBe('intro')
    if (introGenerating.kind === 'intro') {
      expect(introGenerating.openingClipUrl).toBeNull()
      expect(introGenerating.locationNickname).toBe("Nan's backyard")
    }

    const planReady = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
        locationNickname: "Nan's backyard",
        openingClipStatus: 'ready',
        openingClipUrl: 'https://example.com/opening.mp4',
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
    })

    const introReady = planReady.segments.find((s) => s.kind === 'intro')!
    expect(introReady.kind).toBe('intro')
    if (introReady.kind === 'intro') {
      expect(introReady.openingClipUrl).toBe('https://example.com/opening.mp4')
    }

    // Fingerprints are completely unchanged by Opening Clip or Location Nickname
    expect(planReady.planFingerprint).toBe(planGenerating.planFingerprint)
    expect(planReady.flatBeats.map((b) => b.sourceFingerprint)).toEqual(
      planGenerating.flatBeats.map((b) => b.sourceFingerprint)
    )
  })

  it('includes a Moments of the Day segment right after Intro when Moments exist, enforces the Moment spoiler rule in the script prompt, and never flags the Reveal out of date when Moments change (Issue #75)', () => {
    const results = calculateCompetitionResults({
      prawns: fivePrawns,
      criteria,
      judges: baseJudges,
      scores: baseScores,
      countedAiVerdict: null,
    })

    const planNoMoments = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
      moments: [],
    })

    expect(planNoMoments.segments.map((s) => s.kind)).toEqual([
      'intro',
      'hallOfFame',
      'hallOfShame',
      'countdown',
      'podium',
      'finale',
    ])

    const sampleMoments = [
      {
        id: 'mom-1',
        sortOrder: 0,
        text: 'Uncle Bob wore a full inflatable prawn suit during morning presents.',
        mediaPath: 'comp-2026/moments/mom-1/photo.jpg',
        mediaKind: 'photo' as const,
        mimeType: 'image/jpeg',
        signedUrl: 'https://example.com/mom-1.jpg',
      },
      {
        id: 'mom-2',
        sortOrder: 1,
        text: null,
        mediaPath: 'comp-2026/moments/mom-2/clip.mp4',
        mediaKind: 'video' as const,
        mimeType: 'video/mp4',
        signedUrl: 'https://example.com/mom-2.mp4',
      },
    ]

    const planWithMoments = buildRevealPlan({
      competition: {
        id: 'comp-2026',
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
        welcomeBannerUrl: null,
        aiJudgeCountInResults: false,
      },
      results,
      prawns: fivePrawns,
      judges: baseJudges,
      comments: baseComments,
      activeAiVerdict: null,
      pastWins,
      referencePrawns: [],
      referenceBucketPublicUrlBase: '',
      moments: sampleMoments,
    })

    // 1. Moments segment appears right after Intro and before Hall of Fame
    expect(planWithMoments.segments.map((s) => s.kind)).toEqual([
      'intro',
      'moments',
      'hallOfFame',
      'hallOfShame',
      'countdown',
      'podium',
      'finale',
    ])

    // 2. Flat beats include moment-mom-1 and moment-mom-2 right after intro
    expect(planWithMoments.flatBeats[0].beatKey).toBe('intro')
    expect(planWithMoments.flatBeats[1].beatKey).toBe('moment-mom-1')
    expect(planWithMoments.flatBeats[1].segmentKind).toBe('moments')
    expect(planWithMoments.flatBeats[1].momentEntry?.text).toContain(
      'Uncle Bob wore a full inflatable prawn suit'
    )
    expect(planWithMoments.flatBeats[1].momentEntry?.signedUrl).toBe(
      'https://example.com/mom-1.jpg'
    )
    expect(planWithMoments.flatBeats[2].beatKey).toBe('moment-mom-2')
    expect(planWithMoments.flatBeats[2].momentEntry?.mediaKind).toBe('video')
    expect(planWithMoments.flatBeats[3].beatKey).toBe('hallOfFame')

    // 3. Script prompt includes Moments of the Day section and strict spoiler rule
    const prompt = buildRevealScriptPrompt({ plan: planWithMoments })
    expect(prompt.beatKeys).toContain('moment-mom-1')
    expect(prompt.beatKeys).toContain('moment-mom-2')
    expect(prompt.inputText).toContain('=== MOMENTS OF THE DAY ===')
    expect(prompt.inputText).toContain(
      'Uncle Bob wore a full inflatable prawn suit'
    )
    expect(prompt.systemInstruction).toMatch(
      /never tie or link a Moment to a specific prawn.*before that prawn's "unmask" beat/i
    )

    // 4. Adding, editing, reordering, or deleting Moments NEVER changes planFingerprint or flags evaluateRevealStaleness as out of date
    expect(planWithMoments.planFingerprint).toBe(planNoMoments.planFingerprint)

    const storedLinesFromNoMoments: RevealLineRecord[] =
      planNoMoments.flatBeats.map((b, i) => ({
        id: `line-${i}`,
        reveal_id: 'rev-1',
        beat_key: b.beatKey,
        text: b.defaultText,
        edited_by_host: false,
        source_fingerprint: b.sourceFingerprint,
        model_id: 'gemini-3.8-flash',
        audio_path: `${b.beatKey}.wav`,
        audio_status: 'ready',
        audio_error: null,
      }))

    const podiumSeg = planNoMoments.segments.find((s) => s.kind === 'podium')!
    const storedClips: RevealClipRecord[] =
      podiumSeg.kind === 'podium'
        ? podiumSeg.places.map((p) => ({
            id: `clip-${p.place}`,
            reveal_id: 'rev-1',
            place: p.place,
            prawn_id: p.prawnId,
            target_seconds: p.targetClipSeconds ?? 10,
            status: 'ready',
            model_id: 'gemini-omni-1.2-flash',
            gemini_interaction_id: `int-${p.place}`,
            storage_path: `place-${p.place}.mp4`,
            error_message: null,
            source_fingerprint: p.clipSourceFingerprint ?? '',
          }))
        : []

    const stalenessAfterAddingMoments = evaluateRevealStaleness({
      plan: planWithMoments,
      reveal: {
        id: 'rev-1',
        competition_id: 'comp-2026',
        status: 'ready',
        plan_fingerprint: planNoMoments.planFingerprint,
        created_at: '',
        updated_at: '',
      },
      revealLines: storedLinesFromNoMoments,
      revealClips: storedClips,
      hasUnsettledSharedPlace: false,
    })

    expect(stalenessAfterAddingMoments.isOutOfDate).toBe(false)
    expect(stalenessAfterAddingMoments.planFingerprintChanged).toBe(false)
    expect(stalenessAfterAddingMoments.staleBeatKeys).toEqual([])
  })
})

describe('Reveal clip liveness heartbeat (audit: refresh storm)', () => {
  it('keeps the stuck threshold well above the heartbeat interval so healthy clips are never resumed', () => {
    expect(REVEAL_CLIP_STUCK_THRESHOLD_MS).toBeGreaterThanOrEqual(
      REVEAL_CLIP_HEARTBEAT_INTERVAL_MS * 2
    )
    const nowMs = Date.parse('2026-11-01T08:50:00Z')
    // Last heartbeat 29s ago: healthy.
    expect(
      isRevealClipStuckGenerating({
        status: 'generating',
        updatedAt: new Date(nowMs - 29_000).toISOString(),
        nowMs,
      })
    ).toBe(false)
    // No write for longer than the threshold: stuck.
    expect(
      isRevealClipStuckGenerating({
        status: 'generating',
        updatedAt: new Date(nowMs - REVEAL_CLIP_STUCK_THRESHOLD_MS).toISOString(),
        nowMs,
      })
    ).toBe(true)
  })

  it('treats an updated_at-only realtime change as a heartbeat but any progress change as real', () => {
    const base = {
      id: 'c1',
      status: 'generating',
      completed_turns: 0,
      last_completed_interaction_id: null,
      gemini_interaction_id: 'int-1',
      storage_path: null,
      error_message: null,
      attempt_count: 1,
      source_fingerprint: 'fp',
      target_seconds: 10,
      updated_at: '2026-11-01T08:50:00Z',
    }
    expect(
      isRevealClipHeartbeatOnlyChange(base, {
        ...base,
        updated_at: '2026-11-01T08:50:30Z',
      })
    ).toBe(true)
    expect(
      isRevealClipHeartbeatOnlyChange(base, { ...base, status: 'ready' })
    ).toBe(false)
    expect(
      isRevealClipHeartbeatOnlyChange(base, { ...base, completed_turns: 1 })
    ).toBe(false)
    expect(
      isRevealClipHeartbeatOnlyChange(base, { ...base, storage_path: 'a/b.mp4' })
    ).toBe(false)
    expect(isRevealClipHeartbeatOnlyChange(undefined, base)).toBe(false)
  })
})

describe('selectClipPlacesToRegenerate (audit: full regenerate re-bills unchanged video)', () => {
  const existing = [
    { place: 0, status: 'ready', storage_path: 'c/open.mp4', source_fingerprint: 'fp-open' },
    { place: 1, status: 'ready', storage_path: 'c/p1.mp4', source_fingerprint: 'fp-1' },
    { place: 2, status: 'ready', storage_path: 'c/p2.mp4', source_fingerprint: 'old-fp-2' },
    { place: 3, status: 'failed', storage_path: null, source_fingerprint: 'fp-3' },
    { place: 4, status: 'ready', storage_path: 'c/p4.mp4', source_fingerprint: 'fp-4' },
  ]
  const desired = [
    { place: 0, sourceFingerprint: 'fp-open' },
    { place: 1, sourceFingerprint: 'fp-1' },
    { place: 2, sourceFingerprint: 'fp-2' },
    { place: 3, sourceFingerprint: 'fp-3' },
  ]

  it('keeps only ready clips whose fingerprint still matches; redoes changed, failed and missing ones', () => {
    const res = selectClipPlacesToRegenerate({ existingClips: existing, desiredClips: desired })
    expect(res.keepPlaces).toEqual([0, 1])
    expect(res.regeneratePlaces).toEqual([2, 3])
    expect(res.dropPlaces).toEqual([4])
  })

  it('regenerates a clip that has no stored video even if status says ready', () => {
    const res = selectClipPlacesToRegenerate({
      existingClips: [{ place: 1, status: 'ready', storage_path: null, source_fingerprint: 'fp-1' }],
      desiredClips: [{ place: 1, sourceFingerprint: 'fp-1' }],
    })
    expect(res.regeneratePlaces).toEqual([1])
  })

  it('regenerates everything when forced and when there are no existing clips', () => {
    expect(
      selectClipPlacesToRegenerate({ existingClips: existing, desiredClips: desired, force: true })
        .regeneratePlaces
    ).toEqual([0, 1, 2, 3])
    expect(
      selectClipPlacesToRegenerate({ existingClips: [], desiredClips: desired }).regeneratePlaces
    ).toEqual([0, 1, 2, 3])
  })
})

describe('computeLocationBriefingFingerprint (audit: skip unchanged Location Briefing)', () => {
  const base = {
    competitionDisplayName: 'Prawn Peeling 2026',
    year: 2026,
    nickname: 'The Shed',
    lat: -33.8688,
    lng: 151.2093,
  }

  it('is stable for identical inputs and ignores whitespace and sub-metre coordinate noise', () => {
    const fp = computeLocationBriefingFingerprint(base)
    expect(computeLocationBriefingFingerprint({ ...base })).toBe(fp)
    expect(computeLocationBriefingFingerprint({ ...base, nickname: '  The Shed  ' })).toBe(fp)
    expect(computeLocationBriefingFingerprint({ ...base, lat: -33.868800001 })).toBe(fp)
  })

  it('changes when the nickname, coordinates, year or name change', () => {
    const fp = computeLocationBriefingFingerprint(base)
    expect(computeLocationBriefingFingerprint({ ...base, nickname: 'The Deck' })).not.toBe(fp)
    expect(computeLocationBriefingFingerprint({ ...base, lat: -33.9 })).not.toBe(fp)
    expect(computeLocationBriefingFingerprint({ ...base, lng: 151.3 })).not.toBe(fp)
    expect(computeLocationBriefingFingerprint({ ...base, year: 2027 })).not.toBe(fp)
    expect(
      computeLocationBriefingFingerprint({ ...base, competitionDisplayName: 'Prawn Peeling 2027' })
    ).not.toBe(fp)
  })

  it('treats a missing nickname and missing coordinates consistently', () => {
    const a = computeLocationBriefingFingerprint({ ...base, nickname: null, lat: null, lng: null })
    const b = computeLocationBriefingFingerprint({ ...base, nickname: '', lat: undefined, lng: undefined })
    expect(a).toBe(b)
  })
})

describe('resolveCompetitionLiveSubscriptionPolicy per Host tab (audit #103)', () => {
  const base = { reveal: null, revealLines: [], revealClips: [] }
  const judging = (tab: 'setup' | 'judges' | 'results' | 'reveal' | 'settings') =>
    resolveCompetitionLiveSubscriptionPolicy({ stage: 'judging', ...base, tab })

  it('does not refresh Setup, Reveal or Settings on a Scorecard event', () => {
    for (const tab of ['setup', 'reveal', 'settings'] as const) {
      const tables = judging(tab).tables
      expect(tables).not.toContain('scores')
      expect(tables).not.toContain('prawn_comments')
      expect(tables).toContain('competitions')
    }
  })

  it('Judges follows Scorecards; Results follows everything that changes the ranking', () => {
    expect(judging('judges').tables).toEqual(['competitions', 'prawns', 'judges', 'scores'])
    const results = judging('results').tables
    for (const t of ['scores', 'prawn_comments', 'ai_verdicts', 'ai_verdict_scores', 'ai_verdict_comments'] as const) {
      expect(results).toContain(t)
    }
  })

  it('only the Judges and Results tabs keep the Judging polling fallback', () => {
    expect(judging('judges').enablePollingFallback).toBe(true)
    expect(judging('results').enablePollingFallback).toBe(true)
    expect(judging('setup').enablePollingFallback).toBe(false)
    expect(judging('settings').enablePollingFallback).toBe(false)
  })

  it('Reveal progress tables are only watched on the Reveal tab', () => {
    const generating = {
      reveal: {
        id: 'rev-1',
        competition_id: 'c',
        status: 'generating',
        plan_fingerprint: 'fp',
        created_at: '',
        updated_at: '',
      },
      revealLines: [],
      revealClips: [],
    } as const
    const onReveal = resolveCompetitionLiveSubscriptionPolicy({
      stage: 'closed',
      ...generating,
      revealLines: [],
      revealClips: [],
      tab: 'reveal',
    })
    expect(onReveal.subscribeRevealProgress).toBe(true)
    expect(onReveal.tables).toEqual(['reveals', 'reveal_lines', 'reveal_clips'])
    const onResults = resolveCompetitionLiveSubscriptionPolicy({
      stage: 'closed',
      ...generating,
      revealLines: [],
      revealClips: [],
      tab: 'results',
    })
    expect(onResults.tables).toEqual([])
  })

  it('without a tab it keeps the full per-stage list', () => {
    expect(
      resolveCompetitionLiveSubscriptionPolicy({ stage: 'judging', ...base }).tables
    ).toEqual(judging('results').tables)
  })
})

describe('resolveAiVerdictPollIntervalMs (audit: verdict poll duplicates realtime)', () => {
  it('uses the slow fallback when ai_verdicts is covered by realtime', () => {
    const policy = resolveCompetitionLiveSubscriptionPolicy({
      stage: 'judging',
      reveal: null,
      revealLines: [],
      revealClips: [],
    })
    expect(policy.tables).toContain('ai_verdicts')
    expect(resolveAiVerdictPollIntervalMs(policy.tables)).toBe(AI_VERDICT_POLL_FALLBACK_MS)
    expect(AI_VERDICT_POLL_FALLBACK_MS).toBeGreaterThanOrEqual(15_000)
  })

  it('polls faster only when no realtime channel would report the result', () => {
    const policy = resolveCompetitionLiveSubscriptionPolicy({
      stage: 'setup',
      reveal: null,
      revealLines: [],
      revealClips: [],
    })
    expect(policy.tables).not.toContain('ai_verdicts')
    expect(resolveAiVerdictPollIntervalMs(policy.tables)).toBe(AI_VERDICT_POLL_NO_REALTIME_MS)
  })
})

describe('Staleness with legacy 2nd/3rd place clips (SPEC-v9)', () => {
  it('ignores stored clip rows for places that are no longer in the plan', async () => {
    const { REVEAL_CLIP_RESOLUTION, REVEAL_CLIP_SECONDS } = await import('./reveal')
    expect(REVEAL_CLIP_SECONDS).toBe(10)
    expect(REVEAL_CLIP_RESOLUTION).toBe('720p')
    // Plan places without a clip are dropped from clip selection, so an old Reveal's
    // extra rows can never be reported as stale or force regeneration.
    expect(
      selectPodiumClipPlaces([
        { place: 3, targetClipSeconds: null },
        { place: 2, targetClipSeconds: null },
        { place: 1, targetClipSeconds: 10 },
      ])
    ).toEqual([{ place: 1, targetClipSeconds: 10 }])
  })
})
