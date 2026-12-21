'use client'

import {
  useState,
  useTransition,
  useRef,
  useLayoutEffect,
  useMemo,
  useEffect,
  useOptimistic,
} from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { listAiJudgeModelsAction, refreshAiVerdictAction } from '@/app/host/actions/ai-judge'
import { searchLocationAutocompleteAction, resolveLocationPlaceDetailsAction, recordWelcomeBannerAction } from '@/app/host/actions/competition'
import { addCompetitionMomentAction, updateCompetitionMomentAction } from '@/app/host/actions/moments'
import { recordPrawnMediaAction } from '@/app/host/actions/setup'
import {
  type Judge,
  type JudgeCapableModel,
  resolveModelFailureWarnings,
  selectDefaultJudgeModel,
  type PlaceAutocompleteSuggestion,
  type CompetitionMomentMediaKind,
  generateCompetitionMomentStoragePath,
  type CompetitionMoment,
  evaluateStartJudgingChecklist,
  calculateCompetitionResults,
  resolveChampionPastWinStatus,
  buildDefaultWhatsAppMessage,
  generateAnonymousStoragePath,
  generateWelcomeBannerStoragePath,
  suggestNextFreeLabel,
  getAvailablePrawnLabels,
  type AiVerdict,
  type AiVerdictComment,
  type AiVerdictScore,
  type Competition,
  type Criterion,
  type Peeler,
  type PeelerPastWin,
  type Prawn,
  type PrawnCommentRecord,
  type ScoreRecord,
} from '@/lib/competition/domain'
import {
  canCreateReveal,
  buildRevealPlan,
  emptyRevealStalenessReport,
  evaluateRevealStaleness,
  resolveCompetitionLiveSubscriptionPolicy,
  isRevealClipHeartbeatOnlyChange,
  resolveAiVerdictPollIntervalMs,
  type RevealClipRecord,
  type RevealLineRecord,
  type RevealRecord,
} from '@/lib/competition/reveal'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'
import {
  applyHostOptimisticPatch,
  type HostOptimisticPatch,
} from '@/lib/competition/host-optimistic'
import { type HostTab } from '@/lib/competition/host-tabs'

const MAX_VIDEO_BYTES = 50 * 1024 * 1024

// 50 MB

/**
 * Strips all EXIF/location/device metadata from a photo and resizes it to max 1600px
 * by re-encoding onto an HTMLCanvasElement as a fresh JPEG blob (Issue #5).
 */
async function sanitizeAndShrinkPhoto(file: File): Promise<{
  blob: Blob
  mimeType: string
}> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const maxDim = 1600
      let width = img.naturalWidth || img.width
      let height = img.naturalHeight || img.height
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width)
          width = maxDim
        } else {
          width = Math.round((width * maxDim) / height)
          height = maxDim
        }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('Could not initialize image canvas.'))
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode resized photo.'))
            return
          }
          resolve({ blob, mimeType: 'image/jpeg' })
        },
        'image/jpeg',
        0.85,
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not decode image file.'))
    }
    img.src = objectUrl
  })
}

export function handleBackdropClose(
  event: React.MouseEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement | null,
) {
  if (!dialog || event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  const isDialogContent =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width
  if (!isDialogContent) {
    dialog.close()
  }
}

export type HostCompetitionProps = {
  tab: HostTab
  competition: Competition
  peelers: Peeler[]
  criteria: Criterion[]
  prawns: Prawn[]
  judges: Judge[]
  scores: ScoreRecord[]
  comments: PrawnCommentRecord[]
  aiVerdicts?: AiVerdict[]
  aiVerdictScores?: AiVerdictScore[]
  aiVerdictComments?: AiVerdictComment[]
  pastWins?: PeelerPastWin[]
  reveal?: RevealRecord | null
  revealLines?: RevealLineRecord[]
  revealClips?: RevealClipRecord[]
  moments?: CompetitionMoment[]
  siteOrigin: string
  geminiApiKeyConfigured?: boolean
}

/**
 * All state, derived data and handlers the Host competition tabs share. Created once per
 * tab page by <HostCompetitionProvider>; the tab components read it with useHostCompetition().
 */
export function useHostCompetitionState({
  tab,
  competition: serverCompetition,
  peelers,
  criteria: serverCriteria,
  prawns: serverPrawns,
  judges: serverJudges,
  scores,
  comments: serverComments,
  aiVerdicts = [],
  aiVerdictScores = [],
  aiVerdictComments = [],
  pastWins = [],
  reveal = null,
  revealLines = [],
  revealClips = [],
  moments: serverMoments = [],
  siteOrigin,
  geminiApiKeyConfigured = false,
}: HostCompetitionProps) {
  // Quick toggles show their result at once (useOptimistic) and fall back to the server's
  // data when the action settles, which also rolls a failed action back.
  const serverOptimisticBase = useMemo(
    () => ({
      competition: serverCompetition,
      prawns: serverPrawns,
      judges: serverJudges,
      comments: serverComments,
      criteria: serverCriteria,
      moments: serverMoments,
    }),
    [
      serverCompetition,
      serverPrawns,
      serverJudges,
      serverComments,
      serverCriteria,
      serverMoments,
    ],
  )
  const [optimisticState, addOptimisticPatch] = useOptimistic(
    serverOptimisticBase,
    applyHostOptimisticPatch,
  )
  const { competition, prawns, judges, comments, criteria, moments } =
    optimisticState

  const isSetup = competition.stage === 'setup'
  const isJudging = competition.stage === 'judging'
  const isClosed = competition.stage === 'closed'

  const [bannerError, setBannerError] = useState<string | null>(null)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // Show results toggle (Issue #13: hidden behind toggle during Judging so Host is not spoiled)
  const [showResults, setShowResults] = useState(isClosed)
  const [selectedPrawnDetailId, setSelectedPrawnDetailId] = useState<
    string | null
  >(null)

  // WhatsApp modal state (Issue #7)
  const whatsAppDialogRef = useRef<HTMLDialogElement | null>(null)
  const [whatsAppJudgeName, setWhatsAppJudgeName] = useState<string>('')
  const [whatsAppPhone, setWhatsAppPhone] = useState('')
  const [whatsAppMessage, setWhatsAppMessage] = useState('')

  // Replace judge modal state (Issue #19)
  const replaceJudgeDialogRef = useRef<HTMLDialogElement | null>(null)
  const [replacingJudge, setReplacingJudge] = useState<Judge | null>(null)
  const [replaceName, setReplaceName] = useState('')
  const [replacePhone, setReplacePhone] = useState('')
  const [replaceNominatorId, setReplaceNominatorId] = useState('')

  // Confirm close / reopen / delete dialogs (Issues #15, #21)
  const closeDialogRef = useRef<HTMLDialogElement | null>(null)
  const reopenDialogRef = useRef<HTMLDialogElement | null>(null)
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null)

  // AI Judge live model picker modal state (Issues #33, #34)
  const aiModelDialogRef = useRef<HTMLDialogElement | null>(null)
  const [aiPickerMode, setAiPickerMode] = useState<
    'save_only' | 'start_judging' | 'start_verdict'
  >('save_only')
  const [aiModels, setAiModels] = useState<JudgeCapableModel[]>([])
  const [aiModelsLoading, setAiModelsLoading] = useState(false)
  const [aiModelsError, setAiModelsError] = useState<string | null>(null)
  const [selectedAiModelId, setSelectedAiModelId] = useState<string>(
    competition.ai_last_model_id ?? '',
  )

  const aiModelFailureWarnings = resolveModelFailureWarnings(aiVerdicts)
  async function loadLiveAiModels() {
    setAiModelsLoading(true)
    setAiModelsError(null)
    try {
      const res = await listAiJudgeModelsAction()
      if (!res.ok) {
        setAiModels([])
        setAiModelsError(res.error ?? 'Could not load Gemini models.')
      } else {
        setAiModels(res.models)
        const defaultId = selectDefaultJudgeModel(
          res.models,
          competition.ai_last_model_id,
        )
        setSelectedAiModelId(defaultId)
      }
    } catch (err) {
      setAiModels([])
      setAiModelsError(
        err instanceof Error ? err.message : 'Could not load Gemini models.',
      )
    } finally {
      setAiModelsLoading(false)
    }
  }

  function openAiModelPicker(
    mode: 'save_only' | 'start_judging' | 'start_verdict' = 'save_only',
  ) {
    setAiPickerMode(mode)
    aiModelDialogRef.current?.showModal()
    void loadLiveAiModels()
  }

  // Criterion edit state
  const [editingCriterionId, setEditingCriterionId] = useState<string | null>(
    null,
  )
  const [editCritName, setEditCritName] = useState('')
  const [editCritDesc, setEditCritDesc] = useState('')
  const [editCritWeight, setEditCritWeight] = useState('1')

  // Media upload busy state per prawn & welcome banner
  const router = useRouter()
  const [uploadingPrawnId, setUploadingPrawnId] = useState<string | null>(null)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [copiedJudgeId, setCopiedJudgeId] = useState<string | null>(null)

  // Issue #71: Competition Location state (nickname + Google Places address search)
  const [locationNickname, setLocationNickname] = useState<string>(
    competition.location_nickname ?? '',
  )
  const [locationAddress, setLocationAddress] = useState<string>(
    competition.location_address ?? '',
  )
  const [locationPlaceId, setLocationPlaceId] = useState<string | null>(
    competition.location_place_id ?? null,
  )
  const [locationLat, setLocationLat] = useState<number | null>(
    competition.location_lat ?? null,
  )
  const [locationLng, setLocationLng] = useState<number | null>(
    competition.location_lng ?? null,
  )
  const [addressQuery, setAddressQuery] = useState<string>('')
  const [addressSuggestions, setAddressSuggestions] = useState<
    PlaceAutocompleteSuggestion[]
  >([])
  const [addressSearchLoading, setAddressSearchLoading] = useState(false)
  const [addressSearchError, setAddressSearchError] = useState<string | null>(
    null,
  )
  const [placesSessionToken] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  )
  const addressDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function handleAddressQueryChange(value: string) {
    setAddressQuery(value)
    setAddressSearchError(null)
    if (addressDebounceRef.current) {
      clearTimeout(addressDebounceRef.current)
    }
    const trimmed = value.trim()
    if (trimmed.length < 2) {
      setAddressSuggestions([])
      setAddressSearchLoading(false)
      return
    }
    setAddressSearchLoading(true)
    addressDebounceRef.current = setTimeout(async () => {
      try {
        const res = await searchLocationAutocompleteAction({
          query: trimmed,
          sessionToken: placesSessionToken,
        })
        if (!res.ok) {
          setAddressSuggestions([])
          setAddressSearchError(res.error ?? 'Could not search addresses.')
        } else {
          setAddressSuggestions(res.suggestions ?? [])
        }
      } catch (err) {
        setAddressSuggestions([])
        setAddressSearchError(
          err instanceof Error ? err.message : 'Could not search addresses.',
        )
      } finally {
        setAddressSearchLoading(false)
      }
    }, 280)
  }

  async function handleSelectAddressSuggestion(
    suggestion: PlaceAutocompleteSuggestion,
  ) {
    setAddressSuggestions([])
    setAddressQuery('')
    setAddressSearchLoading(true)
    setAddressSearchError(null)
    try {
      const res = await resolveLocationPlaceDetailsAction({
        placeId: suggestion.placeId,
        sessionToken: placesSessionToken,
      })
      if (!res.ok || !res.details) {
        setAddressSearchError(res.error ?? 'Could not resolve place details.')
      } else {
        setLocationAddress(res.details.formattedAddress || suggestion.fullText)
        setLocationPlaceId(res.details.placeId)
        setLocationLat(res.details.lat)
        setLocationLng(res.details.lng)
      }
    } catch (err) {
      setAddressSearchError(
        err instanceof Error ? err.message : 'Could not resolve place details.',
      )
    } finally {
      setAddressSearchLoading(false)
    }
  }

  function handleClearLocationAddress() {
    setLocationAddress('')
    setLocationPlaceId(null)
    setLocationLat(null)
    setLocationLng(null)
    setAddressQuery('')
    setAddressSuggestions([])
    setAddressSearchError(null)
  }

  // Issue #74: Moments of the Day state & handlers (usable in Setup, Judging, or Closed)
  const [addingMoment, setAddingMoment] = useState(false)
  const [newMomentText, setNewMomentText] = useState('')
  const [editingMomentId, setEditingMomentId] = useState<string | null>(null)
  const [editMomentText, setEditMomentText] = useState('')
  const [editMomentRemoveMedia, setEditMomentRemoveMedia] = useState(false)
  const [savingMomentEdit, setSavingMomentEdit] = useState(false)

  async function uploadMomentMediaFile(
    momentId: string,
    file: File,
  ): Promise<{
    mediaPath: string
    mediaKind: CompetitionMomentMediaKind
    mimeType: string
  }> {
    const isVideo = file.type.startsWith('video/')
    const isPhoto = file.type.startsWith('image/')
    if (!isVideo && !isPhoto) {
      throw new Error(
        `Unsupported file type (${file.type || 'unknown'}). Please upload a photo or video.`,
      )
    }
    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1)
      throw new Error(
        `Video "${file.name}" is ${mb} MB, which exceeds the 50 MB video limit.`,
      )
    }

    let uploadBlob: Blob = file
    let mimeType = file.type
    if (isPhoto) {
      const processed = await sanitizeAndShrinkPhoto(file)
      uploadBlob = processed.blob
      mimeType = processed.mimeType
    }

    const storagePath = generateCompetitionMomentStoragePath({
      competitionId: competition.id,
      momentId,
      mimeType,
      randomId: crypto.randomUUID(),
    })

    const supabase = createClient()
    const { error: storageErr } = await supabase.storage
      .from('competition-moments')
      .upload(storagePath, uploadBlob, {
        contentType: mimeType,
        upsert: false,
      })

    if (storageErr) {
      throw new Error(storageErr.message)
    }

    return {
      mediaPath: storagePath,
      mediaKind: isPhoto ? 'photo' : 'video',
      mimeType,
    }
  }

  async function handleAddMoment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (addingMoment) return
    setBannerError(null)
    setBannerSuccess(null)

    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'moment_file',
    ) as HTMLInputElement | null
    const file = fileInput?.files?.[0] ?? null
    const trimmedText = newMomentText.trim()

    if (!trimmedText && !file) {
      setBannerError('Each Moment needs a description, a photo/video, or both.')
      return
    }

    setAddingMoment(true)
    try {
      const momentId = crypto.randomUUID()
      let mediaPath: string | null = null
      let mediaKind: CompetitionMomentMediaKind | null = null
      let mimeType: string | null = null

      if (file) {
        const uploaded = await uploadMomentMediaFile(momentId, file)
        mediaPath = uploaded.mediaPath
        mediaKind = uploaded.mediaKind
        mimeType = uploaded.mimeType
      }

      const res = await addCompetitionMomentAction({
        id: momentId,
        competitionId: competition.id,
        text: trimmedText || null,
        mediaPath,
        mediaKind,
        mimeType,
      })

      if (!res.ok) {
        throw new Error(res.error ?? 'Failed to add Moment.')
      }

      setNewMomentText('')
      form.reset()
      setBannerSuccess('📸 Moment added to this competition.')
      router.refresh()
    } catch (err) {
      setBannerError((err as Error).message)
    } finally {
      setAddingMoment(false)
    }
  }

  function startEditingMoment(moment: CompetitionMoment) {
    setEditingMomentId(moment.id)
    setEditMomentText(moment.text ?? '')
    setEditMomentRemoveMedia(false)
  }

  async function handleSaveMomentEdit(
    e: React.FormEvent<HTMLFormElement>,
    moment: CompetitionMoment,
  ) {
    e.preventDefault()
    if (savingMomentEdit) return
    setBannerError(null)
    setBannerSuccess(null)

    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'edit_moment_file',
    ) as HTMLInputElement | null
    const file = fileInput?.files?.[0] ?? null
    const trimmedText = editMomentText.trim()

    const willHaveMedia = Boolean(
      file || (moment.media_path && !editMomentRemoveMedia),
    )
    if (!trimmedText && !willHaveMedia) {
      setBannerError('Each Moment needs a description, a photo/video, or both.')
      return
    }

    setSavingMomentEdit(true)
    try {
      let mediaPath: string | null = editMomentRemoveMedia
        ? null
        : moment.media_path
      let mediaKind: CompetitionMomentMediaKind | null = editMomentRemoveMedia
        ? null
        : moment.media_kind
      let mimeType: string | null = editMomentRemoveMedia
        ? null
        : moment.mime_type

      if (file) {
        const uploaded = await uploadMomentMediaFile(moment.id, file)
        mediaPath = uploaded.mediaPath
        mediaKind = uploaded.mediaKind
        mimeType = uploaded.mimeType
      }

      const res = await updateCompetitionMomentAction({
        id: moment.id,
        competitionId: competition.id,
        text: trimmedText || null,
        mediaPath,
        mediaKind,
        mimeType,
      })

      if (!res.ok) {
        throw new Error(res.error ?? 'Failed to update Moment.')
      }

      setEditingMomentId(null)
      setEditMomentText('')
      setEditMomentRemoveMedia(false)
      setBannerSuccess('📸 Moment updated.')
      router.refresh()
    } catch (err) {
      setBannerError((err as Error).message)
    } finally {
      setSavingMomentEdit(false)
    }
  }

  // Issues #34, #35, #36: Active & running AI Verdict state
  const runningAiVerdict =
    aiVerdicts.find((v) => v.status === 'running') ?? null
  const latestAiVerdict = aiVerdicts[0] ?? null
  const activeAiVerdict =
    aiVerdicts.find(
      (v) =>
        v.id === competition.active_ai_verdict_id && v.status === 'succeeded',
    ) ??
    aiVerdicts.find((v) => v.status === 'succeeded') ??
    null
  const activeAiScores = activeAiVerdict
    ? aiVerdictScores.filter((s) => s.verdict_id === activeAiVerdict.id)
    : []
  const activeAiComments = activeAiVerdict
    ? aiVerdictComments.filter((c) => c.verdict_id === activeAiVerdict.id)
    : []

  const checklist = evaluateStartJudgingChecklist({
    prawns: prawns.map((p) => ({
      id: p.id,
      peeler_id: p.peeler_id,
      peeler_name: p.peeler_name ?? 'Peeler',
      label: p.label,
    })),
    criteriaCount: criteria.length,
    rulesText: competition.rules,
    judges: judges.map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
    })),
  })

  const results = calculateCompetitionResults({
    prawns: prawns.map((p) => ({
      id: p.id,
      label: p.label,
      peeler_id: p.peeler_id,
      peeler_name: p.peeler_name ?? 'Peeler',
      disqualified: p.disqualified,
      tiebreak_position: p.tiebreak_position ?? null,
    })),
    criteria: criteria.map((c) => ({ id: c.id, weight: Number(c.weight) })),
    judges: judges.map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
      submitted_at: j.submitted_at,
      excluded: j.excluded,
      entered_by_host: j.entered_by_host,
      top_pick_prawn_id: j.top_pick_prawn_id,
    })),
    scores: scores.map((s) => ({
      judge_id: s.judge_id ?? '',
      prawn_id: s.prawn_id,
      criterion_id: s.criterion_id,
      value: s.value,
    })),
    countedAiVerdict:
      competition.ai_judge_count_in_results && activeAiVerdict
        ? {
            id: activeAiVerdict.id,
            modelId: activeAiVerdict.model_id,
            topPickPrawnId: activeAiVerdict.top_pick_prawn_id,
            scores: activeAiScores.map((s) => ({
              prawn_id: s.prawn_id,
              criterion_id: s.criterion_id,
              value: s.value,
            })),
          }
        : null,
  })

  const prawnIds = prawns.map((p) => p.id)
  const criterionIds = criteria.map((c) => c.id)

  const championPastWinStatus = resolveChampionPastWinStatus({
    stage: competition.stage,
    competitionYear: competition.year,
    rankedPrawns: results.rankedPrawns,
    pastWins,
  })

  const revealEligibility = canCreateReveal({
    stage: competition.stage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })

  const peelerNameById = new Map(peelers.map((p) => [p.id, p.name]))
  // The Reveal plan is the heaviest derived value, and only the Reveal tab uses it.
  const liveRevealPlan =
    tab === 'reveal'
      ? buildRevealPlan({
          competition: {
            id: competition.id,
            name: competition.name,
            year: competition.year,
            welcomeBannerUrl: competition.welcome_banner_url ?? null,
            aiJudgeCountInResults: Boolean(
              competition.ai_judge_count_in_results,
            ),
          },
          results,
          prawns: prawns.map((p) => ({
            id: p.id,
            label: p.label,
            peeler_id: p.peeler_id,
            peeler_name:
              p.peeler_name ?? peelerNameById.get(p.peeler_id) ?? 'Peeler',
            disqualified: Boolean(p.disqualified),
            media: p.media ?? [],
          })),
          judges: judges.map((j) => ({
            id: j.id,
            name: j.name,
            nominator_peeler_id: j.nominator_peeler_id,
            nominator_name:
              j.nominator_name ??
              (j.nominator_peeler_id
                ? (peelerNameById.get(j.nominator_peeler_id) ?? null)
                : null),
            submitted_at: j.submitted_at,
            excluded: Boolean(j.excluded),
            entered_by_host: Boolean(j.entered_by_host),
            top_pick_prawn_id: j.top_pick_prawn_id,
          })),
          comments: comments.map((c) => ({
            judge_id: c.judge_id,
            prawn_id: c.prawn_id,
            comment: c.comment,
            hidden_in_reveal: Boolean(c.hidden_in_reveal),
          })),
          activeAiVerdict: activeAiVerdict
            ? {
                id: activeAiVerdict.id,
                model_id: activeAiVerdict.model_id,
                overall_commentary: activeAiVerdict.overall_commentary,
                top_pick_prawn_id: activeAiVerdict.top_pick_prawn_id,
                comments: activeAiComments.map((c) => ({
                  prawn_id: c.prawn_id,
                  comment: c.comment,
                })),
              }
            : null,
          pastWins: pastWins.map((w) => ({
            id: w.id,
            peeler_id: w.peeler_id,
            peeler_name: peelerNameById.get(w.peeler_id) ?? 'Champion',
            year: w.year,
          })),
          referencePrawns: deriveReferencePrawns({
            excludeYear: competition.year,
          }),
          referenceBucketPublicUrlBase: '',
          moments: moments.map((m) => ({
            id: m.id,
            sortOrder: Number(m.sort_order ?? 0),
            text: m.text ?? null,
            mediaPath: m.media_path ?? null,
            mediaKind:
              m.media_kind === 'photo' || m.media_kind === 'video'
                ? m.media_kind
                : null,
            mimeType: m.mime_type ?? null,
            signedUrl: m.signed_url ?? null,
          })),
        })
      : null

  const revealStaleness = liveRevealPlan
    ? evaluateRevealStaleness({
        plan: liveRevealPlan,
        reveal,
        revealLines,
        revealClips,
        hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
      })
    : emptyRevealStalenessReport(results.hasUnsettledSharedPlace)

  function isActionPending(key: string): boolean {
    return isPending && pendingKey === key
  }

  function runAction(
    key: string,
    fn: () => Promise<{ ok: boolean; error?: string }>,
    successMsg?: string,
    onSuccess?: () => void,
    optimisticPatch?: HostOptimisticPatch,
  ) {
    if (isPending) return
    setBannerError(null)
    setBannerSuccess(null)
    setPendingKey(key)
    startTransition(async () => {
      if (optimisticPatch) addOptimisticPatch(optimisticPatch)
      const res = await fn()
      if (!res.ok) {
        setBannerError(res.error ?? 'Operation failed.')
      } else {
        onSuccess?.()
        if (successMsg) {
          setBannerSuccess(successMsg)
        }
      }
    })
  }

  function getInviteUrl(judge: Judge): string {
    return `${siteOrigin}/judge/${judge.invite_token}`
  }

  async function handleCopyInviteLink(judge: Judge) {
    const url = getInviteUrl(judge)
    await navigator.clipboard.writeText(url)
    setCopiedJudgeId(judge.id)
    setTimeout(() => {
      setCopiedJudgeId((prev) => (prev === judge.id ? null : prev))
    }, 2000)
  }

  function openWhatsAppModal(judge: Judge) {
    const inviteUrl = getInviteUrl(judge)
    setWhatsAppJudgeName(judge.name)
    setWhatsAppPhone(judge.phone ?? '')
    setWhatsAppMessage(
      buildDefaultWhatsAppMessage({
        judgeName: judge.name,
        competitionName: competition.name,
        competitionYear: competition.year,
        inviteUrl,
        deadline: competition.deadline,
      }),
    )
    whatsAppDialogRef.current?.showModal()
  }

  function openReplaceJudgeModal(judge: Judge) {
    setReplacingJudge(judge)
    setReplaceName(judge.name)
    setReplacePhone(judge.phone ?? '')
    setReplaceNominatorId(judge.nominator_peeler_id ?? '')
    replaceJudgeDialogRef.current?.showModal()
  }

  async function handleMediaUpload(
    e: React.FormEvent<HTMLFormElement>,
    prawnId: string,
  ) {
    e.preventDefault()
    if (uploadingPrawnId) return
    setBannerError(null)
    setBannerSuccess(null)
    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'files',
    ) as HTMLInputElement | null
    const captionInput = form.elements.namedItem(
      'caption',
    ) as HTMLInputElement | null
    const files = fileInput?.files
    if (!files || files.length === 0) {
      setBannerError('Please select at least one photo or video to upload.')
      return
    }
    const caption = captionInput?.value ?? ''

    // Validate sizes upfront (Videos capped at 50 MB)
    for (const file of Array.from(files)) {
      const isVideo = file.type.startsWith('video/')
      const isPhoto = file.type.startsWith('image/')
      if (!isVideo && !isPhoto) {
        setBannerError(
          `Unsupported file type (${file.type || 'unknown'}). Please upload photos or videos only.`,
        )
        return
      }
      if (isVideo && file.size > MAX_VIDEO_BYTES) {
        const mb = (file.size / (1024 * 1024)).toFixed(1)
        setBannerError(
          `Video "${file.name}" is ${mb} MB, which exceeds the 50 MB video limit. Please trim or compress the clip and try again.`,
        )
        return
      }
    }

    setUploadingPrawnId(prawnId)
    try {
      const supabase = createClient()
      for (const file of Array.from(files)) {
        const isPhoto = file.type.startsWith('image/')
        let uploadBlob: Blob = file
        let mimeType = file.type
        if (isPhoto) {
          const processed = await sanitizeAndShrinkPhoto(file)
          uploadBlob = processed.blob
          mimeType = processed.mimeType
        }

        const randomId = crypto.randomUUID()
        const storagePath = generateAnonymousStoragePath({
          competitionId: competition.id,
          prawnId,
          mimeType,
          randomId,
        })

        const { error: storageErr } = await supabase.storage
          .from('prawn-media')
          .upload(storagePath, uploadBlob, {
            contentType: mimeType,
            upsert: false,
          })

        if (storageErr) {
          throw new Error(storageErr.message)
        }

        const res = await recordPrawnMediaAction({
          competitionId: competition.id,
          prawnId,
          storagePath,
          kind: isPhoto ? 'photo' : 'video',
          mimeType,
          byteSize: uploadBlob.size,
          caption,
        })
        if (!res.ok) {
          throw new Error(res.error ?? 'Failed to save media record.')
        }
      }
      form.reset()
      setBannerSuccess(
        'Media uploaded with metadata stripped and filename anonymised.',
      )
      router.refresh()
    } catch (err) {
      setBannerError((err as Error).message)
    } finally {
      setUploadingPrawnId(null)
    }
  }

  async function handleWelcomeBannerUpload(
    e: React.FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault()
    if (uploadingBanner) return
    setBannerError(null)
    setBannerSuccess(null)

    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'banner_file',
    ) as HTMLInputElement | null
    const file = fileInput?.files?.[0]
    if (!file) {
      setBannerError('Please select an image file for the Welcome Banner.')
      return
    }
    if (!file.type.startsWith('image/')) {
      setBannerError('Welcome Banner must be an image file (JPEG, PNG, WebP).')
      return
    }

    setUploadingBanner(true)
    try {
      const processed = await sanitizeAndShrinkPhoto(file)
      const storagePath = generateWelcomeBannerStoragePath({
        competitionId: competition.id,
        mimeType: processed.mimeType,
        randomId: crypto.randomUUID(),
      })

      const supabase = createClient()
      const { error: storageErr } = await supabase.storage
        .from('prawn-media')
        .upload(storagePath, processed.blob, {
          contentType: processed.mimeType,
          upsert: false,
        })

      if (storageErr) {
        throw new Error(storageErr.message)
      }

      const res = await recordWelcomeBannerAction({
        competitionId: competition.id,
        storagePath,
      })

      if (!res.ok) {
        throw new Error(res.error ?? 'Failed to save Welcome Banner.')
      }

      form.reset()
      setBannerSuccess(
        'Welcome Banner uploaded with metadata stripped and filename anonymised.',
      )
      router.refresh()
    } catch (err) {
      setBannerError((err as Error).message)
    } finally {
      setUploadingBanner(false)
    }
  }

  const peelersWithPrawns = new Set(prawns.map((p) => p.peeler_id))
  const availablePeelersForPrawns = peelers.filter(
    (pe) => !peelersWithPrawns.has(pe.id),
  )
  const usedPrawnLabels = prawns.map((p) => p.label)
  const nextFreePrawnLabel = suggestNextFreeLabel(usedPrawnLabels)
  const availableAddPrawnLabels = getAvailablePrawnLabels(usedPrawnLabels)

  const nominatedPeelerIds = new Set(
    judges.map((j) => j.nominator_peeler_id).filter(Boolean) as string[],
  )

  const rankingRowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map())
  const prevRowTopsRef = useRef<Map<string, number>>(new Map())
  const prevOrderKeyRef = useRef<string>('')

  const currentOrderKey = [
    ...results.rankedPrawns.map((r) => r.prawnId),
    '|',
    ...results.disqualifiedPrawns.map((r) => r.prawnId),
  ].join(',')

  useLayoutEffect(() => {
    if (!showResults) {
      prevRowTopsRef.current.clear()
      prevOrderKeyRef.current = currentOrderKey
      return
    }

    const newTops = new Map<string, number>()
    for (const [prawnId, el] of rankingRowRefs.current.entries()) {
      newTops.set(prawnId, el.getBoundingClientRect().top)
    }

    const orderChanged =
      prevOrderKeyRef.current !== '' &&
      prevOrderKeyRef.current !== currentOrderKey
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (orderChanged && !prefersReducedMotion) {
      for (const [prawnId, currentTop] of newTops.entries()) {
        const prevTop = prevRowTopsRef.current.get(prawnId)
        const el = rankingRowRefs.current.get(prawnId)
        if (prevTop !== undefined && el) {
          const deltaY = prevTop - currentTop
          if (Math.abs(deltaY) > 1 && typeof el.animate === 'function') {
            el.animate(
              [
                { transform: `translateY(${deltaY}px)` },
                { transform: 'translateY(0)' },
              ],
              {
                duration: 320,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              },
            )
          }
        }
      }
    }

    prevRowTopsRef.current = newTops
    prevOrderKeyRef.current = currentOrderKey
  }, [currentOrderKey, showResults, selectedPrawnDetailId])

  // Live results subscription + 15s polling fallback (Issue #31 / #65)
  const [liveState, setLiveState] = useState<
    'live' | 'reconnecting' | 'offline' | 'idle'
  >('reconnecting')
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>('')

  const subscriptionPolicy = useMemo(
    () =>
      resolveCompetitionLiveSubscriptionPolicy({
        stage: competition.stage,
        reveal,
        revealLines,
        revealClips,
        tab,
      }),
    [competition.stage, reveal, revealLines, revealClips, tab],
  )
  const subscriptionTablesKey = subscriptionPolicy.tables.join(',')

  // Latest clip rows, so realtime handlers can ignore heartbeat-only `updated_at` writes.
  const revealClipsRef = useRef(revealClips)
  useEffect(() => {
    revealClipsRef.current = revealClips
  }, [revealClips])

  useEffect(() => {
    const updateTimestamp = () => {
      setLastUpdatedLabel(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      )
    }

    if (subscriptionPolicy.tables.length === 0) {
      const idleTimer = setTimeout(() => {
        setLiveState('idle')
        updateTimestamp()
      }, 0)
      return () => clearTimeout(idleTimer)
    }

    const supabase = createClient()
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    const triggerRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        updateTimestamp()
        router.refresh()
      }, 200)
    }

    let channel = supabase.channel(
      `host-competition-${competition.id}-${subscriptionTablesKey}`,
    )
    for (const table of subscriptionPolicy.tables) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter:
            table === 'competitions'
              ? `id=eq.${competition.id}`
              : `competition_id=eq.${competition.id}`,
        },
        (payload: { new?: Record<string, unknown> }) => {
          if (table === 'reveal_clips') {
            const next = payload.new
            const previous = revealClipsRef.current.find(
              (c) => c.id === next?.id,
            ) as unknown as Record<string, unknown> | undefined
            if (isRevealClipHeartbeatOnlyChange(previous, next)) return
          }
          triggerRefresh()
        },
      )
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setLiveState('live')
        updateTimestamp()
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setLiveState(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline'
            : 'reconnecting',
        )
      } else if (status === 'CLOSED') {
        setLiveState('offline')
      }
    })

    const handleOffline = () => setLiveState('offline')
    const handleOnline = () => {
      setLiveState('reconnecting')
      updateTimestamp()
      router.refresh()
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    // 15-second polling fallback (only during Judging)
    const pollInterval = subscriptionPolicy.enablePollingFallback
      ? setInterval(() => {
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            updateTimestamp()
            router.refresh()
          }
        }, 15_000)
      : null

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      if (pollInterval) clearInterval(pollInterval)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      void supabase.removeChannel(channel)
    }
  }, [
    competition.id,
    router,
    subscriptionPolicy.enablePollingFallback,
    subscriptionPolicy.tables,
    subscriptionTablesKey,
  ])

  // Issue #34: Poll running AI Verdict background job until it finishes
  const [inspectedVerdictId, setInspectedVerdictId] = useState<string | null>(
    null,
  )

  const runningAiVerdictId = runningAiVerdict?.id ?? null
  const aiVerdictPollIntervalMs = resolveAiVerdictPollIntervalMs(
    subscriptionPolicy.tables,
  )

  useEffect(() => {
    if (!runningAiVerdictId) return
    let cancelled = false

    const checkVerdict = async () => {
      if (cancelled) return
      const fd = new FormData()
      fd.set('competition_id', competition.id)
      fd.set('verdict_id', runningAiVerdictId)
      try {
        const res = await refreshAiVerdictAction(fd)
        if (!cancelled && 'status' in res && res.status !== 'running') {
          router.refresh()
        }
      } catch {
        // Ignore transient network errors during background poll
      }
    }

    const timer = setInterval(() => {
      void checkVerdict()
    }, aiVerdictPollIntervalMs)
    void checkVerdict()

    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // Keyed on the verdict id, not the object: every refresh produces a new object and
    // would otherwise restart the interval and fire an extra immediate poll.
  }, [competition.id, router, runningAiVerdictId, aiVerdictPollIntervalMs])

  return {
    tab,
    competition,
    peelers,
    criteria,
    prawns,
    judges,
    scores,
    comments,
    aiVerdicts,
    aiVerdictScores,
    aiVerdictComments,
    pastWins,
    reveal,
    revealLines,
    revealClips,
    moments,
    siteOrigin,
    geminiApiKeyConfigured,
    isSetup,
    isJudging,
    isClosed,
    bannerError,
    setBannerError,
    bannerSuccess,
    setBannerSuccess,
    pendingKey,
    setPendingKey,
    isPending,
    startTransition,
    showResults,
    setShowResults,
    selectedPrawnDetailId,
    setSelectedPrawnDetailId,
    whatsAppDialogRef,
    whatsAppJudgeName,
    setWhatsAppJudgeName,
    whatsAppPhone,
    setWhatsAppPhone,
    whatsAppMessage,
    setWhatsAppMessage,
    replaceJudgeDialogRef,
    replacingJudge,
    setReplacingJudge,
    replaceName,
    setReplaceName,
    replacePhone,
    setReplacePhone,
    replaceNominatorId,
    setReplaceNominatorId,
    closeDialogRef,
    reopenDialogRef,
    deleteDialogRef,
    aiModelDialogRef,
    aiPickerMode,
    setAiPickerMode,
    aiModels,
    setAiModels,
    aiModelsLoading,
    setAiModelsLoading,
    aiModelsError,
    setAiModelsError,
    selectedAiModelId,
    setSelectedAiModelId,
    aiModelFailureWarnings,
    loadLiveAiModels,
    openAiModelPicker,
    editingCriterionId,
    setEditingCriterionId,
    editCritName,
    setEditCritName,
    editCritDesc,
    setEditCritDesc,
    editCritWeight,
    setEditCritWeight,
    router,
    uploadingPrawnId,
    setUploadingPrawnId,
    uploadingBanner,
    setUploadingBanner,
    copiedJudgeId,
    setCopiedJudgeId,
    locationNickname,
    setLocationNickname,
    locationAddress,
    setLocationAddress,
    locationPlaceId,
    setLocationPlaceId,
    locationLat,
    setLocationLat,
    locationLng,
    setLocationLng,
    addressQuery,
    setAddressQuery,
    addressSuggestions,
    setAddressSuggestions,
    addressSearchLoading,
    setAddressSearchLoading,
    addressSearchError,
    setAddressSearchError,
    placesSessionToken,
    addressDebounceRef,
    handleAddressQueryChange,
    handleSelectAddressSuggestion,
    handleClearLocationAddress,
    addingMoment,
    setAddingMoment,
    newMomentText,
    setNewMomentText,
    editingMomentId,
    setEditingMomentId,
    editMomentText,
    setEditMomentText,
    editMomentRemoveMedia,
    setEditMomentRemoveMedia,
    savingMomentEdit,
    setSavingMomentEdit,
    uploadMomentMediaFile,
    handleAddMoment,
    startEditingMoment,
    handleSaveMomentEdit,
    runningAiVerdict,
    latestAiVerdict,
    activeAiVerdict,
    activeAiScores,
    activeAiComments,
    checklist,
    results,
    prawnIds,
    criterionIds,
    championPastWinStatus,
    revealEligibility,
    peelerNameById,
    liveRevealPlan,
    revealStaleness,
    isActionPending,
    runAction,
    getInviteUrl,
    handleCopyInviteLink,
    openWhatsAppModal,
    openReplaceJudgeModal,
    handleMediaUpload,
    handleWelcomeBannerUpload,
    peelersWithPrawns,
    availablePeelersForPrawns,
    usedPrawnLabels,
    nextFreePrawnLabel,
    availableAddPrawnLabels,
    nominatedPeelerIds,
    rankingRowRefs,
    prevRowTopsRef,
    prevOrderKeyRef,
    currentOrderKey,
    liveState,
    setLiveState,
    lastUpdatedLabel,
    setLastUpdatedLabel,
    subscriptionPolicy,
    subscriptionTablesKey,
    revealClipsRef,
    inspectedVerdictId,
    setInspectedVerdictId,
    runningAiVerdictId,
    aiVerdictPollIntervalMs,
  }
}

export type HostCompetitionState = ReturnType<typeof useHostCompetitionState>
