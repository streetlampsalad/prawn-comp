'use client'

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useTransition,
} from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { addPeelerPastWinAction } from '@/app/host/actions/peelers'
import {
  regenerateEntireRevealAction,
  regenerateRevealLocationBriefingAction,
  regenerateSingleRevealClipAction,
  regenerateSingleRevealLineAction,
  regenerateStaleRevealPartsAction,
  retrySingleRevealLineTtsAction,
  toggleHideCommentInRevealAction,
  updateRevealLineTextAction,
  updateRevealLocationBriefingAction,
} from '@/app/host/actions/reveal'
import { ChampionSongPanel } from './champion-song-panel'
import type {
  ChampionPastWinStatus,
  Competition,
  Judge,
  Prawn,
  PrawnCommentRecord,
} from '@/lib/competition/domain'
import {
  createInitialPlaybackArrivalState,
  evaluateRevealGenerationInProgress,
  evaluateRevealStaleness,
  isChampionSongStale,
  isRevealClipStuckGenerating,
  selectPodiumClipPlaces,
  reducePlaybackArrival,
  resolveBeatSoundEffect,
  resolvePodiumUnmaskPlaybackMode,
  type PlaybackArrivalAction,
  type PlaybackArrivalState,
  type RevealClipRecord,
  type RevealFlatBeat,
  type RevealLineRecord,
  type RevealPlan,
  type RevealRecord,
  type RevealSoundEffectKind,
} from '@/lib/competition/reveal'

function playRevealSoundEffect(kind: RevealSoundEffectKind) {
  if (!kind || typeof window === 'undefined') return
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    if (kind === 'fanfare') {
      const notes = [523.25, 659.25, 783.99, 1046.5] // C5, E5, G5, C6
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(freq, now + i * 0.11)
        gain.gain.setValueAtTime(0.001, now + i * 0.11)
        gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.11 + 0.03)
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          now + i * 0.11 + (i === notes.length - 1 ? 0.55 : 0.18)
        )
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + i * 0.11)
        osc.stop(now + i * 0.11 + (i === notes.length - 1 ? 0.6 : 0.2))
      })
    } else if (kind === 'sadTrombone') {
      const notes = [293.66, 277.18, 261.63, 246.94] // D4, C#4, C4, B3
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sawtooth'
        const start = now + i * 0.28
        const dur = i === notes.length - 1 ? 0.65 : 0.25
        osc.frequency.setValueAtTime(freq, start)
        if (i === notes.length - 1) {
          osc.frequency.linearRampToValueAtTime(freq * 0.92, start + dur)
        }
        gain.gain.setValueAtTime(0.001, start)
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.04)
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(start)
        osc.stop(start + dur + 0.02)
      })
    } else if (kind === 'drumroll') {
      const bufferSize = Math.floor(ctx.sampleRate * 0.9)
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i += 1) {
        const env = Math.sin(((i / bufferSize) * Math.PI) / 2)
        const trem = 0.5 + 0.5 * Math.sin((i / ctx.sampleRate) * Math.PI * 36)
        data[i] = (Math.random() * 2 - 1) * env * trem * 0.25
      }
      const noise = ctx.createBufferSource()
      noise.buffer = buffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(900, now)
      noise.connect(filter)
      filter.connect(ctx.destination)
      noise.start(now)
    } else if (kind === 'applause') {
      const bufferSize = Math.floor(ctx.sampleRate * 1.1)
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i += 1) {
        const env = Math.sin((i / bufferSize) * Math.PI)
        const clapBurst =
          Math.sin((i / ctx.sampleRate) * Math.PI * 22) > 0 ? 1 : 0.35
        data[i] = (Math.random() * 2 - 1) * env * clapBurst * 0.2
      }
      const noise = ctx.createBufferSource()
      noise.buffer = buffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(1400, now)
      noise.connect(filter)
      filter.connect(ctx.destination)
      noise.start(now)
    }
  } catch {
    // Ignore Web Audio autoplay/context errors
  }
}

function runWithViewTransition(update: () => void) {
  if (typeof document === 'undefined') {
    update()
    return
  }
  const prefersReducedMotion = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)'
  ).matches
  const docWithVt = document as Document & {
    startViewTransition?: (cb: () => void) => void
  }
  if (!prefersReducedMotion && typeof docWithVt.startViewTransition === 'function') {
    docWithVt.startViewTransition(() => {
      flushSync(() => {
        update()
      })
    })
  } else {
    update()
  }
}

function CountUpScore({
  target,
  beatKey,
}: {
  target: number | null
  beatKey: string
}) {
  const [displayValue, setDisplayValue] = useState<number>(target ?? 0)

  useEffect(() => {
    if (target === null) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let frameId = 0
    const startTime = performance.now()
    const duration = 900

    const tick = (now: number) => {
      if (prefersReducedMotion) {
        setDisplayValue(target)
        return
      }
      const elapsed = now - startTime
      const progress = Math.min(1, elapsed / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplayValue(target * eased)
      if (progress < 1) {
        frameId = requestAnimationFrame(tick)
      } else {
        setDisplayValue(target)
      }
    }

    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [target, beatKey])

  if (target === null) return <span>—</span>
  return <span>{displayValue.toFixed(0)}</span>
}

function ConfettiShower() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        id: i,
        left: `${(i * 100) / 36}%`,
        delay: `${(i % 9) * 0.14}s`,
        duration: `${2.6 + (i % 5) * 0.35}s`,
        emoji: i % 4 === 0 ? '🦐' : i % 4 === 1 ? '👑' : i % 4 === 2 ? '✨' : '🎉',
      })),
    []
  )

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden motion-reduce:hidden"
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          style={{
            left: p.left,
            animationDelay: p.delay,
            animationDuration: p.duration,
          }}
          className="absolute -top-8 animate-bounce text-2xl opacity-80"
        >
          {p.emoji}
        </span>
      ))}
    </div>
  )
}

/**
 * Lay the Hall of Fame out so every champion fits on one screen: pick a column
 * count from the number of champions, then size the photos from the viewport
 * height left over for the resulting rows.
 */
function hallOfFameGridStyle(count: number): CSSProperties {
  const cols =
    count <= 3 ? Math.max(count, 1) : count <= 8 ? 4 : count <= 15 ? 5 : 6
  const rows = Math.ceil(count / cols)
  // 17rem: header, controls, stage padding and slide title.
  // 4.5rem: caption plus row gap.
  const imgH = `max(4rem, calc((100dvh - 17rem) / ${rows} - 4.5rem))`
  return {
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    maxWidth: `${cols * 18}rem`,
    '--hof-img-h': imgH,
  } as CSSProperties
}

export function RevealPlayerClient({
  competition,
  plan,
  eligibility,
  championPastWinStatus,
  reveal,
  revealLines: serverRevealLines,
  revealClips,
  comments = [],
  judges = [],
  prawns = [],
  initialPreviewOpen = false,
}: {
  competition: Competition
  plan: RevealPlan
  eligibility: { allowed: boolean; reason?: string }
  championPastWinStatus: ChampionPastWinStatus
  reveal: RevealRecord | null
  revealLines: RevealLineRecord[]
  revealClips: RevealClipRecord[]
  comments?: PrawnCommentRecord[]
  judges?: Judge[]
  prawns?: Prawn[]
  initialPreviewOpen?: boolean
}) {
  const router = useRouter()
  // A saved script line shows its new text at once, with its audio marked pending until
  // the voice is regenerated; the server's rows replace this when the action settles.
  const [revealLines, addOptimisticLineEdit] = useOptimistic(
    serverRevealLines,
    (lines, edit: { beatKey: string; text: string }) =>
      lines.map((line) =>
        line.beat_key === edit.beatKey
          ? {
              ...line,
              text: edit.text,
              edited_by_host: true,
              audio_status: 'pending' as const,
              audio_error: null,
            }
          : line
      )
  )
  const stageContainerRef = useRef<HTMLDivElement | null>(null)
  const announcerAudioRef = useRef<HTMLAudioElement | null>(null)
  const totalBeats = plan.flatBeats.length
  const [arrivalState, dispatchArrival] = useReducer(
    (state: PlaybackArrivalState, action: PlaybackArrivalAction) =>
      reducePlaybackArrival(state, action, totalBeats),
    initialPreviewOpen,
    createInitialPlaybackArrivalState
  )
  const { hasBegun, beatIndex, arrivalSeq } = arrivalState
  const [isMuted, setIsMuted] = useState(false)
  const [clipEndedSeq, setClipEndedSeq] = useState<number | null>(null)
  const [jumpModalOpen, setJumpModalOpen] = useState(false)
  const [stalePlayConfirmOpen, setStalePlayConfirmOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(initialPreviewOpen)
  const [editingOverride, setEditingOverride] = useState<{
    beatKey: string
    text: string
  } | null>(null)
  const [editingBriefingOverride, setEditingBriefingOverride] = useState<
    string | null
  >(null)
  const effectiveBriefingText =
    editingBriefingOverride !== null
      ? editingBriefingOverride
      : (reveal?.location_briefing ?? '')
  const [preloadStatus, setPreloadStatus] = useState<{
    loaded: number
    total: number
    ready: boolean
  }>({ loaded: 0, total: 0, ready: false })
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const generationInProgress = useMemo(
    () =>
      evaluateRevealGenerationInProgress({
        reveal,
        revealLines,
        revealClips,
      }),
    [reveal, revealLines, revealClips]
  )

  const staleness = useMemo(
    () =>
      evaluateRevealStaleness({
        plan,
        reveal,
        revealLines,
        revealClips,
      }),
    [plan, reveal, revealLines, revealClips]
  )
  const staleBeatKeySet = useMemo(
    () => new Set(staleness.staleBeatKeys),
    [staleness.staleBeatKeys]
  )

  const lineByBeatKey = useMemo(() => {
    const map = new Map<string, RevealLineRecord>()
    for (const l of revealLines) {
      map.set(l.beat_key, l)
    }
    return map
  }, [revealLines])

  const clipByPlace = useMemo(() => {
    const map = new Map<number, RevealClipRecord>()
    for (const c of revealClips) {
      map.set(c.place, c)
    }
    return map
  }, [revealClips])

  // A song made for somebody else sings their name, so it stays quiet.
  const songUrl =
    reveal?.song_signed_url && !isChampionSongStale(reveal, plan) ? reveal.song_signed_url : null
  const songPath = songUrl ? (reveal?.song_path ?? null) : null

  // Keyed by storage paths so preloading runs once per asset path, never re-downloading on prop re-renders
  const preloadAssetEntries = useMemo(() => {
    const imgByPath = new Map<string, string>()
    if (competition.welcome_banner_path && competition.welcome_banner_url) {
      imgByPath.set(
        `banner:${competition.welcome_banner_path}`,
        competition.welcome_banner_url
      )
    }
    for (const seg of plan.segments) {
      if (seg.kind === 'moments') {
        for (const m of seg.moments) {
          if (m.mediaKind === 'photo' && m.signedUrl) {
            imgByPath.set(`moment:${m.mediaPath || m.id}`, m.signedUrl)
          }
        }
      } else if (seg.kind === 'hallOfFame') {
        for (const ch of seg.champions) {
          if (ch.referenceImageUrl) {
            imgByPath.set(`ref:${ch.year}`, ch.referenceImageUrl)
          }
        }
      } else if (seg.kind === 'hallOfShame') {
        for (const dq of seg.disqualifiedPrawns) {
          for (const m of dq.media) {
            if (m.kind === 'photo' && m.signed_url) {
              imgByPath.set(`media:${m.storage_path || m.id}`, m.signed_url)
            }
          }
        }
      } else if (seg.kind === 'countdown' || seg.kind === 'podium') {
        for (const pl of seg.places) {
          for (const m of pl.media) {
            if (m.kind === 'photo' && m.signed_url) {
              imgByPath.set(`media:${m.storage_path || m.id}`, m.signed_url)
            }
          }
        }
      }
    }

    const audioByPath = new Map<string, string>()
    for (const line of revealLines) {
      if (
        line.audio_status === 'ready' &&
        line.audio_path &&
        line.audio_signed_url
      ) {
        audioByPath.set(`tts:${line.audio_path}`, line.audio_signed_url)
      }
    }
    if (songPath && songUrl) {
      audioByPath.set(`song:${songPath}`, songUrl)
    }

    const pathKey = [
      ...Array.from(imgByPath.keys()).sort(),
      ...Array.from(audioByPath.keys()).sort(),
    ].join('|')

    return {
      pathKey,
      imgUrls: Array.from(imgByPath.values()),
      audioUrls: Array.from(audioByPath.values()),
    }
  }, [
    competition.welcome_banner_path,
    competition.welcome_banner_url,
    plan.segments,
    revealLines,
    songPath,
    songUrl,
  ])

  const preloadAssetRef = useRef(preloadAssetEntries)
  useEffect(() => {
    preloadAssetRef.current = preloadAssetEntries
  })

  // Preload all image URLs and ready announcer audio URLs once per distinct set of storage paths
  useEffect(() => {
    const { imgUrls: urlList, audioUrls } = preloadAssetRef.current
    const totalAssets = urlList.length + audioUrls.length
    if (totalAssets === 0) {
      const zeroTimer = setTimeout(() => {
        setPreloadStatus({ loaded: 0, total: 0, ready: true })
      }, 0)
      return () => clearTimeout(zeroTimer)
    }

    let cancelled = false
    let count = 0

    const markOne = () => {
      if (cancelled) return
      count += 1
      setPreloadStatus({
        loaded: count,
        total: totalAssets,
        ready: count >= totalAssets,
      })
    }

    for (const url of urlList) {
      const img = new Image()
      img.onload = markOne
      img.onerror = markOne
      img.src = url
    }

    for (const audioUrl of audioUrls) {
      try {
        const audio = new Audio()
        audio.preload = 'auto'
        audio.oncanplaythrough = markOne
        audio.onerror = markOne
        audio.src = audioUrl
      } catch {
        markOne()
      }
    }

    const fallbackTimer = setTimeout(() => {
      if (!cancelled) {
        setPreloadStatus((prev) => ({
          loaded: prev.loaded,
          total: totalAssets,
          ready: true,
        }))
      }
    }, 3500)

    return () => {
      cancelled = true
      clearTimeout(fallbackTimer)
    }
  }, [preloadAssetEntries.pathKey])

  const safeBeatIndex = Math.max(0, Math.min(beatIndex, totalBeats - 1))
  const currentBeat: RevealFlatBeat | undefined = plan.flatBeats[safeBeatIndex]
  const currentBeatKey = currentBeat?.beatKey ?? ''
  const currentLineRecord = currentBeat
    ? (lineByBeatKey.get(currentBeat.beatKey) ?? null)
    : null
  const currentEffectiveLineText = currentBeat
    ? (currentLineRecord?.text ?? currentBeat.defaultText)
    : ''
  const editingLineText =
    editingOverride && editingOverride.beatKey === currentBeatKey
      ? editingOverride.text
      : currentEffectiveLineText
  const setEditingLineText = (text: string) => {
    setEditingOverride({ beatKey: currentBeatKey, text })
  }

  const currentPodiumClip =
    currentBeat?.placeEntry && currentBeat.placeBeat?.kind === 'unmask'
      ? (clipByPlace.get(currentBeat.placeEntry.place) ?? null)
      : null
  const currentUnmaskPlaybackMode = resolvePodiumUnmaskPlaybackMode({
    isPodium: Boolean(
      currentBeat?.placeBeat?.kind === 'unmask' &&
        currentBeat.placeBeat.isPodium
    ),
    clipStatus: currentPodiumClip?.status,
    clipSignedUrl: currentPodiumClip?.signed_url,
  })

  // The Unmask line names the Peeler, so it waits for the Podium Clip to do that first.
  const isNameHeld =
    currentUnmaskPlaybackMode.deferAnnouncerAudioUntilVideoEnded && clipEndedSeq !== arrivalSeq

  const latestArrivalContextRef = useRef({
    hasBegun,
    isMuted,
    currentBeat,
    totalRankedPrawns: plan.totalRankedPrawns,
    audioStatus: currentLineRecord?.audio_status,
    audioSignedUrl: currentLineRecord?.audio_signed_url,
    songUrl,
    deferAnnouncerAudioUntilVideoEnded:
      currentUnmaskPlaybackMode.deferAnnouncerAudioUntilVideoEnded,
  })
  useEffect(() => {
    latestArrivalContextRef.current = {
      hasBegun,
      isMuted,
      currentBeat,
      totalRankedPrawns: plan.totalRankedPrawns,
      audioStatus: currentLineRecord?.audio_status,
      audioSignedUrl: currentLineRecord?.audio_signed_url,
      songUrl,
      deferAnnouncerAudioUntilVideoEnded:
        currentUnmaskPlaybackMode.deferAnnouncerAudioUntilVideoEnded,
    }
  })

  // Stop playing audio immediately when muted
  useEffect(() => {
    if (isMuted && announcerAudioRef.current) {
      announcerAudioRef.current.pause()
      announcerAudioRef.current.currentTime = 0
      announcerAudioRef.current = null
    }
  }, [isMuted])

  const triggerBeatAnnouncerAudio = useCallback(() => {
    if (announcerAudioRef.current) {
      announcerAudioRef.current.pause()
      announcerAudioRef.current.currentTime = 0
      announcerAudioRef.current = null
    }

    const ctx = latestArrivalContextRef.current
    if (!ctx.hasBegun || !ctx.currentBeat || ctx.isMuted) {
      return
    }

    const sfxKind = resolveBeatSoundEffect(
      ctx.currentBeat,
      ctx.totalRankedPrawns
    )
    if (sfxKind) {
      playRevealSoundEffect(sfxKind)
    }

    // The song shares the announcer's ref, so muting, leaving the beat and replaying stop it too.
    const play = (url: string, onDone?: () => void) => {
      try {
        const audio = new Audio(url)
        announcerAudioRef.current = audio
        if (onDone) {
          const next = () => {
            if (announcerAudioRef.current === audio) onDone()
          }
          audio.onended = next
          audio.onerror = next
        }
        void audio.play().catch(() => {
          // Ignore browser autoplay restrictions if not yet interacted
        })
      } catch {
        // Ignore audio construction errors
      }
    }

    // On the finale the Champion's Song follows the announcer.
    const song = ctx.currentBeat.segment.kind === 'finale' ? ctx.songUrl : null
    const playSong = song ? () => play(song) : undefined

    const audioUrl =
      ctx.audioStatus === 'ready' ? ctx.audioSignedUrl : null
    if (audioUrl) {
      play(audioUrl, playSong)
    } else {
      playSong?.()
    }
  }, [])

  // Play announcer voice (TTS) and sound effects ONLY when arriving on a beat (arrivalSeq changes)
  // On a podium unmask beat with a ready Podium Clip, defer announcer audio until the video finishes (Issue #68).
  useEffect(() => {
    if (announcerAudioRef.current) {
      announcerAudioRef.current.pause()
      announcerAudioRef.current.currentTime = 0
      announcerAudioRef.current = null
    }

    const ctx = latestArrivalContextRef.current
    if (
      arrivalSeq <= 0 ||
      !ctx.hasBegun ||
      !ctx.currentBeat ||
      ctx.isMuted ||
      ctx.deferAnnouncerAudioUntilVideoEnded
    ) {
      return
    }

    triggerBeatAnnouncerAudio()

    return () => {
      if (announcerAudioRef.current) {
        announcerAudioRef.current.pause()
        announcerAudioRef.current = null
      }
    }
  }, [arrivalSeq, triggerBeatAnnouncerAudio])

  const beginReveal = useCallback(() => {
    runWithViewTransition(() => {
      dispatchArrival({ type: 'BEGIN' })
    })
  }, [])

  const goNext = useCallback(() => {
    if (safeBeatIndex >= totalBeats - 1) return
    runWithViewTransition(() => {
      dispatchArrival({ type: 'NEXT' })
    })
  }, [safeBeatIndex, totalBeats])

  const goPrev = useCallback(() => {
    if (safeBeatIndex <= 0) return
    runWithViewTransition(() => {
      dispatchArrival({ type: 'PREV' })
    })
  }, [safeBeatIndex])

  const replayCurrentLine = useCallback(() => {
    if (!hasBegun) return
    dispatchArrival({ type: 'REPLAY' })
  }, [hasBegun])

  const goToBeat = useCallback((idx: number) => {
    runWithViewTransition(() => {
      dispatchArrival({ type: 'JUMP', beatIndex: idx })
      setJumpModalOpen(false)
    })
  }, [])

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return
    try {
      if (!document.fullscreenElement) {
        await (stageContainerRef.current ?? document.documentElement).requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      // Ignore fullscreen permission errors
    }
  }, [])

  // Keyboard / presentation clicker controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      if (
        e.key === 'ArrowRight' ||
        e.key === ' ' ||
        e.key === 'PageDown'
      ) {
        e.preventDefault()
        if (!hasBegun) {
          beginReveal()
        } else {
          goNext()
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        if (hasBegun) {
          goPrev()
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        replayCurrentLine()
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        void toggleFullscreen()
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        setIsMuted((prev) => !prev)
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault()
        setJumpModalOpen((prev) => !prev)
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault()
        setPreviewOpen((prev) => !prev)
      } else if (e.key === 'Escape') {
        setJumpModalOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [hasBegun, beginReveal, goNext, goPrev, replayCurrentLine, toggleFullscreen])

  // Distinct segment jump targets
  const segmentJumpTargets = useMemo(() => {
    const targets: { label: string; beatIndex: number; beatKey: string }[] = []
    const seenLabels = new Set<string>()
    for (const beat of plan.flatBeats) {
      if (!seenLabels.has(beat.segmentLabel)) {
        seenLabels.add(beat.segmentLabel)
        targets.push({
          label: beat.segmentLabel,
          beatIndex: beat.index,
          beatKey: beat.beatKey,
        })
      }
    }
    return targets
  }, [plan.flatBeats])

  if (!eligibility.allowed) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
        <div className="max-w-lg space-y-4 rounded-3xl border border-amber-500/40 bg-slate-900 p-8 shadow-2xl">
          <div className="text-5xl">🦐⚖️</div>
          <h1 className="text-2xl font-bold text-amber-300">
            The Reveal Cannot Start Yet
          </h1>
          <p className="text-sm text-slate-300">{eligibility.reason}</p>
          <div className="pt-2">
            <Link
              href={`/host/competitions/${competition.id}/reveal`}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              ← Return to Competition Dashboard
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const activeLineText = currentBeat
    ? (lineByBeatKey.get(currentBeat.beatKey)?.text ?? currentBeat.defaultText)
    : ''

  return (
    <div
      ref={stageContainerRef}
      className="relative flex min-h-dvh w-full flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950 text-white select-none"
    >
      {/* Top Stage Bar */}
      <header className="relative z-30 flex items-center justify-between gap-4 border-b border-white/10 bg-slate-950/70 px-6 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <Link
            href={`/host/competitions/${competition.id}/reveal`}
            className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
          >
            ← Host Dashboard
          </Link>
          <span className="text-sm font-bold tracking-wide text-amber-300">
            🦐 {plan.competitionDisplayName} · THE REVEAL
          </span>
          {currentBeat && hasBegun ? (
            <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-0.5 text-xs font-semibold text-amber-200">
              {currentBeat.segmentLabel} ({safeBeatIndex + 1}/{totalBeats})
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {generationInProgress.inProgress ? (
            <div className="flex items-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200">
              <span>
                ⏳ Still generating
                {generationInProgress.pendingVoicesCount > 0 ||
                generationInProgress.pendingClipsCount > 0
                  ? ` (${generationInProgress.pendingVoicesCount} voice${generationInProgress.pendingVoicesCount === 1 ? '' : 's'}, ${generationInProgress.pendingClipsCount} clip${generationInProgress.pendingClipsCount === 1 ? '' : 's'})`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => router.refresh()}
                className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300"
              >
                🔄 Reload
              </button>
            </div>
          ) : null}
          {hasBegun ? (
            <button
              type="button"
              onClick={replayCurrentLine}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              🔁 Replay Line (R)
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              isMuted
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {isMuted ? '🔇 Muted (M)' : '🔊 Sound On (M)'}
          </button>
          <button
            type="button"
            onClick={() => setPreviewOpen((prev) => !prev)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              previewOpen
                ? 'border-amber-400 bg-amber-500 text-slate-950'
                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {previewOpen ? 'Close Preview (P)' : 'Preview & Beats (P)'}
          </button>
          <button
            type="button"
            onClick={() => setJumpModalOpen(true)}
            className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            Jump to Segment (G)
          </button>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            Fullscreen (F)
          </button>
        </div>
      </header>

      {/* Main 16:9 Stage Area */}
      <div className="relative flex flex-1 items-center justify-center p-4 sm:p-8">
        {!hasBegun ? (
          /* Ready to Begin Screen */
          <div className="mx-auto flex w-full max-w-4xl flex-col items-center justify-center rounded-3xl border border-amber-400/30 bg-slate-900/80 p-8 text-center shadow-2xl backdrop-blur-md sm:p-12">
            {competition.welcome_banner_url ? (
              <div className="mb-6 max-h-56 overflow-hidden rounded-2xl border border-amber-400/30 bg-slate-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={competition.welcome_banner_url}
                  alt={plan.competitionDisplayName}
                  className="mx-auto max-h-56 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="mb-4 text-6xl">🦐🏆</div>
            )}
            <p className="text-xs font-bold tracking-widest text-amber-400 uppercase">
              Official Winners Presentation
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-5xl">
              {plan.competitionDisplayName}
            </h1>
            <p className="mt-3 max-w-xl text-sm text-slate-300 sm:text-base">
              Gather the family in the lounge room, cast or screenshare this tab to the TV, and press{' '}
              <kbd className="rounded border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-xs">
                Space
              </kbd>{' '}
              or{' '}
              <kbd className="rounded border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-xs">
                →
              </kbd>{' '}
              to step through each beat from last place to 1st!
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-400">
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
                {preloadStatus.ready
                  ? `✓ Media preloaded (${preloadStatus.total} photos ready)`
                  : `Preloading media (${preloadStatus.loaded}/${preloadStatus.total})…`}
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
                {totalBeats} interactive beats
              </span>
              {staleness.isOutOfDate ? (
                <span className="rounded-full border border-amber-400/60 bg-amber-500/20 px-3 py-1 font-bold text-amber-200">
                  ⚠️ Out of date
                </span>
              ) : null}
            </div>

            {staleness.isOutOfDate && staleness.summaryText ? (
              <div className="mt-5 w-full max-w-2xl rounded-2xl border border-amber-400/50 bg-amber-500/15 p-4 text-left text-xs text-amber-100">
                <p className="font-bold text-amber-200">
                  ⚠️ {staleness.summaryText}
                </p>
                {staleness.staleBeatLabels.length > 0 ? (
                  <p className="mt-1 text-[11px] text-amber-200/80">
                    Affected script beats:{' '}
                    {staleness.staleBeatLabels.slice(0, 5).join(', ')}
                    {staleness.staleBeatLabels.length > 5
                      ? ` +${staleness.staleBeatLabels.length - 5} more`
                      : ''}
                  </p>
                ) : null}
                {staleness.staleClipPlaces.length > 0 ? (
                  <p className="mt-0.5 text-[11px] text-amber-200/80">
                    Affected Podium Clips:{' '}
                    {staleness.staleClipPlaces.map((pl) => `#${pl}`).join(', ')}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => {
                      setActionError(null)
                      setActionMessage(null)
                      startTransition(async () => {
                        const res = await regenerateStaleRevealPartsAction({
                          competitionId: competition.id,
                          overwriteHostEdited: false,
                        })
                        if (!res.ok) {
                          setActionError(
                            res.error ?? 'Failed to update out-of-date parts.'
                          )
                        } else {
                          setActionMessage(
                            'Regenerating out-of-date Reveal parts in the background!'
                          )
                          router.refresh()
                        }
                      })
                    }}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    {isPending
                      ? 'Updating…'
                      : '🔄 Regenerate Out-of-Date Parts First'}
                  </button>
                </div>
              </div>
            ) : null}

            {generationInProgress.inProgress ? (
              <div className="mt-5 flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/15 p-4 text-left text-xs text-amber-100">
                <div>
                  <p className="font-bold text-amber-200">
                    ⏳ Still generating in the background
                  </p>
                  <p className="mt-0.5 text-[11px] text-amber-200/80">
                    {generationInProgress.scriptGenerating
                      ? 'Reveal Script is still generating. '
                      : ''}
                    {generationInProgress.pendingVoicesCount} voice
                    {generationInProgress.pendingVoicesCount === 1 ? '' : 's'} and{' '}
                    {generationInProgress.pendingClipsCount} clip
                    {generationInProgress.pendingClipsCount === 1 ? '' : 's'} remaining.
                    Click Reload when ready to pick up newly finished assets.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => router.refresh()}
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  🔄 Reload
                </button>
              </div>
            ) : null}

            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (staleness.isOutOfDate) {
                    setStalePlayConfirmOpen(true)
                    return
                  }
                  beginReveal()
                }}
                className="rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 px-8 py-4 text-lg font-bold text-slate-950 shadow-lg transition hover:from-amber-400 hover:to-amber-300"
              >
                🎬 Begin The Reveal →
              </button>
            </div>
          </div>
        ) : currentBeat ? (
          /* Active Beat Stage */
          <div
            key={currentBeat.beatKey}
            style={{ viewTransitionName: 'reveal-stage-card' }}
            className="mx-auto flex w-full max-w-6xl flex-col justify-between gap-6 rounded-3xl border border-amber-400/25 bg-slate-900/85 p-6 shadow-2xl backdrop-blur-md sm:p-10"
          >
            {/* Announcer Script Banner */}
            <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-r from-amber-500/15 via-amber-400/10 to-amber-500/15 px-6 py-4 text-center shadow-inner">
              <p className="text-xs font-bold tracking-widest text-amber-300 uppercase">
                🎙️ {currentBeat.segmentLabel}
              </p>
              {/* Robo-Prawn's card shows his line, so it isn't written out twice. */}
              {currentBeat.placeBeat?.kind === 'roboComment' || isNameHeld ? null : (
                <p className="mt-1.5 text-lg font-bold leading-snug text-white sm:text-2xl">
                  {activeLineText}
                </p>
              )}
            </div>

            {/* Segment-Specific Visual Stage */}
            {currentBeat.segment.kind === 'intro' ? (
              <div className="space-y-6">
                {currentBeat.segment.openingClipUrl ? (
                  <div className="relative overflow-hidden rounded-3xl border-2 border-amber-400/50 bg-slate-950 shadow-2xl">
                    <video
                      key={`opening-clip-${arrivalSeq}`}
                      src={currentBeat.segment.openingClipUrl}
                      autoPlay
                      playsInline
                      muted={isMuted}
                      controls={false}
                      className="aspect-video max-h-[55vh] w-full object-cover"
                    />
                    <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-950/80 px-3 py-1 text-xs font-bold text-amber-300 backdrop-blur-xs">
                        🎬 Opening Broadcast · {currentBeat.segment.competitionDisplayName}
                      </span>
                      {currentBeat.segment.locationNickname ? (
                        <span className="rounded-full bg-amber-500/90 px-3 py-1 text-xs font-bold text-slate-950">
                          📍 {currentBeat.segment.locationNickname}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-5">
                    {!currentBeat.segment.openingClipUrl &&
                    currentBeat.segment.welcomeBannerUrl ? (
                      <div className="overflow-hidden rounded-2xl border border-amber-400/30 bg-slate-950">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={currentBeat.segment.welcomeBannerUrl}
                          alt={currentBeat.segment.competitionDisplayName}
                          className="max-h-64 w-full object-contain"
                        />
                      </div>
                    ) : null}
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                          The Field
                        </p>
                        {currentBeat.segment.locationNickname ? (
                          <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                            📍 {currentBeat.segment.locationNickname}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-3xl font-bold text-white">
                        {currentBeat.segment.prawnCount} Prawns Entered
                      </p>
                      <p className="mt-1 text-sm text-slate-300">
                        {currentBeat.segment.judgesRollCall.length} Counted Human Judge
                        {currentBeat.segment.judgesRollCall.length === 1 ? '' : 's'}
                        {currentBeat.segment.aiJudgeSummary
                          ? ` + 🤖 Judge Robo-Prawn (${
                              currentBeat.segment.aiJudgeSummary.countedInResults
                                ? 'Counted in Results'
                                : 'Guest Commentary'
                            })`
                          : ''}
                      </p>
                    </div>

                    {currentBeat.segment.aiJudgeSummary?.overallCommentary ? (
                      <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-amber-300 uppercase">
                            🤖 Judge Robo-Prawn ({currentBeat.segment.aiJudgeSummary.modelId})
                          </span>
                          <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                            {currentBeat.segment.aiJudgeSummary.countedInResults
                              ? 'Counted in Results'
                              : 'Not Counted in Results'}
                          </span>
                        </div>
                        <p className="mt-2 text-sm italic text-slate-100">
                          &ldquo;{currentBeat.segment.aiJudgeSummary.overallCommentary}&rdquo;
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-3 lg:col-span-7">
                    <h2 className="text-sm font-bold tracking-wider text-amber-300 uppercase">
                      Judges Roll Call
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {currentBeat.segment.judgesRollCall.map((j) => (
                        <div
                          key={j.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3"
                        >
                          <div>
                            <p className="text-base font-bold text-white">
                              {j.name}
                            </p>
                            <p className="text-xs text-slate-300">
                              {j.isBonus
                                ? '🌟 Bonus Judge'
                                : `Nominated by ${j.nominatorName}`}
                            </p>
                          </div>
                          <span className="text-2xl" aria-hidden="true">
                            ⚖️
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {currentBeat.segment.kind === 'moments' &&
            currentBeat.momentEntry ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-2xl font-bold text-amber-300 sm:text-3xl">
                      📸 Moments of the Day
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-300">
                      Highlights from {plan.competitionDisplayName}
                    </p>
                  </div>
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-3.5 py-1 text-xs font-bold text-amber-200">
                    Moment #
                    {currentBeat.segment.moments.findIndex(
                      (m) => m.id === currentBeat.momentEntry?.id
                    ) + 1}{' '}
                    of {currentBeat.segment.moments.length}
                  </span>
                </div>

                {currentBeat.momentEntry.signedUrl &&
                currentBeat.momentEntry.mediaKind === 'photo' ? (
                  <div className="overflow-hidden rounded-3xl border-2 border-amber-400/40 bg-slate-950 shadow-2xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentBeat.momentEntry.signedUrl}
                      alt={
                        currentBeat.momentEntry.text || 'Moment of the Day'
                      }
                      className="mx-auto max-h-[55vh] w-full object-contain"
                    />
                  </div>
                ) : currentBeat.momentEntry.signedUrl &&
                  currentBeat.momentEntry.mediaKind === 'video' ? (
                  <div className="overflow-hidden rounded-3xl border-2 border-amber-400/40 bg-slate-950 shadow-2xl">
                    <video
                      key={`moment-video-${arrivalSeq}`}
                      src={currentBeat.momentEntry.signedUrl}
                      autoPlay
                      playsInline
                      muted={isMuted}
                      controls
                      className="mx-auto max-h-[55vh] w-full object-contain"
                    />
                  </div>
                ) : null}

                {currentBeat.momentEntry.text ? (
                  <div className="rounded-2xl border border-white/15 bg-white/5 p-6 text-center shadow-lg">
                    <p className="text-lg font-medium leading-relaxed text-slate-100 sm:text-xl">
                      &ldquo;{currentBeat.momentEntry.text}&rdquo;
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {currentBeat.segment.kind === 'hallOfFame' ? (
              <div className="space-y-4">
                <div className="text-center">
                  <h2 className="text-2xl font-bold text-amber-300 sm:text-3xl">
                    🏛️ Prawn Peeling Hall of Fame
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Past Champions Through the Years
                  </p>
                </div>

                {currentBeat.segment.champions.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-slate-300">
                    Tonight crowns our very first recorded champion!
                  </div>
                ) : (
                  <div
                    className="mx-auto grid max-h-[calc(100dvh-17rem)] gap-3 overflow-y-auto"
                    style={hallOfFameGridStyle(
                      currentBeat.segment.champions.length
                    )}
                  >
                    {currentBeat.segment.champions.map((champ) => (
                      <div
                        key={`${champ.year}-${champ.peelerId}`}
                        className="flex flex-col justify-between overflow-hidden rounded-2xl border border-amber-400/30 bg-white/5 shadow-md"
                      >
                        {champ.referenceImageUrl ? (
                          <div
                            className="relative w-full bg-slate-950"
                            style={{ height: 'var(--hof-img-h)' }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={champ.referenceImageUrl}
                              alt={`${champ.year} winning prawn`}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute top-2 left-2 rounded-full bg-slate-950/85 px-3 py-1 text-xs font-bold text-amber-300">
                              🏆 {champ.year}
                            </span>
                            {champ.referencePrawnLabel ? (
                              <span className="absolute top-2 right-2 rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-slate-950">
                                Prawn {champ.referencePrawnLabel}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <div
                            className="flex items-center justify-center bg-gradient-to-br from-amber-500/20 to-slate-900 text-3xl font-bold text-amber-300"
                            style={{ height: 'var(--hof-img-h)' }}
                          >
                            🏆 {champ.year}
                          </div>
                        )}
                        <div className="p-2 text-center">
                          <p className="text-xs font-semibold text-amber-300 uppercase">
                            {champ.year} Champion
                          </p>
                          <p className="truncate text-lg font-bold text-white">
                            {champ.peelerName}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {currentBeat.segment.kind === 'hallOfShame' ? (
              <div className="space-y-4">
                <div className="text-center">
                  <h2 className="text-2xl font-bold text-rose-400 sm:text-3xl">
                    🚨 Hall of Shame · Disqualified Prawns
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Placed at the bottom of the Ranking
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {currentBeat.segment.disqualifiedPrawns.map((dq) => (
                    <div
                      key={dq.prawnId}
                      className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="rounded-full bg-rose-500/30 px-3 py-0.5 text-xs font-bold text-rose-200">
                            DISQUALIFIED
                          </span>
                          <h3 className="mt-2 text-2xl font-bold text-white">
                            Prawn {dq.label} · {dq.peelerName}
                          </h3>
                        </div>
                        {dq.finalScore !== null ? (
                          <div className="text-right">
                            <p className="text-xs text-rose-300">Raw Score</p>
                            <p className="text-xl font-bold text-rose-200">
                              {dq.finalScore.toFixed(0)} (DQ)
                            </p>
                          </div>
                        ) : null}
                      </div>
                      {dq.media[0]?.signed_url ? (
                        <div className="mt-4 overflow-hidden rounded-xl border border-rose-500/30 bg-slate-950">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={dq.media[0].signed_url}
                            alt={`Disqualified Prawn ${dq.label}`}
                            className="h-48 w-full object-cover"
                          />
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {(currentBeat.segment.kind === 'countdown' ||
              currentBeat.segment.kind === 'podium') &&
            currentBeat.placeEntry &&
            currentBeat.placeBeat ? (
              <PlaceBeatView
                placeEntry={currentBeat.placeEntry}
                placeBeat={currentBeat.placeBeat}
                clip={clipByPlace.get(currentBeat.placeEntry.place) ?? null}
                isMuted={isMuted}
                arrivalSeq={arrivalSeq}
                championYear={plan.competitionYear}
                spokenLine={activeLineText}
                onPodiumClipEnded={() => {
                  setClipEndedSeq(arrivalSeq)
                  triggerBeatAnnouncerAudio()
                }}
              />
            ) : null}

            {currentBeat.segment.kind === 'finale' ? (
              <div className="space-y-6">
                <ConfettiShower />
                {currentBeat.segment.winner ? (
                  <div className="rounded-3xl border-2 border-amber-400 bg-gradient-to-r from-amber-500/25 via-amber-400/15 to-amber-500/25 p-6 text-center shadow-xl">
                    {currentBeat.segment.winner.peelerCartoonUrl ? (
                      <div className="mx-auto mb-3 h-28 w-28 overflow-hidden rounded-full border-2 border-amber-400 bg-slate-950 shadow-lg">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={currentBeat.segment.winner.peelerCartoonUrl}
                          alt={`${currentBeat.segment.winner.peelerName} Cartoon Portrait`}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : null}
                    <p className="text-xs font-bold tracking-widest text-amber-300 uppercase">
                      👑 {competition.year} Prawn Peeling Champion 👑
                    </p>
                    <h2 className="mt-2 text-4xl font-bold text-white sm:text-6xl">
                      Congratulations, {currentBeat.segment.winner.peelerName}!
                    </h2>
                    {songUrl && reveal?.song_source === 'ai' ? (
                      <p className="mt-1 text-xs text-amber-200/80">🎵 AI-generated song</p>
                    ) : null}
                    <p className="mt-2 text-lg font-semibold text-amber-200">
                      Prawn {currentBeat.segment.winner.prawnLabel}
                      {currentBeat.segment.winner.finalScore !== null
                        ? ` · Final Score ${currentBeat.segment.winner.finalScore.toFixed(0)}`
                        : ''}
                    </p>
                    {currentBeat.segment.winner.pastWinFlair.badgeText ? (
                      <p className="mt-2 inline-block rounded-full border border-amber-300/50 bg-amber-400/20 px-4 py-1 text-xs font-bold text-amber-200">
                        {currentBeat.segment.winner.pastWinFlair.badgeText}
                      </p>
                    ) : null}

                    {/* One-tap Record winner as Past Win */}
                    {championPastWinStatus.kind !== 'hidden' ? (
                      <div className="mt-5 flex flex-col items-center justify-center gap-2">
                        {championPastWinStatus.kind ===
                        'already_recorded_for_winner' ? (
                          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-4 py-1.5 text-sm font-bold text-emerald-200">
                            🏆 Recorded {championPastWinStatus.winnerPeelerName} as{' '}
                            {championPastWinStatus.year} champion
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              setActionError(null)
                              setActionMessage(null)
                              startTransition(async () => {
                                const fd = new FormData()
                                fd.set(
                                  'peeler_id',
                                  championPastWinStatus.winnerPeelerId
                                )
                                fd.set(
                                  'year',
                                  String(championPastWinStatus.year)
                                )
                                fd.set('competition_id', competition.id)
                                const res = await addPeelerPastWinAction(fd)
                                if (!res.ok) {
                                  setActionError(
                                    res.error ?? 'Could not record Past Win.'
                                  )
                                } else {
                                  setActionMessage(
                                    `Recorded ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion!`
                                  )
                                  router.refresh()
                                }
                              })
                            }}
                            className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-md hover:bg-amber-300 disabled:opacity-50"
                          >
                            {isPending
                              ? 'Recording…'
                              : `🏆 Record ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion`}
                          </button>
                        )}
                        {actionError ? (
                          <p className="text-xs font-semibold text-rose-300">
                            ❌ {actionError}
                          </p>
                        ) : null}
                        {actionMessage ? (
                          <p className="text-xs font-semibold text-emerald-300">
                            ✓ {actionMessage}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Full Final Ranking Table */}
                <div className="overflow-hidden rounded-2xl border border-white/15 bg-slate-950/60">
                  <table className="w-full divide-y divide-white/10 text-left text-sm">
                    <thead className="bg-white/5 text-xs font-bold tracking-wider text-amber-300 uppercase">
                      <tr>
                        <th className="px-4 py-3">Place</th>
                        <th className="px-4 py-3">Prawn</th>
                        <th className="px-4 py-3">Peeler</th>
                        <th className="px-4 py-3 text-right">Final Score</th>
                        <th className="px-4 py-3 text-right">Top Picks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {currentBeat.segment.rankedPrawns.map((r) => (
                        <tr
                          key={r.prawnId}
                          className={
                            r.place === 1
                              ? 'bg-amber-500/20 font-bold text-amber-200'
                              : r.place <= 3
                                ? 'bg-white/5 text-white'
                                : 'text-slate-300'
                          }
                        >
                          <td className="px-4 py-3 font-bold">
                            <span className="inline-flex items-center gap-2">
                              <span>
                                {r.place === 1
                                  ? '🥇 1st'
                                  : r.place === 2
                                    ? '🥈 2nd'
                                    : r.place === 3
                                      ? '🥉 3rd'
                                      : `#${r.place}`}
                              </span>
                              {r.settledByTiebreak ? (
                                <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                                  ⚖️ Tie-break
                                </span>
                              ) : null}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold">
                            Prawn {r.label}
                          </td>
                          <td className="px-4 py-3 font-bold text-white">
                            {r.peelerName}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-amber-300">
                            {r.finalScore !== null
                              ? r.finalScore.toFixed(0)
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {r.topPickCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Bottom Stage Controls */}
      <footer className="relative z-30 flex items-center justify-between gap-4 border-t border-white/10 bg-slate-950/70 px-6 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasBegun || safeBeatIndex <= 0}
            onClick={goPrev}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-40"
          >
            ← Previous Beat
          </button>
          <button
            type="button"
            disabled={hasBegun && safeBeatIndex >= totalBeats - 1}
            onClick={() => {
              if (!hasBegun) {
                beginReveal()
              } else {
                goNext()
              }
            }}
            className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            {!hasBegun
              ? 'Begin Reveal (Space / →)'
              : safeBeatIndex >= totalBeats - 1
                ? 'End of Reveal 🎉'
                : 'Next Beat (Space / →) →'}
          </button>
        </div>

        <div className="hidden items-center gap-3 text-xs text-slate-400 sm:flex">
          <span>
            Keys: <kbd className="rounded bg-white/10 px-1.5 py-0.5">→</kbd> /{' '}
            <kbd className="rounded bg-white/10 px-1.5 py-0.5">Space</kbd> Next
          </span>
          <span>
            <kbd className="rounded bg-white/10 px-1.5 py-0.5">←</kbd> Back
          </span>
          <span>
            <kbd className="rounded bg-white/10 px-1.5 py-0.5">R</kbd> Replay
          </span>
          <span>
            <kbd className="rounded bg-white/10 px-1.5 py-0.5">G</kbd> Jump
          </span>
          <span>
            <kbd className="rounded bg-white/10 px-1.5 py-0.5">F</kbd> Fullscreen
          </span>
        </div>
      </footer>

      {/* Segment Jump Modal (G) */}
      {jumpModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Jump to Reveal Segment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setJumpModalOpen(false)}
        >
          <div
            className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-amber-400/40 bg-slate-900 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-amber-300">
                Jump to Segment
              </h2>
              <button
                type="button"
                onClick={() => setJumpModalOpen(false)}
                className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
              >
                Close (Esc)
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {segmentJumpTargets.map((t) => (
                <button
                  key={t.beatKey}
                  type="button"
                  onClick={() => goToBeat(t.beatIndex)}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    currentBeat?.segmentLabel === t.label
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-white/5 text-white hover:bg-white/10'
                  }`}
                >
                  <span>{t.label}</span>
                  <span className="text-[11px] text-slate-400">
                    #{t.beatIndex + 1}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Out-of-Date Pre-Play Warning Dialog (Issue #62) */}
      {stalePlayConfirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reveal is Out of Date"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setStalePlayConfirmOpen(false)}
        >
          <div
            className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-400/50 bg-slate-900 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-amber-300">
                ⚠️ Reveal is Out of Date
              </h2>
              <button
                type="button"
                onClick={() => setStalePlayConfirmOpen(false)}
                className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-slate-200">
              {staleness.summaryText ??
                'Competition results or comments changed after the Reveal was generated.'}
            </p>
            {staleness.staleBeatLabels.length > 0 ? (
              <p className="text-[11px] text-amber-200/80">
                Affected script beats:{' '}
                {staleness.staleBeatLabels.slice(0, 6).join(', ')}
                {staleness.staleBeatLabels.length > 6
                  ? ` +${staleness.staleBeatLabels.length - 6} more`
                  : ''}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setStalePlayConfirmOpen(false)
                  setActionError(null)
                  setActionMessage(null)
                  startTransition(async () => {
                    const res = await regenerateStaleRevealPartsAction({
                      competitionId: competition.id,
                      overwriteHostEdited: false,
                    })
                    if (!res.ok) {
                      setActionError(
                        res.error ?? 'Failed to regenerate out-of-date parts.'
                      )
                    } else {
                      setActionMessage(
                        'Regenerating out-of-date Reveal parts in the background!'
                      )
                      router.refresh()
                    }
                  })
                }}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                🔄 Regenerate Out-of-Date Parts First
              </button>
              <button
                type="button"
                onClick={() => {
                  setStalePlayConfirmOpen(false)
                  beginReveal()
                }}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20"
              >
                Play Anyway →
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Preview & Beats Drawer */}
      {previewOpen ? (
        <aside
          aria-label="Reveal Preview Drawer"
          className="fixed top-14 right-0 bottom-14 z-40 w-full max-w-md overflow-y-auto border-l border-amber-400/30 bg-slate-950/95 p-5 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-amber-300">
                Preview &amp; Edit Reveal ({totalBeats} beats)
              </h2>
              <p className="text-xs text-slate-400">
                Edit the announcer script, regenerate a line, or hide harsh judge comments.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10"
            >
              Close
            </button>
          </div>

          {staleness.isOutOfDate ? (
            <div className="mt-3 space-y-2 rounded-xl border border-amber-400/50 bg-amber-500/15 p-3 text-xs text-amber-100">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-amber-200">
                  ⚠️ Out of date
                </span>
                <span className="text-[10px] text-amber-200/80">
                  {staleness.staleBeatKeys.length} beat
                  {staleness.staleBeatKeys.length === 1 ? '' : 's'} ·{' '}
                  {staleness.staleClipPlaces.length} clip
                  {staleness.staleClipPlaces.length === 1 ? '' : 's'}
                </span>
              </div>
              {staleness.summaryText ? (
                <p className="text-[11px] text-amber-100/90">
                  {staleness.summaryText}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await regenerateStaleRevealPartsAction({
                        competitionId: competition.id,
                        overwriteHostEdited: false,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to regenerate out-of-date parts.'
                        )
                      } else {
                        setActionMessage(
                          'Regenerating out-of-date Reveal parts in the background!'
                        )
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                >
                  {isPending
                    ? 'Updating…'
                    : '🔄 Regenerate Out-of-Date Parts'}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    if (
                      typeof window !== 'undefined' &&
                      !window.confirm(
                        'Regenerate the entire Reveal? This rewrites the script and voices and overwrites any host-edited script lines. Video clips that have not changed are kept.'
                      )
                    ) {
                      return
                    }
                    const forceClips =
                      typeof window !== 'undefined' &&
                      window.confirm(
                        'Also redo video clips that have not changed? This costs extra. OK = redo all videos, Cancel = keep the existing videos.'
                      )
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await regenerateEntireRevealAction({
                        competitionId: competition.id,
                        forceClips,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to regenerate entire Reveal.'
                        )
                      } else {
                        setActionMessage(
                          'Regenerating entire Reveal from scratch in the background!'
                        )
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 disabled:opacity-50"
                >
                  Regenerate Entire Reveal…
                </button>
              </div>
            </div>
          ) : null}

          {reveal?.status === 'generating' ? (
            <div className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/15 p-3 text-xs text-amber-200">
              ✨ Gemini is writing the PG family-roast Reveal Script in the background…
            </div>
          ) : null}

          {actionError ? (
            <div className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/15 p-3 text-xs text-rose-200">
              ❌ {actionError}
            </div>
          ) : null}

          {actionMessage ? (
            <div className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-3 text-xs text-emerald-200">
              ✓ {actionMessage}
            </div>
          ) : null}

          {reveal ? (
            <ChampionSongPanel competitionId={competition.id} plan={plan} reveal={reveal} />
          ) : null}

          {/* Competition-Day Location Briefing Editor (Issue #72) */}
          {(competition.location_nickname ||
            competition.location_lat !== null ||
            reveal?.location_briefing ||
            reveal?.briefing_status === 'generating' ||
            reveal?.briefing_status === 'failed') ? (
            <div className="mt-4 space-y-2.5 rounded-2xl border border-amber-400/30 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-amber-300">
                    📍 Location Briefing
                    {competition.location_nickname
                      ? ` · ${competition.location_nickname}`
                      : ''}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Competition-day weather &amp; local context fed into the announcer script. Editing this briefing does not automatically regenerate script lines.
                  </p>
                </div>
                {reveal?.briefing_status === 'generating' ? (
                  <span className="shrink-0 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                    ⏳ Generating…
                  </span>
                ) : reveal?.briefing_status === 'ready' ? (
                  <span className="shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                    ✓ Ready
                  </span>
                ) : reveal?.briefing_status === 'failed' ? (
                  <span
                    title={reveal.briefing_error ?? undefined}
                    className="shrink-0 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200"
                  >
                    ⚠️ Failed
                  </span>
                ) : null}
              </div>

              {reveal?.briefing_error ? (
                <p className="text-[10px] text-rose-300">
                  {reveal.briefing_error}
                </p>
              ) : null}

              <label
                htmlFor="reveal-briefing-editor"
                className="sr-only"
              >
                Competition-Day Location Briefing
              </label>
              <textarea
                id="reveal-briefing-editor"
                rows={3}
                value={effectiveBriefingText}
                onChange={(e) => setEditingBriefingOverride(e.target.value)}
                placeholder="Summarize competition-day weather and local vibe for the announcer…"
                className="w-full rounded-xl border border-white/15 bg-slate-950 p-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={
                    isPending ||
                    effectiveBriefingText.trim() ===
                      (reveal?.location_briefing ?? '').trim()
                  }
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await updateRevealLocationBriefingAction({
                        competitionId: competition.id,
                        locationBriefing: effectiveBriefingText,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to save Location Briefing.'
                        )
                      } else {
                        setEditingBriefingOverride(null)
                        setActionMessage('Saved Location Briefing.')
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  {isPending ? 'Saving…' : 'Save Briefing'}
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await regenerateRevealLocationBriefingAction({
                        competitionId: competition.id,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ??
                            'Failed to regenerate Location Briefing.'
                        )
                      } else {
                        setEditingBriefingOverride(null)
                        setActionMessage('Regenerated Location Briefing.')
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  {isPending ? 'Generating…' : '✨ Regenerate Briefing'}
                </button>
              </div>
            </div>
          ) : null}

          {/* Active Beat Script Editor */}
          {currentBeat ? (
            <div className="mt-4 space-y-2.5 rounded-2xl border border-amber-400/40 bg-slate-900 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  Active Beat #{currentBeat.index + 1} · {currentBeat.segmentLabel}
                </span>
                <div className="flex items-center gap-1.5">
                  {currentLineRecord?.edited_by_host ? (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                      Edited by Host
                    </span>
                  ) : null}
                  <span className="font-mono text-[10px] text-slate-400">
                    {currentBeat.beatKey}
                  </span>
                </div>
              </div>

              <label
                htmlFor="reveal-line-editor"
                className="block text-[11px] font-semibold text-slate-300"
              >
                Announcer Script Line
              </label>
              <textarea
                id="reveal-line-editor"
                rows={3}
                value={editingLineText}
                onChange={(e) => setEditingLineText(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950 p-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={
                    isPending ||
                    !editingLineText.trim() ||
                    editingLineText.trim() === currentEffectiveLineText.trim()
                  }
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      addOptimisticLineEdit({
                        beatKey: currentBeat.beatKey,
                        text: editingLineText.trim(),
                      })
                      const res = await updateRevealLineTextAction({
                        competitionId: competition.id,
                        beatKey: currentBeat.beatKey,
                        text: editingLineText,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to save script line.'
                        )
                      } else {
                        setActionMessage('Saved edited script line.')
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  {isPending ? 'Saving…' : 'Save Line'}
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await regenerateSingleRevealLineAction({
                        competitionId: competition.id,
                        beatKey: currentBeat.beatKey,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to regenerate script line.'
                        )
                      } else {
                        setActionMessage(
                          `Regenerated script line for ${currentBeat.beatKey}.`
                        )
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  {isPending ? 'Regenerating…' : '✨ Regenerate This Line'}
                </button>
              </div>

              {/* Announcer Voice Status & Retry */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  {currentLineRecord?.audio_status === 'ready' ? (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-200">
                      🔊 Voice Ready
                    </span>
                  ) : currentLineRecord?.audio_status === 'failed' ? (
                    <span
                      title={currentLineRecord.audio_error ?? undefined}
                      className="rounded-full bg-rose-500/20 px-2 py-0.5 font-bold text-rose-200"
                    >
                      ⚠️ Voice Failed
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-bold text-amber-200">
                      ⏳ Voice Pending
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setActionError(null)
                    setActionMessage(null)
                    startTransition(async () => {
                      const res = await retrySingleRevealLineTtsAction({
                        competitionId: competition.id,
                        beatKey: currentBeat.beatKey,
                      })
                      if (!res.ok) {
                        setActionError(
                          res.error ?? 'Failed to generate announcer voice.'
                        )
                      } else {
                        setActionMessage(
                          `Generated announcer voice for ${currentBeat.beatKey}.`
                        )
                        router.refresh()
                      }
                    })
                  }}
                  className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
                >
                  {isPending ? 'Generating Voice…' : '🔊 Retry Voice'}
                </button>
              </div>
            </div>
          ) : null}

          {/* Opening & Podium Clips Status & Single-Clip Regeneration (Issues #61, #73) */}
          {(() => {
            const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
            if (
              !podiumSeg ||
              podiumSeg.kind !== 'podium' ||
              podiumSeg.places.length === 0
            ) {
              return null
            }
            const openingClip = clipByPlace.get(0)
            const openingStatus = openingClip?.status ?? 'pending'
            const openingIsStuck = isRevealClipStuckGenerating({
              status: openingClip?.status,
              updatedAt: openingClip?.updated_at,
            })
            return (
              <div className="mt-4 space-y-2 rounded-2xl border border-amber-400/30 bg-slate-900/80 p-4">
                <h3 className="text-xs font-bold text-amber-300">
                  🎬 Opening &amp; Podium Clips (Gemini Omni Flash)
                </h3>
                <p className="text-[11px] text-slate-400">
                  720p, 10 s AI broadcast intro and a 1st-place Podium unmask video. 2nd and 3rd place unmask with the fanfare and name card. Falls back automatically to the web view if a clip is still generating or fails.
                </p>
                <div className="space-y-2">
                  {/* Opening Clip (place = 0, kind = 'opening') */}
                  <div className="rounded-xl border border-white/10 bg-slate-950/80 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-amber-200">
                          Opening Clip ({openingClip?.target_seconds ?? 10}s)
                        </span>{' '}
                        <span className="text-slate-300">
                          · Intro Broadcast
                        </span>
                      </div>
                      {openingStatus === 'ready' ? (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                          🎬 Ready
                        </span>
                      ) : openingStatus === 'generating' && openingIsStuck ? (
                        <span className="rounded-full bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          ⏸️ Paused
                        </span>
                      ) : openingStatus === 'generating' ? (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          ⏳ Generating…
                        </span>
                      ) : openingStatus === 'failed' ? (
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                          ⚠️ Failed (Web Fallback Active)
                        </span>
                      ) : (
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                          Pending
                        </span>
                      )}
                    </div>
                    {openingClip?.error_message ? (
                      <p className="mt-1 text-[10px] text-rose-300">
                        {openingClip.error_message}
                      </p>
                    ) : null}
                    <div className="mt-2 flex justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={
                          isPending ||
                          (openingStatus === 'generating' && !openingIsStuck)
                        }
                        onClick={() => {
                          setActionError(null)
                          setActionMessage(null)
                          startTransition(async () => {
                            const res = await regenerateSingleRevealClipAction({
                              competitionId: competition.id,
                              place: 0,
                              resumeExisting:
                                openingStatus === 'generating' &&
                                openingIsStuck,
                            })
                            if (!res.ok) {
                              setActionError(
                                res.error ??
                                  'Failed to start Opening Clip generation.'
                              )
                            } else {
                              setActionMessage(
                                openingStatus === 'generating' && openingIsStuck
                                  ? 'Resumed Opening Clip in the background.'
                                  : 'Started generating Opening Clip in the background.'
                              )
                              router.refresh()
                            }
                          })
                        }}
                        className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        {openingStatus === 'generating' && openingIsStuck
                          ? '▶️ Resume Clip'
                          : openingStatus === 'generating'
                            ? 'Generating Clip…'
                            : openingStatus === 'ready'
                              ? '🔄 Regenerate Clip'
                              : '🎬 Generate / Retry Clip'}
                      </button>
                    </div>
                  </div>

                  {selectPodiumClipPlaces(podiumSeg.places).map((p) => {
                    const clip = clipByPlace.get(p.place)
                    const status = clip?.status ?? 'pending'
                    const isStuck = isRevealClipStuckGenerating({
                      status: clip?.status,
                      updatedAt: clip?.updated_at,
                    })
                    return (
                      <div
                        key={p.place}
                        className="rounded-xl border border-white/10 bg-slate-950/80 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-amber-200">
                              {p.ordinalPlace} Place ({p.targetClipSeconds ?? 10}s)
                            </span>{' '}
                            <span className="text-slate-300">
                              · Prawn {p.prawnLabel} ({p.peelerName})
                            </span>
                          </div>
                          {status === 'ready' ? (
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                              🎬 Ready
                            </span>
                          ) : status === 'generating' && isStuck ? (
                            <span className="rounded-full bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                              ⏸️ Paused
                            </span>
                          ) : status === 'generating' ? (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                              ⏳ Generating…
                            </span>
                          ) : status === 'failed' ? (
                            <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                              ⚠️ Failed (Web Fallback Active)
                            </span>
                          ) : (
                            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                              Pending
                            </span>
                          )}
                        </div>
                        {clip?.error_message ? (
                          <p className="mt-1 text-[10px] text-rose-300">
                            {clip.error_message}
                          </p>
                        ) : null}
                        <div className="mt-2 flex justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={
                              isPending || (status === 'generating' && !isStuck)
                            }
                            onClick={() => {
                              setActionError(null)
                              setActionMessage(null)
                              startTransition(async () => {
                                const res =
                                  await regenerateSingleRevealClipAction({
                                    competitionId: competition.id,
                                    place: p.place,
                                    resumeExisting:
                                      status === 'generating' && isStuck,
                                  })
                                if (!res.ok) {
                                  setActionError(
                                    res.error ??
                                      `Failed to start ${p.ordinalPlace} place clip generation.`
                                  )
                                } else {
                                  setActionMessage(
                                    status === 'generating' && isStuck
                                      ? `Resumed ${p.ordinalPlace} place Podium Clip in the background.`
                                      : `Started generating ${p.ordinalPlace} place Podium Clip in the background.`
                                  )
                                  router.refresh()
                                }
                              })
                            }}
                            className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                          >
                            {status === 'generating' && isStuck
                              ? '▶️ Resume Clip'
                              : status === 'generating'
                                ? 'Generating Clip…'
                                : status === 'ready'
                                  ? '🔄 Regenerate Clip'
                                  : '🎬 Generate / Retry Clip'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {/* Judge Comments Visibility Panel (for current prawn or all comments) */}
          {comments.filter((c) => c.comment.trim().length > 0).length > 0 ? (
            <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h3 className="text-xs font-bold text-amber-300">
                Judge Comments Visibility
              </h3>
              <p className="text-[11px] text-slate-400">
                Hide any overly harsh comment so it stays out of the Reveal countdown and script.
              </p>
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {comments
                  .filter((c) => c.comment.trim().length > 0)
                  .map((c) => {
                    const judgeName =
                      judges.find((j) => j.id === c.judge_id)?.name ?? 'Judge'
                    const prawnLabel =
                      prawns.find((p) => p.id === c.prawn_id)?.label ?? '?'
                    const isHidden = Boolean(c.hidden_in_reveal)
                    return (
                      <div
                        key={`${c.judge_id}-${c.prawn_id}`}
                        className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/80 p-2 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-amber-200">
                            Prawn {prawnLabel} · {judgeName}:
                          </span>{' '}
                          <span
                            className={
                              isHidden
                                ? 'line-through text-slate-500'
                                : 'text-slate-200'
                            }
                          >
                            &ldquo;{c.comment}&rdquo;
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isPending || !c.judge_id}
                          onClick={() => {
                            if (!c.judge_id) return
                            setActionError(null)
                            setActionMessage(null)
                            startTransition(async () => {
                              const res = await toggleHideCommentInRevealAction(
                                {
                                  competitionId: competition.id,
                                  judgeId: c.judge_id!,
                                  prawnId: c.prawn_id,
                                  hiddenInReveal: !isHidden,
                                }
                              )
                              if (!res.ok) {
                                setActionError(
                                  res.error ??
                                    'Could not update comment visibility.'
                                )
                              } else {
                                setActionMessage(
                                  isHidden
                                    ? 'Comment restored to Reveal.'
                                    : 'Comment hidden from Reveal.'
                                )
                                router.refresh()
                              }
                            })
                          }}
                          className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${
                            isHidden
                              ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                          }`}
                        >
                          {isHidden ? 'Unhide' : 'Hide'}
                        </button>
                      </div>
                    )
                  })}
              </div>
            </div>
          ) : null}

          <div className="mt-4 space-y-2">
            <h3 className="text-xs font-bold text-slate-300">
              All Beats ({totalBeats})
            </h3>
            {plan.flatBeats.map((b) => {
              const line = lineByBeatKey.get(b.beatKey)
              const isCurrent = hasBegun && b.index === safeBeatIndex
              return (
                <button
                  key={b.beatKey}
                  type="button"
                  onClick={() => goToBeat(b.index)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    isCurrent
                      ? 'border-amber-400 bg-amber-500/20 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-300">
                      #{b.index + 1} · {b.segmentLabel}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {staleBeatKeySet.has(b.beatKey) ? (
                        <span className="rounded bg-amber-500/30 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                          Out of date
                        </span>
                      ) : null}
                      {line?.edited_by_host ? (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                          Edited
                        </span>
                      ) : null}
                      <span className="font-mono text-[10px] text-slate-400">
                        {b.beatKey}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-slate-100">
                    {line?.text ?? b.defaultText}
                  </p>
                </button>
              )
            })}
          </div>
        </aside>
      ) : null}
    </div>
  )
}

function PlaceBeatView({
  placeEntry,
  placeBeat,
  clip,
  isMuted = false,
  arrivalSeq,
  championYear,
  spokenLine,
  onPodiumClipEnded,
}: {
  placeEntry: NonNullable<RevealFlatBeat['placeEntry']>
  placeBeat: NonNullable<RevealFlatBeat['placeBeat']>
  clip: RevealClipRecord | null
  isMuted?: boolean
  arrivalSeq: number
  championYear: number
  spokenLine: string
  onPodiumClipEnded: () => void
}) {
  const [lockedClipUrl, setLockedClipUrl] = useState<string | null>(() =>
    clip?.status === 'ready' && clip.signed_url ? clip.signed_url : null
  )
  if (!lockedClipUrl && clip?.status === 'ready' && clip.signed_url) {
    setLockedClipUrl(clip.signed_url)
  }
  const stableClipUrl = lockedClipUrl ?? clip?.signed_url ?? null

  const playbackMode = resolvePodiumUnmaskPlaybackMode({
    isPodium: Boolean(placeBeat.kind === 'unmask' && placeBeat.isPodium),
    clipStatus: clip?.status,
    clipSignedUrl: stableClipUrl,
  })

  // Tracks which arrivalSeq has finished playing the Podium Clip video so the Name Card overlay fades in over the resting frame
  const [overlayShownForSeq, setOverlayShownForSeq] = useState<number | null>(
    null
  )
  const isNameCardRevealed =
    placeBeat.kind === 'unmask' &&
    (playbackMode.showNameCardImmediately || overlayShownForSeq === arrivalSeq)
  const isUnmasked = placeBeat.kind === 'unmask' && isNameCardRevealed
  // The champion is unmasked before being judged (SPEC-v16), so every later beat names them.
  const isChampion = placeEntry.place === 1
  const isNamed = isUnmasked || (isChampion && placeBeat.kind !== 'unmask')
  // Their score still waits for the scores beat; other places show it with the Unmask too.
  const showScore = placeBeat.kind === 'scores' || (isUnmasked && !isChampion)
  const isCrowning = isChampion && isUnmasked

  const handleCompletePodiumVideo = () => {
    if (overlayShownForSeq === arrivalSeq) return
    setOverlayShownForSeq(arrivalSeq)
    onPodiumClipEnded()
  }

  return (
    <div className="space-y-6">
      {isCrowning ? <ConfettiShower /> : null}

      {/* Place Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center rounded-2xl px-4 py-2 text-xl font-bold ${
              placeEntry.place === 1
                ? 'bg-amber-400 text-slate-950'
                : placeEntry.place === 2
                  ? 'bg-slate-200 text-slate-950'
                  : placeEntry.place === 3
                    ? 'bg-amber-700 text-white'
                    : 'bg-white/10 text-amber-300'
            }`}
          >
            {placeEntry.place === 1
              ? '🥇 1st Place'
              : placeEntry.place === 2
                ? '🥈 2nd Place'
                : placeEntry.place === 3
                  ? '🥉 3rd Place'
                  : `${placeEntry.ordinalPlace} Place`}
          </span>
          <div>
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              {isNamed
                ? `Prawn ${placeEntry.prawnLabel} · ${placeEntry.peelerName}`
                : 'Mystery Prawn · Mystery Peeler'}
            </h2>
            {placeEntry.settledByTiebreak && showScore ? (
              <span className="mt-1 inline-block rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-0.5 text-xs font-bold text-amber-200">
                ⚖️ Decided by Tie-break!
              </span>
            ) : null}
          </div>
        </div>

        {showScore && placeEntry.finalScore !== null ? (
          <div className="rounded-2xl border border-amber-400/40 bg-amber-500/15 px-5 py-2.5 text-right">
            <p className="text-[11px] font-bold tracking-wider text-amber-300 uppercase">
              Final Score
            </p>
            <p className="font-mono text-3xl font-bold text-white">
              <CountUpScore
                target={placeEntry.finalScore}
                beatKey={placeBeat.beatKey}
              />
            </p>
          </div>
        ) : null}
      </div>

      {/* Beat Body */}
      {placeBeat.kind === 'teaser' ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="flex h-36 w-36 items-center justify-center rounded-3xl border-2 border-amber-400 bg-amber-500/20 text-7xl font-bold text-amber-300 shadow-xl">
            ?
          </div>
          <p className="mt-6 text-2xl font-bold text-white sm:text-4xl">
            Who peeled our {placeEntry.ordinalPlace}-place Mystery Prawn?
          </p>
        </div>
      ) : null}

      {placeBeat.kind === 'judgeComment' ? (
        <div className="mx-auto max-w-3xl rounded-3xl border border-amber-400/40 bg-white/5 p-8 text-center shadow-lg">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-lg font-bold text-amber-300">
              💬 Judge {placeBeat.judgeName}
            </span>
            <span className="rounded-full bg-white/10 px-3 py-0.5 text-xs text-slate-300">
              {placeBeat.isBonus
                ? '🌟 Bonus Judge'
                : `Nominated by ${placeBeat.nominatorName}`}
            </span>
            {placeBeat.isTopPick ? (
              <span className="rounded-full bg-emerald-500/25 px-3 py-0.5 text-xs font-bold text-emerald-200">
                ★ Top Pick
              </span>
            ) : null}
          </div>
          <blockquote className="mt-5 text-2xl font-bold italic text-white sm:text-3xl">
            &ldquo;{placeBeat.comment}&rdquo;
          </blockquote>
        </div>
      ) : null}

      {placeBeat.kind === 'roboComment' ? (
        <div className="mx-auto max-w-3xl rounded-3xl border border-amber-400/50 bg-amber-500/10 p-8 text-center shadow-lg">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-lg font-bold text-amber-300">
              🤖 Judge Robo-Prawn ({placeBeat.modelId})
            </span>
            <span
              className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                placeBeat.countedInResults
                  ? 'bg-emerald-500/25 text-emerald-200'
                  : 'bg-white/10 text-slate-200'
              }`}
            >
              {placeBeat.countedInResults
                ? 'Counted in Results'
                : 'Not Counted in Results'}
            </span>
            {placeBeat.isTopPick ? (
              <span className="rounded-full bg-emerald-500/25 px-3 py-0.5 text-xs font-bold text-emerald-200">
                ★ AI Top Pick
              </span>
            ) : null}
          </div>
          <blockquote className="mt-5 text-2xl font-bold italic text-white sm:text-3xl">
            {spokenLine}
          </blockquote>
        </div>
      ) : null}

      {placeBeat.kind === 'scores' ? (
        <div className="space-y-5">
          {placeBeat.settledByTiebreak ? (
            <div className="rounded-2xl border border-amber-400 bg-amber-500/20 px-5 py-3 text-center text-base font-bold text-amber-200">
              ⚖️ Decided by Tie-break!
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {placeBeat.judgeTotals.map((jt, idx) => (
              <div
                key={jt.judgeId}
                style={{ animationDelay: `${idx * 90}ms` }}
                className="rounded-2xl border border-white/15 bg-white/5 p-4 text-center shadow-md"
              >
                <p className="truncate text-xs font-bold text-slate-300">
                  {jt.isAiJudge ? '🤖 Robo-Prawn' : jt.judgeName}
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-amber-300">
                  {jt.total !== null ? jt.total.toFixed(0) : '—'}
                </p>
                {jt.isTopPick ? (
                  <span className="mt-1 inline-block rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                    ★ Top Pick
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {placeBeat.kind === 'unmask' ? (
        <div className="flex flex-col items-center justify-center space-y-5 py-6 text-center">
          {playbackMode.mode === 'video_then_overlay' && stableClipUrl ? (
            <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border-2 border-amber-400 bg-black shadow-2xl">
              <video
                key={`${placeBeat.beatKey}-${arrivalSeq}`}
                src={stableClipUrl}
                controls={!isNameCardRevealed}
                autoPlay
                muted={isMuted}
                playsInline
                onEnded={handleCompletePodiumVideo}
                onError={handleCompletePodiumVideo}
                className="aspect-video w-full object-contain"
              />
              {!isNameCardRevealed ? (
                <button
                  type="button"
                  onClick={handleCompletePodiumVideo}
                  className="absolute top-3 right-3 rounded-xl border border-white/25 bg-slate-950/75 px-3 py-1.5 text-xs font-bold text-amber-200 backdrop-blur-sm hover:bg-slate-900"
                >
                  Show Name Card →
                </button>
              ) : (
                <div className="animate-in fade-in duration-500 absolute inset-0 flex flex-col items-center justify-center space-y-3 bg-gradient-to-t from-slate-950/95 via-slate-950/80 to-slate-950/65 p-6 text-center backdrop-blur-[2px]">
                  {placeBeat.bestPhoto?.signed_url ||
                  placeBeat.peelerCartoonUrl ? (
                    <div className="flex items-center justify-center gap-4">
                      {placeBeat.peelerCartoonUrl ? (
                        <div className="h-32 w-32 overflow-hidden rounded-full border-2 border-amber-400 bg-slate-950 shadow-xl sm:h-40 sm:w-40">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={placeBeat.peelerCartoonUrl}
                            alt={`${placeBeat.peelerName} Cartoon Portrait`}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : null}
                      {placeBeat.bestPhoto?.signed_url ? (
                        <div className="h-32 w-32 overflow-hidden rounded-2xl border-2 border-amber-400 bg-slate-950 shadow-xl sm:h-40 sm:w-40">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={placeBeat.bestPhoto.signed_url}
                            alt={`Prawn ${placeBeat.prawnLabel}`}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="text-xs font-bold tracking-widest text-amber-300 uppercase sm:text-sm">
                    {isChampion
                      ? `👑 ${championYear} Prawn Peeling Champion 👑 · Prawn ${placeBeat.prawnLabel}`
                      : `${placeBeat.ordinalPlace} Place Podium Unmask · Prawn ${placeBeat.prawnLabel}`}
                  </p>
                  <h3 className="text-3xl font-bold text-white sm:text-5xl">
                    {placeBeat.peelerName}
                  </h3>
                  {showScore && placeBeat.finalScore !== null ? (
                    <p className="text-base font-semibold text-amber-200 sm:text-lg">
                      Final Score {placeBeat.finalScore.toFixed(0)}
                    </p>
                  ) : null}
                  {placeBeat.pastWinFlair.badgeText ? (
                    <span className="rounded-full border border-amber-300/60 bg-amber-400/20 px-4 py-1 text-xs font-bold text-amber-200 sm:text-sm">
                      {placeBeat.pastWinFlair.badgeText}
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-4">
              {placeBeat.bestPhoto?.signed_url || placeBeat.peelerCartoonUrl ? (
                <div className="flex flex-wrap items-center justify-center gap-5">
                  {placeBeat.peelerCartoonUrl ? (
                    <div className="h-44 w-44 overflow-hidden rounded-full border-2 border-amber-400 bg-slate-950 shadow-xl sm:h-52 sm:w-52">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={placeBeat.peelerCartoonUrl}
                        alt={`${placeBeat.peelerName} Cartoon Portrait`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : null}
                  {placeBeat.bestPhoto?.signed_url ? (
                    <div className="h-44 w-44 overflow-hidden rounded-3xl border-2 border-amber-400 bg-slate-950 shadow-xl sm:h-52 sm:w-52">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={placeBeat.bestPhoto.signed_url}
                        alt={`Prawn ${placeBeat.prawnLabel}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
              <p className="text-sm font-bold tracking-widest text-amber-300 uppercase">
                {isChampion
                  ? `👑 ${championYear} Prawn Peeling Champion 👑 · Prawn ${placeBeat.prawnLabel}`
                  : `Prawn ${placeBeat.prawnLabel} Unmasked!`}
              </p>
              <h3 className="text-4xl font-bold text-white sm:text-6xl">
                {placeBeat.peelerName}
              </h3>
              {placeBeat.pastWinFlair.badgeText ? (
                <span className="rounded-full border border-amber-300/60 bg-amber-400/20 px-4 py-1.5 text-sm font-bold text-amber-200">
                  {placeBeat.pastWinFlair.badgeText}
                </span>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
