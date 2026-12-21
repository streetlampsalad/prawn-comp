'use client'

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import { createClient } from '@/lib/supabase/client'
import {
  addCompetitionMomentAction,
  addCriterionAction,
  addJudgeAction,
  addPeelerPastWinAction,
  addPrawnAction,
  clearHostTiebreakOrderAction,
  closeCompetitionAction,
  createOrUpdateRevealAction,
  deleteCompetitionAction,
  deleteCompetitionMomentAction,
  deleteCriterionAction,
  deleteJudgeAction,
  deletePrawnAction,
  deletePrawnMediaAction,
  moveCompetitionMomentAction,
  moveCriterionAction,
  listAiJudgeModelsAction,
  recordPrawnMediaAction,
  recordWelcomeBannerAction,
  refreshAiVerdictAction,
  regenerateEntireRevealAction,
  regenerateJudgeLinkAction,
  regenerateStaleRevealPartsAction,
  removeWelcomeBannerAction,
  reopenCompetitionAction,
  reopenJudgeScorecardAction,
  replaceJudgeAction,
  revertToSetupAction,
  saveAiJudgeModelSelectionAction,
  setActiveAiVerdictAction,
  setHostTiebreakOrderAction,
  startAiVerdictAction,
  startJudgingAction,
  toggleAiJudgeCountInResultsAction,
  toggleAiJudgeEnabledAction,
  toggleDisqualifyPrawnAction,
  toggleExcludeScorecardAction,
  toggleHideCommentInRevealAction,
  updateCompetitionDetailsAction,
  updateCompetitionLocationAction,
  updateCompetitionMomentAction,
  updateCompetitionRulesAction,
  updateCriterionAction,
  updatePrawnLabelAction,
  searchLocationAutocompleteAction,
  resolveLocationPlaceDetailsAction,
} from '@/app/host/actions'
import {
  buildDefaultWhatsAppMessage,
  buildWhatsAppInviteUrl,
  calculateCompetitionResults,
  calculateJudgeTotal,
  canActivateAiVerdict,
  computeJudgeProgress,
  evaluateStartJudgingChecklist,
  formatAiVerdictDuration,
  generateAnonymousStoragePath,
  generateCompetitionMomentStoragePath,
  generateWelcomeBannerStoragePath,
  getAvailablePrawnLabels,
  resolveChampionPastWinStatus,
  resolveModelFailureWarnings,
  selectDefaultJudgeModel,
  suggestNextFreeLabel,
  type AiVerdict,
  type AiVerdictComment,
  type AiVerdictScore,
  type Competition,
  type CompetitionMoment,
  type CompetitionMomentMediaKind,
  type Criterion,
  type Judge,
  type JudgeCapableModel,
  type Peeler,
  type PeelerPastWin,
  type PlaceAutocompleteSuggestion,
  type Prawn,
  type PrawnCommentRecord,
  type ScoreRecord,
} from '@/lib/competition/domain'
import {
  buildRevealPlan,
  canCreateReveal,
  evaluateRevealStaleness,
  isRevealClipHeartbeatOnlyChange,
  resolveAiVerdictPollIntervalMs,
  resolveCompetitionLiveSubscriptionPolicy,
  type RevealClipRecord,
  type RevealLineRecord,
  type RevealRecord,
} from '@/lib/competition/reveal'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'
import type { HostTab } from '@/lib/competition/host-tabs'

const MAX_VIDEO_BYTES = 50 * 1024 * 1024 // 50 MB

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
        0.85
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not decode image file.'))
    }
    img.src = objectUrl
  })
}

function handleBackdropClose(
  event: React.MouseEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement | null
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

export function CompetitionDetailClient({
  tab,
  competition,
  peelers,
  criteria,
  prawns,
  judges,
  scores,
  comments,
  aiVerdicts = [],
  aiVerdictScores = [],
  aiVerdictComments = [],
  pastWins = [],
  reveal = null,
  revealLines = [],
  revealClips = [],
  moments = [],
  siteOrigin,
  geminiApiKeyConfigured = false,
}: {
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
}) {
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
    competition.ai_last_model_id ?? ''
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
          competition.ai_last_model_id
        )
        setSelectedAiModelId(defaultId)
      }
    } catch (err) {
      setAiModels([])
      setAiModelsError(
        err instanceof Error ? err.message : 'Could not load Gemini models.'
      )
    } finally {
      setAiModelsLoading(false)
    }
  }

  function openAiModelPicker(
    mode: 'save_only' | 'start_judging' | 'start_verdict' = 'save_only'
  ) {
    setAiPickerMode(mode)
    aiModelDialogRef.current?.showModal()
    void loadLiveAiModels()
  }

  // Criterion edit state
  const [editingCriterionId, setEditingCriterionId] = useState<string | null>(
    null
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
    competition.location_nickname ?? ''
  )
  const [locationAddress, setLocationAddress] = useState<string>(
    competition.location_address ?? ''
  )
  const [locationPlaceId, setLocationPlaceId] = useState<string | null>(
    competition.location_place_id ?? null
  )
  const [locationLat, setLocationLat] = useState<number | null>(
    competition.location_lat ?? null
  )
  const [locationLng, setLocationLng] = useState<number | null>(
    competition.location_lng ?? null
  )
  const [addressQuery, setAddressQuery] = useState<string>('')
  const [addressSuggestions, setAddressSuggestions] = useState<
    PlaceAutocompleteSuggestion[]
  >([])
  const [addressSearchLoading, setAddressSearchLoading] = useState(false)
  const [addressSearchError, setAddressSearchError] = useState<string | null>(
    null
  )
  const [placesSessionToken] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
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
          err instanceof Error ? err.message : 'Could not search addresses.'
        )
      } finally {
        setAddressSearchLoading(false)
      }
    }, 280)
  }

  async function handleSelectAddressSuggestion(
    suggestion: PlaceAutocompleteSuggestion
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
        err instanceof Error ? err.message : 'Could not resolve place details.'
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
    file: File
  ): Promise<{
    mediaPath: string
    mediaKind: CompetitionMomentMediaKind
    mimeType: string
  }> {
    const isVideo = file.type.startsWith('video/')
    const isPhoto = file.type.startsWith('image/')
    if (!isVideo && !isPhoto) {
      throw new Error(
        `Unsupported file type (${file.type || 'unknown'}). Please upload a photo or video.`
      )
    }
    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1)
      throw new Error(
        `Video "${file.name}" is ${mb} MB, which exceeds the 50 MB video limit.`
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
      'moment_file'
    ) as HTMLInputElement | null
    const file = fileInput?.files?.[0] ?? null
    const trimmedText = newMomentText.trim()

    if (!trimmedText && !file) {
      setBannerError(
        'Each Moment needs a description, a photo/video, or both.'
      )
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
    moment: CompetitionMoment
  ) {
    e.preventDefault()
    if (savingMomentEdit) return
    setBannerError(null)
    setBannerSuccess(null)

    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'edit_moment_file'
    ) as HTMLInputElement | null
    const file = fileInput?.files?.[0] ?? null
    const trimmedText = editMomentText.trim()

    const willHaveMedia = Boolean(
      file || (moment.media_path && !editMomentRemoveMedia)
    )
    if (!trimmedText && !willHaveMedia) {
      setBannerError(
        'Each Moment needs a description, a photo/video, or both.'
      )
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
        v.id === competition.active_ai_verdict_id && v.status === 'succeeded'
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
  const liveRevealPlan = buildRevealPlan({
    competition: {
      id: competition.id,
      name: competition.name,
      year: competition.year,
      welcomeBannerUrl: competition.welcome_banner_url ?? null,
      aiJudgeCountInResults: Boolean(competition.ai_judge_count_in_results),
    },
    results,
    prawns: prawns.map((p) => ({
      id: p.id,
      label: p.label,
      peeler_id: p.peeler_id,
      peeler_name: p.peeler_name ?? peelerNameById.get(p.peeler_id) ?? 'Peeler',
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
          ? peelerNameById.get(j.nominator_peeler_id) ?? null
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
    referencePrawns: deriveReferencePrawns({ excludeYear: competition.year }),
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

  const revealStaleness = evaluateRevealStaleness({
    plan: liveRevealPlan,
    reveal,
    revealLines,
    revealClips,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
  })

  function isActionPending(key: string): boolean {
    return isPending && pendingKey === key
  }

  function runAction(
    key: string,
    fn: () => Promise<{ ok: boolean; error?: string }>,
    successMsg?: string,
    onSuccess?: () => void
  ) {
    if (isPending) return
    setBannerError(null)
    setBannerSuccess(null)
    setPendingKey(key)
    startTransition(async () => {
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
      })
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
    prawnId: string
  ) {
    e.preventDefault()
    if (uploadingPrawnId) return
    setBannerError(null)
    setBannerSuccess(null)
    const form = e.currentTarget
    const fileInput = form.elements.namedItem('files') as HTMLInputElement | null
    const captionInput = form.elements.namedItem(
      'caption'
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
          `Unsupported file type (${file.type || 'unknown'}). Please upload photos or videos only.`
        )
        return
      }
      if (isVideo && file.size > MAX_VIDEO_BYTES) {
        const mb = (file.size / (1024 * 1024)).toFixed(1)
        setBannerError(
          `Video "${file.name}" is ${mb} MB, which exceeds the 50 MB video limit. Please trim or compress the clip and try again.`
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
      setBannerSuccess('Media uploaded with metadata stripped and filename anonymised.')
      router.refresh()
    } catch (err) {
      setBannerError((err as Error).message)
    } finally {
      setUploadingPrawnId(null)
    }
  }

  async function handleWelcomeBannerUpload(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault()
    if (uploadingBanner) return
    setBannerError(null)
    setBannerSuccess(null)

    const form = e.currentTarget
    const fileInput = form.elements.namedItem(
      'banner_file'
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
        'Welcome Banner uploaded with metadata stripped and filename anonymised.'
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
    (pe) => !peelersWithPrawns.has(pe.id)
  )
  const usedPrawnLabels = prawns.map((p) => p.label)
  const nextFreePrawnLabel = suggestNextFreeLabel(usedPrawnLabels)
  const availableAddPrawnLabels = getAvailablePrawnLabels(usedPrawnLabels)

  const nominatedPeelerIds = new Set(
    judges.map((j) => j.nominator_peeler_id).filter(Boolean) as string[]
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
              }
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
      }),
    [competition.stage, reveal, revealLines, revealClips]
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
        })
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
      `host-competition-${competition.id}-${subscriptionTablesKey}`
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
              (c) => c.id === next?.id
            ) as unknown as Record<string, unknown> | undefined
            if (isRevealClipHeartbeatOnlyChange(previous, next)) return
          }
          triggerRefresh()
        }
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
            : 'reconnecting'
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
    null
  )

  const runningAiVerdictId = runningAiVerdict?.id ?? null
  const aiVerdictPollIntervalMs = resolveAiVerdictPollIntervalMs(
    subscriptionPolicy.tables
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              liveState === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : liveState === 'reconnecting'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                liveState === 'live'
                  ? 'animate-pulse bg-emerald-500 motion-reduce:animate-none'
                  : liveState === 'reconnecting'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
              }`}
            />
            <span>
              {liveState === 'live'
                ? subscriptionPolicy.subscribeRevealProgress
                  ? 'Reveal Generating'
                  : 'Live'
                : liveState === 'idle'
                  ? isClosed
                    ? 'Final'
                    : 'Setup'
                  : liveState === 'reconnecting'
                    ? 'Reconnecting…'
                    : 'Offline'}
            </span>
            {lastUpdatedLabel ? (
              <span className="font-normal text-slate-500">
                · Updated {lastUpdatedLabel}
              </span>
            ) : null}
          </span>
        </div>
      </div>

      {bannerError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          ❌ {bannerError}
        </div>
      ) : null}

      {bannerSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          ✓ {bannerSuccess}
        </div>
      ) : null}

      {tab === 'setup' ? (
      <>
      {/* 1. Competition Header & Stage Controls (Issues #4, #8, #15) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            fd.set('competition_id', competition.id)
            runAction(
              'save-details',
              () => updateCompetitionDetailsAction(fd),
              'Competition details saved.'
            )
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="edit-comp-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Competition Name *
              </label>
              <input
                id="edit-comp-name"
                name="name"
                type="text"
                required
                defaultValue={competition.name}
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="edit-comp-year"
                className="block text-xs font-semibold text-slate-700"
              >
                Year *
              </label>
              <input
                id="edit-comp-year"
                name="year"
                type="number"
                required
                defaultValue={competition.year}
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1">
              <label
                htmlFor="edit-comp-deadline"
                className="block text-xs font-semibold text-slate-700"
              >
                Advisory Deadline (shown to Judges, never auto-closes)
              </label>
              <input
                id="edit-comp-deadline"
                name="deadline"
                type="datetime-local"
                defaultValue={
                  competition.deadline
                    ? new Date(
                        new Date(competition.deadline).getTime() -
                          new Date(competition.deadline).getTimezoneOffset() *
                            60000
                      )
                        .toISOString()
                        .slice(0, 16)
                    : ''
                }
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
            <PendingButton
              type="submit"
              pending={isActionPending('save-details')}
              disabled={isPending}
              pendingLabel="Saving…"
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Save Details
            </PendingButton>
          </div>
        </form>

        {/* Optional Location (Issue #71 — editable in any stage; never flags Reveal out of date) */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                📍 Location (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Only the <strong>Nickname</strong> is ever shown on screen or spoken by the announcer. The address and coordinates are kept private to look up competition-day weather and local context for the Reveal.
              </p>
            </div>
            {(locationNickname || locationAddress || locationPlaceId) ? (
              <PendingButton
                type="button"
                pending={isActionPending('clear-location')}
                disabled={isPending}
                pendingLabel="Clearing…"
                onClick={() => {
                  runAction(
                    'clear-location',
                    async () => {
                      const res = await updateCompetitionLocationAction({
                        competitionId: competition.id,
                        nickname: null,
                        address: null,
                        placeId: null,
                        lat: null,
                        lng: null,
                      })
                      if ('ok' in res && res.ok) {
                        setLocationNickname('')
                        handleClearLocationAddress()
                      }
                      return res
                    },
                    'Competition Location cleared.'
                  )
                }}
                className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Clear Location
              </PendingButton>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              runAction(
                'save-location',
                () =>
                  updateCompetitionLocationAction({
                    competitionId: competition.id,
                    nickname: locationNickname,
                    address: locationAddress,
                    placeId: locationPlaceId,
                    lat: locationLat,
                    lng: locationLng,
                  }),
                'Competition Location saved.'
              )
            }}
            className="mt-3 space-y-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-comp-location-nickname"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Location Nickname (spoken &amp; shown in Reveal)
                </label>
                <input
                  id="edit-comp-location-nickname"
                  type="text"
                  value={locationNickname}
                  onChange={(e) => setLocationNickname(e.target.value)}
                  placeholder="e.g. Nan's backyard"
                  className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div className="relative">
                <label
                  htmlFor="edit-comp-location-search"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Search Address (Google Places — private, never spoken)
                </label>
                <input
                  id="edit-comp-location-search"
                  type="text"
                  value={addressQuery}
                  onChange={(e) => handleAddressQueryChange(e.target.value)}
                  placeholder="Type an address or suburb to search…"
                  autoComplete="off"
                  className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                {addressSearchLoading ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Searching Google Places…
                  </p>
                ) : null}
                {addressSearchError ? (
                  <p className="mt-1 text-[11px] text-rose-700">
                    {addressSearchError}
                  </p>
                ) : null}
                {addressSuggestions.length > 0 ? (
                  <ul
                    role="listbox"
                    aria-label="Address suggestions"
                    className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                  >
                    {addressSuggestions.map((s) => (
                      <li key={s.placeId}>
                        <button
                          type="button"
                          onClick={() => void handleSelectAddressSuggestion(s)}
                          className="block w-full px-3 py-2 text-left text-xs hover:bg-amber-50"
                        >
                          <span className="block font-semibold text-slate-900">
                            {s.primaryText}
                          </span>
                          {s.secondaryText ? (
                            <span className="block text-[11px] text-slate-500">
                              {s.secondaryText}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600">
                {locationAddress ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800">
                      <span className="font-semibold">Selected Address:</span>{' '}
                      {locationAddress}
                      {locationLat !== null && locationLng !== null ? (
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          ({locationLat.toFixed(4)}, {locationLng.toFixed(4)})
                        </span>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearLocationAddress}
                      className="text-xs font-medium text-rose-700 hover:underline"
                    >
                      Remove address
                    </button>
                  </div>
                ) : (
                  <span className="text-slate-500">
                    No street address selected (you can still save a nickname on its own).
                  </span>
                )}
              </div>

              <PendingButton
                type="submit"
                pending={isActionPending('save-location')}
                disabled={isPending}
                pendingLabel="Saving…"
                className="shrink-0 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Save Location
              </PendingButton>
            </div>
          </form>
        </div>

        {/* Optional Welcome Banner (Issue #27 — editable in every stage) */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Welcome Banner (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Shown at the top of the Judge welcome screen. Automatically shrunk, stripped of metadata, and served via a private expiring link. Editable in any stage.
              </p>
            </div>
            {competition.welcome_banner_path ? (
              <PendingButton
                type="button"
                pending={isActionPending('remove-banner')}
                disabled={isPending || uploadingBanner}
                pendingLabel="Removing…"
                onClick={() => {
                  const fd = new FormData()
                  fd.set('competition_id', competition.id)
                  runAction(
                    'remove-banner',
                    () => removeWelcomeBannerAction(fd),
                    'Welcome Banner removed.'
                  )
                }}
                className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Remove Banner
              </PendingButton>
            ) : null}
          </div>

          {competition.welcome_banner_url ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-amber-200/80 bg-slate-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={competition.welcome_banner_url}
                alt={`${competition.name} Welcome Banner`}
                className="mx-auto block h-auto max-h-96 w-full object-contain"
              />
            </div>
          ) : null}

          <form
            onSubmit={handleWelcomeBannerUpload}
            className="mt-3 flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
          >
            <input
              type="file"
              name="banner_file"
              accept="image/*"
              required
              aria-label="Upload Welcome Banner image"
              className="min-w-0 flex-1 text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
            />
            <PendingButton
              type="submit"
              pending={uploadingBanner}
              disabled={uploadingBanner || isPending}
              pendingLabel="Uploading…"
              className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {competition.welcome_banner_path
                ? 'Replace Banner'
                : 'Upload Banner'}
            </PendingButton>
          </form>
        </div>
      </section>
      </>
      ) : null}

      {(isSetup ? tab === 'setup' : tab === 'results') ? (
      <>
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        {/* 🤖 AI Judge Switch & Panel (Issues #32, #33, #34, #35 — editable during Setup or Judging) */}
        <div>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  🤖 AI Judge (&ldquo;Judge Robo-Prawn&rdquo;)
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    competition.ai_judge_enabled
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {competition.ai_judge_enabled ? 'Enabled' : 'Off'}
                </span>
                {runningAiVerdict ? (
                  <span
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 animate-pulse rounded-full bg-amber-500 motion-reduce:animate-none"
                    />
                    Judging…
                  </span>
                ) : activeAiVerdict ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                    Done ✓
                  </span>
                ) : latestAiVerdict?.status === 'failed' ? (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                    Failed
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Let Judge Robo-Prawn score every Prawn blind from Prawn Labels, photos, videos, Criteria, and Rules.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
                {competition.ai_last_model_id ? (
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                    Model: <code>{competition.ai_last_model_id}</code>
                  </span>
                ) : null}
                <a
                  href="https://aistudio.google.com/usage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-amber-800 hover:underline"
                >
                  Check usage &amp; limits ↗
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isJudging &&
              (competition.ai_judge_enabled || aiVerdicts.length > 0) ? (
                <button
                  type="button"
                  disabled={
                    !geminiApiKeyConfigured ||
                    isClosed ||
                    isPending ||
                    Boolean(runningAiVerdict)
                  }
                  onClick={() => openAiModelPicker('start_verdict')}
                  className="rounded-xl border border-amber-400 bg-amber-100/80 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200/80 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Re-judge…
                </button>
              ) : null}

              <button
                type="button"
                disabled={
                  !geminiApiKeyConfigured ||
                  isClosed ||
                  isPending ||
                  Boolean(runningAiVerdict)
                }
                onClick={() => openAiModelPicker('save_only')}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Choose Gemini Model…
              </button>

              <PendingButton
                type="button"
                role="switch"
                aria-checked={Boolean(competition.ai_judge_enabled)}
                pending={
                  isActionPending('toggle-ai-judge') ||
                  isActionPending('start-ai-verdict')
                }
                disabled={
                  !geminiApiKeyConfigured ||
                  isClosed ||
                  isPending ||
                  Boolean(runningAiVerdict)
                }
                pendingLabel={
                  competition.ai_judge_enabled ? 'Turning off…' : 'Turning on…'
                }
                onClick={() => {
                  // Issue #34: If turning AI Judge ON during Judging, open the live model picker to start the AI Verdict immediately.
                  if (!competition.ai_judge_enabled && isJudging) {
                    openAiModelPicker('start_verdict')
                    return
                  }
                  const fd = new FormData()
                  fd.set('competition_id', competition.id)
                  fd.set(
                    'enabled',
                    competition.ai_judge_enabled ? 'false' : 'true'
                  )
                  runAction(
                    'toggle-ai-judge',
                    () => toggleAiJudgeEnabledAction(fd),
                    competition.ai_judge_enabled
                      ? '🤖 AI Judge turned off.'
                      : '🤖 AI Judge enabled!'
                  )
                }}
                className={`shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  competition.ai_judge_enabled
                    ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                {competition.ai_judge_enabled
                  ? 'Turn Off AI Judge'
                  : 'Turn On AI Judge'}
              </PendingButton>
            </div>
          </div>

          {!geminiApiKeyConfigured ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
              ⚠️ <strong>No Gemini API key configured:</strong> Add{' '}
              <code>GEMINI_API_KEY</code> to <code>.env.local</code> or your Vercel project environment variables to enable Judge Robo-Prawn.
            </p>
          ) : null}

          {/* Dedicated 🤖 AI Judge ("Judge Robo-Prawn") Panel (Issues #34, #35) */}
          {(competition.ai_judge_enabled || aiVerdicts.length > 0) &&
          !isSetup ? (
            <div className="mt-3 space-y-4 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
              {runningAiVerdict ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
                >
                  <div className="flex items-center gap-2 font-bold">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-600 motion-reduce:animate-none"
                    />
                    <span>
                      🤖 Judge Robo-Prawn is Judging… (
                      <code>{runningAiVerdict.model_id}</code>)
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Inspecting blind Prawn Labels, photos, videos, Criteria, and Rules in the background. You can safely close this tab and come back anytime.
                  </p>
                </div>
              ) : null}

              {latestAiVerdict?.status === 'failed' && !runningAiVerdict ? (
                <div
                  role="alert"
                  className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900"
                >
                  <div>
                    <p className="font-bold">
                      ❌ AI Verdict failed ({latestAiVerdict.model_id})
                    </p>
                    <p className="mt-0.5 text-rose-800">
                      {latestAiVerdict.error_message ||
                        'Gemini could not complete this verdict.'}
                    </p>
                    {activeAiVerdict ? (
                      <p className="mt-1 font-medium text-emerald-900">
                        ✓ Your earlier Active AI Verdict (
                        <code>{activeAiVerdict.model_id}</code>) is still intact below.
                      </p>
                    ) : null}
                  </div>
                  {isJudging ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <PendingButton
                        type="button"
                        pending={isActionPending('retry-ai-verdict')}
                        disabled={isPending}
                        pendingLabel="Retrying…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('model_id', latestAiVerdict.model_id)
                          runAction(
                            'retry-ai-verdict',
                            () => startAiVerdictAction(fd),
                            `🤖 Retrying AI Verdict with ${latestAiVerdict.model_id}…`
                          )
                        }}
                        className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                      >
                        Retry ({latestAiVerdict.model_id})
                      </PendingButton>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => openAiModelPicker('start_verdict')}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-60"
                      >
                        Pick another model…
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {activeAiVerdict ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Active AI Verdict (Read-Only)
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                        Done ✓
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {activeAiVerdict.model_id}
                      </span>
                      {activeAiVerdict.top_pick_prawn_id ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                          ★ AI Top Pick: Prawn{' '}
                          {prawns.find(
                            (p) => p.id === activeAiVerdict.top_pick_prawn_id
                          )?.label ?? '?'}
                        </span>
                      ) : null}
                    </div>

                    {/* Issue #36: "Count in results" switch (off by default, changeable only during Judging) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-slate-600">
                        {competition.ai_judge_count_in_results
                          ? 'Counted in results ✓'
                          : 'Not counted in results'}
                      </span>
                      <PendingButton
                        type="button"
                        role="switch"
                        aria-checked={Boolean(
                          competition.ai_judge_count_in_results
                        )}
                        pending={isActionPending('toggle-ai-count-in-results')}
                        disabled={!isJudging || isPending}
                        pendingLabel="Updating…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set(
                            'count_in_results',
                            competition.ai_judge_count_in_results
                              ? 'false'
                              : 'true'
                          )
                          runAction(
                            'toggle-ai-count-in-results',
                            () => toggleAiJudgeCountInResultsAction(fd),
                            competition.ai_judge_count_in_results
                              ? '🤖 AI Judge removed from counted results.'
                              : '🤖 AI Judge is now counted in results!'
                          )
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          competition.ai_judge_count_in_results
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        Count in results:{' '}
                        {competition.ai_judge_count_in_results ? 'ON' : 'OFF'}
                      </PendingButton>
                    </div>
                  </div>

                  {activeAiVerdict.overall_commentary ? (
                    <p className="rounded-xl border border-amber-200/70 bg-white p-3 text-xs italic text-slate-700">
                      &ldquo;{activeAiVerdict.overall_commentary}&rdquo;
                    </p>
                  ) : null}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {prawns.map((prawn) => {
                      const prawnAiScores = activeAiScores.filter(
                        (s) => s.prawn_id === prawn.id
                      )
                      const prawnAiComment =
                        activeAiComments.find((c) => c.prawn_id === prawn.id)
                          ?.comment ?? ''
                      const aiJudgeTotal = calculateJudgeTotal(
                        prawnAiScores.map((s) => ({
                          criterion_id: s.criterion_id,
                          value: s.value,
                        })),
                        criteria.map((c) => ({
                          id: c.id,
                          weight: Number(c.weight),
                        }))
                      )
                      const isAiTopPick =
                        activeAiVerdict.top_pick_prawn_id === prawn.id

                      return (
                        <div
                          key={prawn.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900">
                                Prawn {prawn.label}
                              </span>
                              {isAiTopPick ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                                  ★ Top Pick
                                </span>
                              ) : null}
                            </div>
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-900">
                              AI Total:{' '}
                              {aiJudgeTotal !== null
                                ? aiJudgeTotal.toFixed(0)
                                : '—'}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {criteria.map((crit) => {
                              const sc = prawnAiScores.find(
                                (s) => s.criterion_id === crit.id
                              )
                              return (
                                <span
                                  key={crit.id}
                                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800"
                                >
                                  {crit.name}:{' '}
                                  <strong>{sc ? sc.value : '—'}</strong>/10
                                </span>
                              )
                            })}
                          </div>
                          {prawnAiComment ? (
                            <p className="mt-2 italic text-slate-600">
                              &ldquo;{prawnAiComment}&rdquo;
                            </p>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : !runningAiVerdict && latestAiVerdict?.status !== 'failed' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>No AI Verdict has been generated yet.</span>
                  {isJudging && geminiApiKeyConfigured ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => openAiModelPicker('start_verdict')}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      Start AI Verdict…
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Issue #35: AI Verdict History (read-only list of every verdict with model, start time, tokens, duration, status, inspect toggle, and Use this verdict) */}
              {aiVerdicts.length > 0 ? (
                <div className="border-t border-amber-200/80 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-900">
                      AI Verdict History ({aiVerdicts.length})
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Every AI Verdict is preserved read-only.
                    </span>
                  </div>

                  <ul className="mt-2 space-y-2">
                    {aiVerdicts.map((verdict) => {
                      const isThisActive = activeAiVerdict?.id === verdict.id
                      const isInspected = inspectedVerdictId === verdict.id
                      const canActivate = canActivateAiVerdict({
                        stage: competition.stage,
                        verdictStatus: verdict.status,
                        isAlreadyActive: isThisActive,
                      }).allowed
                      const durationLabel = formatAiVerdictDuration(
                        verdict.started_at,
                        verdict.finished_at
                      )
                      const verdictScoresList = aiVerdictScores.filter(
                        (s) => s.verdict_id === verdict.id
                      )
                      const verdictCommentsList = aiVerdictComments.filter(
                        (c) => c.verdict_id === verdict.id
                      )

                      return (
                        <li
                          key={verdict.id}
                          className={`rounded-xl border p-3 text-xs ${
                            isThisActive
                              ? 'border-emerald-300 bg-white ring-1 ring-emerald-200'
                              : 'border-slate-200 bg-white/90'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                {verdict.model_id}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  verdict.status === 'succeeded'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : verdict.status === 'running'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {verdict.status === 'succeeded'
                                  ? 'Succeeded'
                                  : verdict.status === 'running'
                                    ? 'Running…'
                                    : 'Failed'}
                              </span>
                              {isThisActive ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                                  Active Verdict
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {canActivate ? (
                                <PendingButton
                                  type="button"
                                  pending={isActionPending(
                                    `use-ai-verdict:${verdict.id}`
                                  )}
                                  disabled={
                                    isPending || Boolean(runningAiVerdict)
                                  }
                                  pendingLabel="Switching…"
                                  onClick={() => {
                                    const fd = new FormData()
                                    fd.set('competition_id', competition.id)
                                    fd.set('verdict_id', verdict.id)
                                    runAction(
                                      `use-ai-verdict:${verdict.id}`,
                                      () => setActiveAiVerdictAction(fd),
                                      `🤖 Switched Active AI Verdict to ${verdict.model_id}.`
                                    )
                                  }}
                                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  Use this verdict
                                </PendingButton>
                              ) : null}

                              <button
                                type="button"
                                onClick={() =>
                                  setInspectedVerdictId((prev) =>
                                    prev === verdict.id ? null : verdict.id
                                  )
                                }
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {isInspected ? 'Hide ▴' : 'Open ▾'}
                              </button>
                            </div>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span>
                              Started:{' '}
                              {new Date(verdict.started_at).toLocaleString([], {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </span>
                            <span>Duration: {durationLabel}</span>
                            <span>
                              Tokens:{' '}
                              {verdict.tokens_used !== null
                                ? verdict.tokens_used.toLocaleString()
                                : '—'}
                            </span>
                          </div>

                          {isInspected ? (
                            <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                              {verdict.status === 'failed' ? (
                                <p className="rounded-lg bg-rose-50 p-2 text-rose-800">
                                  {verdict.error_message ||
                                    'Gemini could not complete this verdict.'}
                                </p>
                              ) : verdict.status === 'running' ? (
                                <p className="text-slate-600">
                                  Still running in the background…
                                </p>
                              ) : (
                                <>
                                  {verdict.top_pick_prawn_id ? (
                                    <p className="font-semibold text-amber-900">
                                      ★ Top Pick: Prawn{' '}
                                      {prawns.find(
                                        (p) =>
                                          p.id === verdict.top_pick_prawn_id
                                      )?.label ?? '?'}
                                    </p>
                                  ) : null}
                                  {verdict.overall_commentary ? (
                                    <p className="italic text-slate-700">
                                      &ldquo;{verdict.overall_commentary}&rdquo;
                                    </p>
                                  ) : null}
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {prawns.map((prawn) => {
                                      const pScores = verdictScoresList.filter(
                                        (s) => s.prawn_id === prawn.id
                                      )
                                      const pComment =
                                        verdictCommentsList.find(
                                          (c) => c.prawn_id === prawn.id
                                        )?.comment ?? ''
                                      const pTotal = calculateJudgeTotal(
                                        pScores.map((s) => ({
                                          criterion_id: s.criterion_id,
                                          value: s.value,
                                        })),
                                        criteria.map((c) => ({
                                          id: c.id,
                                          weight: Number(c.weight),
                                        }))
                                      )
                                      return (
                                        <div
                                          key={prawn.id}
                                          className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5"
                                        >
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold text-slate-900">
                                              Prawn {prawn.label}
                                            </span>
                                            <span className="font-bold text-amber-900">
                                              Total:{' '}
                                              {pTotal !== null
                                                ? pTotal.toFixed(0)
                                                : '—'}
                                            </span>
                                          </div>
                                          <div className="mt-1 flex flex-wrap gap-1">
                                            {criteria.map((crit) => {
                                              const sc = pScores.find(
                                                (s) =>
                                                  s.criterion_id === crit.id
                                              )
                                              return (
                                                <span
                                                  key={crit.id}
                                                  className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-700"
                                                >
                                                  {crit.name}:{' '}
                                                  <strong>
                                                    {sc ? sc.value : '—'}
                                                  </strong>
                                                  /10
                                                </span>
                                              )
                                            })}
                                          </div>
                                          {pComment ? (
                                            <p className="mt-1 italic text-slate-600">
                                              &ldquo;{pComment}&rdquo;
                                            </p>
                                          ) : null}
                                        </div>
                                      )
                                    })}
                                  </div>
                                </>
                              )}
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

        {/* Stage Transition Banner */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div>
          {isSetup ? (
            <div className="space-y-3">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Ready to Start Judging?
                  </h2>
                  <p className="text-xs text-slate-600">
                    Starting locks Prawns, Prawn Labels, Media, Criteria, Weights, and Rules, and activates Judge Invite Links.
                  </p>
                </div>
                <PendingButton
                  type="button"
                  pending={isActionPending('start-judging')}
                  disabled={!checklist.ready || isPending}
                  pendingLabel="Starting…"
                  onClick={() => {
                    if (
                      competition.ai_judge_enabled &&
                      geminiApiKeyConfigured
                    ) {
                      openAiModelPicker('start_judging')
                      return
                    }
                    const fd = new FormData()
                    fd.set('competition_id', competition.id)
                    runAction(
                      'start-judging',
                      () => startJudgingAction(fd),
                      'Judging started! Judge Invite Links are now active.'
                    )
                  }}
                  className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Start Judging
                </PendingButton>
              </div>

              {!checklist.ready ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                  <p className="font-semibold">
                    Complete these items before starting Judging:
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    {checklist.unmetReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs font-medium text-emerald-700">
                  ✓ All preconditions met. Every Prawn has a unique Label and every Peeler has a Nominated Judge.
                </p>
              )}
            </div>
          ) : isJudging ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-emerald-900">
                  Judging is Live
                </p>
                <p className="text-xs text-slate-600">
                  Prawns, Media, Criteria, Weights, and Rules are locked.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {scores.length === 0 ? (
                  <PendingButton
                    type="button"
                    pending={isActionPending('revert-setup')}
                    disabled={isPending}
                    pendingLabel="Moving…"
                    onClick={() => {
                      const fd = new FormData()
                      fd.set('competition_id', competition.id)
                      runAction(
                        'revert-setup',
                        () => revertToSetupAction(fd),
                        'Competition moved back to Setup.'
                      )
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Move Back to Setup
                  </PendingButton>
                ) : null}

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => closeDialogRef.current?.showModal()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  Close Competition…
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Competition is Closed
                </p>
                <p className="text-xs text-slate-600">
                  Scoring has ended and the Ranking below is final.
                </p>
              </div>
              <button
                type="button"
                disabled={isPending}
                onClick={() => reopenDialogRef.current?.showModal()}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Reopen to Judging…
              </button>
            </div>
          )}
        </div>
      </section>
      </>
      ) : null}

      {tab === 'results' && isSetup ? (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Ranking &amp; Results
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Results appear here once Judging starts. Finish the{' '}
            <Link
              href={`/host/competitions/${competition.id}/setup`}
              className="font-semibold text-amber-800 underline"
            >
              Setup
            </Link>{' '}
            checklist, then start Judging.
          </p>
        </section>
      ) : null}

      {/* 2. Results & Ranking Section (Issues #13, #16, #17) */}
      {tab === 'results' && !isSetup ? (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Ranking &amp; Results
              </h2>
              <p className="text-xs text-slate-600">
                Computed from {results.countedJudges.length} submitted, non-excluded Scorecard
                {results.countedJudges.length === 1 ? '' : 's'}. Drafts are ignored.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowResults((prev) => !prev)}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              {showResults ? 'Hide Results' : 'Show Results'}
            </button>
          </div>

          {!showResults ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
              Live Ranking is hidden so you don&apos;t accidentally spoil the results. Tap{' '}
              <strong>Show Results</strong> above to reveal the table.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Notes on overrides & AI Judge (Issues #16, #17, #18, #36) */}
              <div className="space-y-1.5 text-xs text-slate-600">
                {competition.ai_judge_count_in_results && activeAiVerdict ? (
                  <p className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-900">
                    <strong>🤖 AI Judge Counted:</strong> Judge Robo-Prawn (
                    <code>{activeAiVerdict.model_id}</code>) is counted as 1 Scorecard in Final Scores and Top Pick tie-breaks.
                  </p>
                ) : null}
                {results.countedJudges.some((j) => j.enteredByHost) ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-900">
                    <strong>Note (Entered by Host):</strong>{' '}
                    {results.countedJudges
                      .filter((j) => j.enteredByHost)
                      .map((j) => j.name)
                      .join(', ')}
                  </p>
                ) : null}
                {results.excludedJudges.length > 0 ? (
                  <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-rose-900">
                    <strong>Note (Excluded Scorecards):</strong>{' '}
                    {results.excludedJudges.map((j) => j.name).join(', ')} (left out of Final Scores and Top Pick counts)
                  </p>
                ) : null}
                {results.disqualifiedPrawns.length > 0 ? (
                  <p className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-800">
                    <strong>Note (Disqualified Prawns):</strong>{' '}
                    {results.disqualifiedPrawns
                      .map((p) => `Prawn ${p.label} (${p.peelerName})`)
                      .join(', ')}
                  </p>
                ) : null}
              </div>

              {/* Issue #56: Host Tie-break controls for Shared Places */}
              {results.tieGroups.length > 0 ? (
                <div className="space-y-2.5 rounded-xl border border-amber-300/80 bg-amber-50/60 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-amber-950">
                        ⚖️ Host Tie-break ({results.hasUnsettledSharedPlace ? 'Action needed before Reveal' : 'All ties settled'})
                      </h3>
                      <p className="text-[11px] text-amber-900/80">
                        {isClosed
                          ? 'Prawns tied on both Final Score and Top Picks share a place until you set their Host Tie-break order (e.g. coin toss or peel-off).'
                          : 'Close the Competition to set a Host Tie-break order for any Shared Place.'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {results.tieGroups.map((group) => {
                      const groupPrawnIds = group.rows.map((r) => r.prawnId)
                      const groupKey = `tiebreak-${group.startPlace}`
                      return (
                        <div
                          key={groupKey}
                          className="rounded-lg border border-amber-200 bg-white p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">
                                Places {group.startPlace}–{group.endPlace}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  group.settled
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {group.settled ? 'Settled by Host Tie-break' : 'Unsettled Shared Place'}
                              </span>
                            </div>

                            {isClosed ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!group.settled ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(
                                        `${groupKey}-confirm`,
                                        () =>
                                          setHostTiebreakOrderAction({
                                            competitionId: competition.id,
                                            orderedPrawnIds: groupPrawnIds,
                                          }),
                                        'Host Tie-break order saved.'
                                      )
                                    }
                                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                                  >
                                    {isActionPending(`${groupKey}-confirm`)
                                      ? 'Saving…'
                                      : 'Confirm This Order'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(
                                        `${groupKey}-clear`,
                                        () =>
                                          clearHostTiebreakOrderAction({
                                            competitionId: competition.id,
                                            prawnIds: groupPrawnIds,
                                          }),
                                        'Host Tie-break cleared.'
                                      )
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {isActionPending(`${groupKey}-clear`)
                                      ? 'Clearing…'
                                      : 'Clear Tie-break'}
                                  </button>
                                )}
                              </div>
                            ) : null}
                          </div>

                          <div className="mt-2 space-y-1.5">
                            {group.rows.map((r, idxInGroup) => {
                              const targetPlace = group.startPlace + idxInGroup
                              return (
                                <div
                                  key={r.prawnId}
                                  className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex h-5 w-6 items-center justify-center rounded-md bg-amber-100 text-[11px] font-bold text-amber-950">
                                      {group.settled ? `#${targetPlace}` : `=${group.startPlace}`}
                                    </span>
                                    <span className="font-semibold text-slate-900">
                                      Prawn {r.label}
                                    </span>
                                    <span className="text-emerald-900">
                                      ({r.peelerName})
                                    </span>
                                  </div>

                                  {isClosed ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isPending || idxInGroup === 0}
                                        onClick={() => {
                                          const nextOrder = [...groupPrawnIds]
                                          const swap = nextOrder[idxInGroup - 1]
                                          nextOrder[idxInGroup - 1] = nextOrder[idxInGroup]
                                          nextOrder[idxInGroup] = swap
                                          runAction(
                                            `${groupKey}-up-${r.prawnId}`,
                                            () =>
                                              setHostTiebreakOrderAction({
                                                competitionId: competition.id,
                                                orderedPrawnIds: nextOrder,
                                              }),
                                            'Host Tie-break order updated.'
                                          )
                                        }}
                                        aria-label={`Move Prawn ${r.label} up in tie-break`}
                                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                      >
                                        ↑ Higher
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          isPending ||
                                          idxInGroup === group.rows.length - 1
                                        }
                                        onClick={() => {
                                          const nextOrder = [...groupPrawnIds]
                                          const swap = nextOrder[idxInGroup + 1]
                                          nextOrder[idxInGroup + 1] = nextOrder[idxInGroup]
                                          nextOrder[idxInGroup] = swap
                                          runAction(
                                            `${groupKey}-down-${r.prawnId}`,
                                            () =>
                                              setHostTiebreakOrderAction({
                                                competitionId: competition.id,
                                                orderedPrawnIds: nextOrder,
                                              }),
                                            'Host Tie-break order updated.'
                                          )
                                        }}
                                        aria-label={`Move Prawn ${r.label} down in tie-break`}
                                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                      >
                                        ↓ Lower
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-slate-500">
                Tap any Prawn row to expand each Judge&apos;s Judge Total, 1–10 Criterion Scores, comment, and the 🤖 AI Judge section.
              </p>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-700">
                    <tr>
                      <th className="px-2.5 py-2.5 sm:px-3">Place</th>
                      <th className="px-2.5 py-2.5 sm:px-3">Prawn</th>
                      <th className="px-2.5 py-2.5 sm:px-3">Peeler</th>
                      <th className="px-2.5 py-2.5 text-right sm:px-3">
                        Final Score
                      </th>
                      <th className="px-2.5 py-2.5 text-right sm:px-3">
                        Top Picks
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {[
                      ...results.rankedPrawns.map((row) => ({
                        row,
                        isDq: false,
                      })),
                      ...results.disqualifiedPrawns.map((row) => ({
                        row,
                        isDq: true,
                      })),
                    ].map(({ row, isDq }) => {
                      const isExpanded = selectedPrawnDetailId === row.prawnId
                      const detailRowId = `prawn-detail-${row.prawnId}`
                      const submittedJudges = judges.filter((j) =>
                        Boolean(j.submitted_at)
                      )

                      const prawnAiScores = activeAiScores.filter(
                        (s) => s.prawn_id === row.prawnId
                      )
                      const prawnAiComment =
                        activeAiComments.find(
                          (c) => c.prawn_id === row.prawnId
                        )?.comment ?? ''
                      const prawnAiTotal = activeAiVerdict
                        ? calculateJudgeTotal(
                            prawnAiScores.map((s) => ({
                              criterion_id: s.criterion_id,
                              value: s.value,
                            })),
                            criteria.map((c) => ({
                              id: c.id,
                              weight: Number(c.weight),
                            }))
                          )
                        : null
                      const isAiTopPick =
                        activeAiVerdict?.top_pick_prawn_id === row.prawnId

                      return (
                        <Fragment key={row.prawnId}>
                          <tr
                            ref={(el) => {
                              if (el) {
                                rankingRowRefs.current.set(row.prawnId, el)
                              } else {
                                rankingRowRefs.current.delete(row.prawnId)
                              }
                            }}
                            style={{
                              viewTransitionName: `prawn-rank-${row.prawnId}`,
                            }}
                            onClick={() =>
                              setSelectedPrawnDetailId((prev) =>
                                prev === row.prawnId ? null : row.prawnId
                              )
                            }
                            className={`cursor-pointer transition-colors ${
                              isDq
                                ? 'bg-rose-50/40 text-slate-500 hover:bg-rose-50/70'
                                : isExpanded
                                  ? 'bg-amber-50/60 hover:bg-amber-50/80'
                                  : 'hover:bg-amber-50/40'
                            }`}
                          >
                            <td
                              className={`px-2.5 py-2.5 font-bold sm:px-3 ${
                                isDq ? 'text-rose-700' : 'text-slate-900'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                <span>
                                  {isDq
                                    ? 'DQ'
                                    : row.sharedPlace
                                      ? `=${row.place}`
                                      : row.place}
                                </span>
                                {!isDq && row.settledByTiebreak ? (
                                  <span
                                    title="Settled by Host Tie-break"
                                    className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                                  >
                                    ⚖️ Tie-break
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 font-semibold text-slate-900 sm:px-3">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-controls={detailRowId}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedPrawnDetailId((prev) =>
                                    prev === row.prawnId ? null : row.prawnId
                                  )
                                }}
                                className="inline-flex items-center gap-1.5 text-left font-semibold text-slate-900 focus:outline-none focus-visible:underline"
                              >
                                <span
                                  aria-hidden="true"
                                  className="inline-block w-3 text-[10px] text-amber-800"
                                >
                                  {isExpanded ? '▾' : '▸'}
                                </span>
                                <span>Prawn {row.label}</span>
                              </button>
                            </td>
                            <td
                              className={`px-2.5 py-2.5 font-medium sm:px-3 ${
                                isDq ? 'text-slate-500' : 'text-emerald-900'
                              }`}
                            >
                              {row.peelerName}
                            </td>
                            <td
                              className={`px-2.5 py-2.5 text-right font-bold sm:px-3 ${
                                isDq ? 'text-slate-500' : 'text-amber-900'
                              }`}
                            >
                              {row.finalScore !== null
                                ? isDq
                                  ? `${row.finalScore.toFixed(0)} (DQ)`
                                  : row.finalScore.toFixed(0)
                                : '—'}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-semibold text-slate-800 sm:px-3">
                              {row.topPickCount}
                            </td>
                          </tr>

                          {isExpanded ? (
                            <tr
                              id={detailRowId}
                              className="bg-amber-50/30 text-xs"
                            >
                              <td colSpan={5} className="p-3 sm:p-4">
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-xs font-bold text-slate-900">
                                      Prawn {row.label} ({row.peelerName}
                                      {isDq ? ' — Disqualified' : ''}) — Judge Breakdown
                                    </h3>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedPrawnDetailId(null)
                                      }
                                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                                    >
                                      Collapse ▴
                                    </button>
                                  </div>

                                  {submittedJudges.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                      No submitted Judge Scorecards yet.
                                    </p>
                                  ) : (
                                    <div className="space-y-2">
                                      {submittedJudges.map((judge) => {
                                        const judgeCommentRecord =
                                          comments.find(
                                            (c) =>
                                              c.judge_id === judge.id &&
                                              c.prawn_id === row.prawnId
                                          ) ?? null
                                        const judgeComment =
                                          judgeCommentRecord?.comment ?? ''
                                        const isCommentHiddenInReveal = Boolean(
                                          judgeCommentRecord?.hidden_in_reveal
                                        )
                                        const judgeTotal =
                                          row.judgeTotals[judge.id] ?? null
                                        const isTopPick =
                                          judge.top_pick_prawn_id ===
                                          row.prawnId

                                        return (
                                          <div
                                            key={judge.id}
                                            className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-bold text-slate-900">
                                                  {judge.name}
                                                </span>
                                                {!judge.nominator_peeler_id ? (
                                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                                    Bonus Judge
                                                  </span>
                                                ) : null}
                                                {judge.entered_by_host ? (
                                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                                    Entered by Host
                                                  </span>
                                                ) : null}
                                                {judge.excluded ? (
                                                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                                                    Excluded Scorecard
                                                  </span>
                                                ) : null}
                                                {isTopPick ? (
                                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                                                    ★ Top Pick
                                                  </span>
                                                ) : null}
                                              </div>
                                              <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-bold text-amber-900">
                                                Judge Total:{' '}
                                                {judgeTotal !== null
                                                  ? judgeTotal.toFixed(0)
                                                  : '—'}
                                              </span>
                                            </div>

                                            <div className="mt-2 flex flex-wrap gap-2">
                                              {criteria.map((crit) => {
                                                const sc = scores.find(
                                                  (s) =>
                                                    s.judge_id === judge.id &&
                                                    s.prawn_id === row.prawnId &&
                                                    s.criterion_id === crit.id
                                                )
                                                return (
                                                  <span
                                                    key={crit.id}
                                                    className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-800"
                                                  >
                                                    {crit.name}:{' '}
                                                    <strong>
                                                      {sc ? sc.value : '—'}
                                                    </strong>
                                                    /10
                                                    {Number(crit.weight) !== 1
                                                      ? ` (×${crit.weight})`
                                                      : ''}
                                                  </span>
                                                )
                                              })}
                                            </div>

                                            {judgeComment ? (
                                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                                <p
                                                  className={`italic ${
                                                    isCommentHiddenInReveal
                                                      ? 'line-through text-slate-400'
                                                      : 'text-slate-600'
                                                  }`}
                                                >
                                                  &ldquo;{judgeComment}&rdquo;
                                                </p>
                                                <div className="flex items-center gap-1.5">
                                                  {isCommentHiddenInReveal ? (
                                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                                      Hidden in Reveal
                                                    </span>
                                                  ) : null}
                                                  <button
                                                    type="button"
                                                    disabled={isPending}
                                                    onClick={() =>
                                                      runAction(
                                                        `hide-comment-${judge.id}-${row.prawnId}`,
                                                        () =>
                                                          toggleHideCommentInRevealAction(
                                                            {
                                                              competitionId:
                                                                competition.id,
                                                              judgeId: judge.id,
                                                              prawnId:
                                                                row.prawnId,
                                                              hiddenInReveal:
                                                                !isCommentHiddenInReveal,
                                                            }
                                                          ),
                                                        isCommentHiddenInReveal
                                                          ? `Restored ${judge.name}'s comment in the Reveal.`
                                                          : `Hid ${judge.name}'s comment from the Reveal.`
                                                      )
                                                    }
                                                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                                  >
                                                    {isCommentHiddenInReveal
                                                      ? 'Show in Reveal'
                                                      : 'Hide in Reveal'}
                                                  </button>
                                                </div>
                                              </div>
                                            ) : null}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}

                                  {/* Issue #36: Separate, clearly marked 🤖 AI Judge section in per-Prawn result detail (shown whether or not counted) */}
                                  {activeAiVerdict ? (
                                    <div className="space-y-2 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3 text-xs">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-bold text-slate-900">
                                            🤖 AI Judge (&ldquo;Judge Robo-Prawn&rdquo;)
                                          </span>
                                          <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                                            {activeAiVerdict.model_id}
                                          </span>
                                          <span
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                              competition.ai_judge_count_in_results
                                                ? 'bg-emerald-100 text-emerald-900'
                                                : 'bg-slate-200 text-slate-700'
                                            }`}
                                          >
                                            {competition.ai_judge_count_in_results
                                              ? 'Counted in Results'
                                              : 'Not Counted in Results'}
                                          </span>
                                          {isAiTopPick ? (
                                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                                              ★ AI Top Pick
                                            </span>
                                          ) : null}
                                        </div>
                                        <span className="rounded-lg bg-white px-2.5 py-1 font-bold text-amber-900">
                                          AI Judge Total:{' '}
                                          {prawnAiTotal !== null
                                            ? prawnAiTotal.toFixed(0)
                                            : '—'}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap gap-2">
                                        {criteria.map((crit) => {
                                          const sc = prawnAiScores.find(
                                            (s) => s.criterion_id === crit.id
                                          )
                                          return (
                                            <span
                                              key={crit.id}
                                              className="rounded-md bg-white px-2 py-1 font-medium text-slate-800"
                                            >
                                              {crit.name}:{' '}
                                              <strong>
                                                {sc ? sc.value : '—'}
                                              </strong>
                                              /10
                                              {Number(crit.weight) !== 1
                                                ? ` (×${crit.weight})`
                                                : ''}
                                            </span>
                                          )
                                        })}
                                      </div>

                                      {prawnAiComment ? (
                                        <p className="italic text-slate-700">
                                          &ldquo;{prawnAiComment}&rdquo;
                                        </p>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Issue #57: One-tap Record competition winner as a Past Win */}
              {championPastWinStatus.kind !== 'hidden' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50/70 px-3.5 py-2.5 text-xs">
                  {championPastWinStatus.kind === 'already_recorded_for_winner' ? (
                    <span className="font-bold text-emerald-900">
                      🏆 Recorded {championPastWinStatus.winnerPeelerName} as{' '}
                      {championPastWinStatus.year} champion
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-700">
                        Record 1st place (
                        <strong>{championPastWinStatus.winnerPeelerName}</strong>
                        ) in the family Past Wins history:
                      </span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('peeler_id', championPastWinStatus.winnerPeelerId)
                          fd.set('year', String(championPastWinStatus.year))
                          fd.set('competition_id', competition.id)
                          runAction(
                            'record-champion-past-win',
                            () => addPeelerPastWinAction(fd),
                            `Recorded ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion.`
                          )
                        }}
                        className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {isActionPending('record-champion-past-win')
                          ? 'Recording…'
                          : `🏆 Record ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion`}
                      </button>
                    </>
                  )}
                </div>
              ) : null}

            </div>
          )}
        </section>
      ) : null}

      {tab === 'reveal' ? (
      <>
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                📸 Moments of the Day (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Add competition-day stories, inside jokes, photos, or videos (e.g. a funny outfit or something that happened handing out presents). Shown in the Reveal right after the Intro and referenced by the announcer without spoiling any Prawn before its Unmask.
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
              {moments.length} {moments.length === 1 ? 'Moment' : 'Moments'}
            </span>
          </div>

          <form
            onSubmit={handleAddMoment}
            className="mt-3 space-y-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3"
          >
            <div>
              <label
                htmlFor="new-moment-text"
                className="block text-xs font-semibold text-slate-700"
              >
                Moment Description (optional if uploading a photo/video)
              </label>
              <textarea
                id="new-moment-text"
                rows={2}
                value={newMomentText}
                onChange={(e) => setNewMomentText(e.target.value)}
                placeholder="e.g. Uncle Bob turned up in a full prawn costume during present handover…"
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="new-moment-file"
                  className="sr-only"
                >
                  Optional Moment photo or video
                </label>
                <input
                  id="new-moment-file"
                  type="file"
                  name="moment_file"
                  accept="image/*,video/mp4,video/quicktime,video/webm"
                  aria-label="Upload Moment photo or video"
                  className="block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                />
              </div>

              <PendingButton
                type="submit"
                pending={addingMoment}
                disabled={addingMoment || isPending}
                pendingLabel="Adding Moment…"
                className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                + Add Moment
              </PendingButton>
            </div>
          </form>

          {moments.length > 0 ? (
            <ul className="mt-3 space-y-2.5">
              {moments.map((moment, idx) => {
                const isEditingThis = editingMomentId === moment.id
                const isFirst = idx === 0
                const isLast = idx === moments.length - 1

                return (
                  <li
                    key={moment.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    {isEditingThis ? (
                      <form
                        onSubmit={(e) => void handleSaveMomentEdit(e, moment)}
                        className="space-y-2.5"
                      >
                        <div>
                          <label
                            htmlFor={`edit-moment-text-${moment.id}`}
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Edit Moment Description
                          </label>
                          <textarea
                            id={`edit-moment-text-${moment.id}`}
                            rows={2}
                            value={editMomentText}
                            onChange={(e) => setEditMomentText(e.target.value)}
                            placeholder="Describe what happened…"
                            className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                          />
                        </div>

                        {moment.media_path && !editMomentRemoveMedia ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-slate-700">
                              Current media attached ({moment.media_kind ?? 'file'})
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditMomentRemoveMedia(true)}
                              className="text-[11px] font-semibold text-rose-700 hover:underline"
                            >
                              Remove current media
                            </button>
                          </div>
                        ) : moment.media_path && editMomentRemoveMedia ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-rose-800">
                              Current media will be removed on save.
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditMomentRemoveMedia(false)}
                              className="text-[11px] font-semibold text-slate-700 hover:underline"
                            >
                              Undo
                            </button>
                          </div>
                        ) : null}

                        <div>
                          <label
                            htmlFor={`edit-moment-file-${moment.id}`}
                            className="block text-[11px] font-semibold text-slate-600"
                          >
                            {moment.media_path && !editMomentRemoveMedia
                              ? 'Replace photo/video (optional)'
                              : 'Attach photo/video (optional)'}
                          </label>
                          <input
                            id={`edit-moment-file-${moment.id}`}
                            type="file"
                            name="edit_moment_file"
                            accept="image/*,video/mp4,video/quicktime,video/webm"
                            className="mt-1 block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingMomentEdit}
                            onClick={() => {
                              setEditingMomentId(null)
                              setEditMomentText('')
                              setEditMomentRemoveMedia(false)
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                          <PendingButton
                            type="submit"
                            pending={savingMomentEdit}
                            disabled={savingMomentEdit || isPending}
                            pendingLabel="Saving…"
                            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                          >
                            Save Moment
                          </PendingButton>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-row sm:items-start">
                          {moment.signed_url && moment.media_kind === 'photo' ? (
                            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={moment.signed_url}
                                alt={moment.text || `Moment ${idx + 1}`}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ) : moment.signed_url && moment.media_kind === 'video' ? (
                            <div className="w-40 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                              <video
                                src={moment.signed_url}
                                controls
                                preload="metadata"
                                className="max-h-24 w-full object-contain"
                              />
                            </div>
                          ) : null}

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                #{idx + 1}
                              </span>
                              {moment.media_kind ? (
                                <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                  {moment.media_kind === 'photo' ? '📷 Photo' : '🎬 Video'}
                                </span>
                              ) : null}
                            </div>
                            {moment.text ? (
                              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-800">
                                {moment.text}
                              </p>
                            ) : (
                              <p className="mt-1 italic text-slate-400">
                                Media-only Moment (no text caption)
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <PendingButton
                            type="button"
                            pending={isActionPending(`move-moment-up:${moment.id}`)}
                            disabled={isFirst || isPending}
                            pendingLabel="…"
                            aria-label={`Move Moment ${idx + 1} up`}
                            onClick={() =>
                              runAction(
                                `move-moment-up:${moment.id}`,
                                () =>
                                  moveCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                    direction: 'up',
                                  }),
                                'Moment order updated.'
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            ↑
                          </PendingButton>
                          <PendingButton
                            type="button"
                            pending={isActionPending(`move-moment-down:${moment.id}`)}
                            disabled={isLast || isPending}
                            pendingLabel="…"
                            aria-label={`Move Moment ${idx + 1} down`}
                            onClick={() =>
                              runAction(
                                `move-moment-down:${moment.id}`,
                                () =>
                                  moveCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                    direction: 'down',
                                  }),
                                'Moment order updated.'
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            ↓
                          </PendingButton>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => startEditingMoment(moment)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <PendingButton
                            type="button"
                            pending={isActionPending(`delete-moment:${moment.id}`)}
                            disabled={isPending}
                            pendingLabel="Deleting…"
                            onClick={() =>
                              runAction(
                                `delete-moment:${moment.id}`,
                                () =>
                                  deleteCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                  }),
                                'Moment deleted.'
                              )
                            }
                            className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            Delete
                          </PendingButton>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      </section>

      {isClosed ? (
        <section className="space-y-4 rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
              {isClosed ? (
                <div className="space-y-3 rounded-xl border border-amber-400/80 bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950 p-4 text-xs text-white shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-amber-300">
                          🎬 The Reveal (TV Presentation)
                        </h3>
                        {reveal ? (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              revealStaleness.isOutOfDate
                                ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60'
                                : reveal.status === 'ready'
                                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                                  : reveal.status === 'generating'
                                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                                    : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                            }`}
                          >
                            {revealStaleness.isOutOfDate
                              ? '⚠️ Out of date'
                              : reveal.status === 'ready'
                                ? 'Ready ✓'
                                : reveal.status === 'generating'
                                  ? 'Generating…'
                                  : 'Attention needed'}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-slate-300">
                        Gather everyone around the TV for a suspenseful last-to-first countdown of Prawns, Judge comments, Olympic-style scores, Hall of Fame champions, and the big Peeler unmasking.
                      </p>
                      {reveal ? (
                        <p className="mt-1 text-[11px] text-slate-400">
                          {revealLines.length} script beat{revealLines.length === 1 ? '' : 's'}
                          {revealClips.length > 0
                            ? ` · ${revealClips.filter((c) => c.status === 'ready').length}/${revealClips.length} Podium Clips ready`
                            : ''}
                        </p>
                      ) : null}
                      {reveal && revealStaleness.isOutOfDate && revealStaleness.summaryText ? (
                        <div className="mt-2 rounded-lg border border-amber-400/50 bg-amber-500/15 p-2.5 text-[11px] text-amber-100">
                          <p className="font-semibold text-amber-200">
                            ⚠️ {revealStaleness.summaryText}
                          </p>
                          {revealStaleness.staleBeatLabels.length > 0 ? (
                            <p className="mt-1 text-[10px] text-amber-200/80">
                              Affected script beats:{' '}
                              {revealStaleness.staleBeatLabels.slice(0, 6).join(', ')}
                              {revealStaleness.staleBeatLabels.length > 6
                                ? ` +${revealStaleness.staleBeatLabels.length - 6} more`
                                : ''}
                            </p>
                          ) : null}
                          {revealStaleness.staleClipPlaces.length > 0 ? (
                            <p className="mt-0.5 text-[10px] text-amber-200/80">
                              Affected Podium Clips:{' '}
                              {revealStaleness.staleClipPlaces
                                .map((pl) => `#${pl}`)
                                .join(', ')}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!revealEligibility.allowed ? (
                        <span className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200">
                          ⚠️ {revealEligibility.reason}
                        </span>
                      ) : (
                        <>
                          {!reveal ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                const fd = new FormData()
                                fd.set('competition_id', competition.id)
                                runAction(
                                  'create-reveal',
                                  () => createOrUpdateRevealAction(fd),
                                  '🎬 Reveal created! Ready to launch on the TV.'
                                )
                              }}
                              className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                            >
                              {isActionPending('create-reveal')
                                ? 'Preparing…'
                                : '🎬 Create Reveal'}
                            </button>
                          ) : (
                            <>
                              {revealStaleness.isOutOfDate ? (
                                <button
                                  type="button"
                                  disabled={isPending}
                                  onClick={() =>
                                    runAction(
                                      'regen-stale-reveal',
                                      () =>
                                        regenerateStaleRevealPartsAction({
                                          competitionId: competition.id,
                                          overwriteHostEdited: false,
                                        }),
                                      '🔄 Regenerating out-of-date Reveal parts in the background!'
                                    )
                                  }
                                  className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                                >
                                  {isActionPending('regen-stale-reveal')
                                    ? 'Updating…'
                                    : '🔄 Regenerate Out-of-Date Parts'}
                                </button>
                              ) : null}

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
                                  runAction(
                                    'regen-entire-reveal',
                                    () =>
                                      regenerateEntireRevealAction({
                                        competitionId: competition.id,
                                        forceClips,
                                      }),
                                    '🎬 Regenerating entire Reveal!'
                                  )
                                }}
                                className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15 disabled:opacity-50"
                              >
                                {isActionPending('regen-entire-reveal')
                                  ? 'Regenerating…'
                                  : 'Regenerate Entire Reveal…'}
                              </button>

                              <Link
                                href={`/reveal/${competition.id}?preview=1`}
                                className="rounded-xl border border-amber-400/50 bg-white/10 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-white/20"
                              >
                                Preview &amp; Edit
                              </Link>
                              <Link
                                href={`/reveal/${competition.id}`}
                                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                              >
                                📺 Play Reveal on TV ↗
                              </Link>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
        </section>
      ) : (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            🎬 The Reveal
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            The Reveal can be created once the competition is closed and every Shared
            Place has a Host Tie-break. Moments above can be added at any time.
          </p>
        </section>
      )}
      </>
      ) : null}

      {tab === 'judges' ? (
      <>
      {/* 3. Judges & Progress Dashboard (Issues #6, #7, #14, #17, #18, #19) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Judges ({judges.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Each Peeler nominates one <strong>Nominated Judge</strong>. You can also add{' '}
          <strong>Bonus Judges</strong> (no Nominator). All Scorecards count equally.
        </p>

        {!isClosed ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              fd.set('competition_id', competition.id)
              runAction(
                'add-judge',
                async () => {
                  const res = await addJudgeAction(fd)
                  if (res.ok) form.reset()
                  return res
                },
                'Judge added with a unique Invite Link.'
              )
            }}
            className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:grid-cols-4"
          >
            <div>
              <label
                htmlFor="judge-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Judge Name *
              </label>
              <input
                id="judge-name"
                name="name"
                type="text"
                required
                placeholder="e.g. Uncle Bob"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="judge-phone"
                className="block text-xs font-semibold text-slate-700"
              >
                Phone (optional, for WhatsApp)
              </label>
              <input
                id="judge-phone"
                name="phone"
                type="tel"
                placeholder="+61 4..."
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="judge-nominator"
                className="block text-xs font-semibold text-slate-700"
              >
                Nominator (or Bonus Judge)
              </label>
              <select
                id="judge-nominator"
                name="nominator_peeler_id"
                defaultValue=""
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              >
                <option value="">Bonus Judge (no Nominator)</option>
                {peelers.map((pe) => {
                  const alreadyNominated = nominatedPeelerIds.has(pe.id)
                  return (
                    <option
                      key={pe.id}
                      value={pe.id}
                      disabled={alreadyNominated}
                    >
                      Nominated by {pe.name}
                      {alreadyNominated ? ' (already nominated a judge)' : ''}
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="flex items-end">
              <PendingButton
                type="submit"
                pending={isActionPending('add-judge')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Judge
              </PendingButton>
            </div>
          </form>
        ) : null}

        {judges.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Judges added yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {judges.map((judge) => {
              const judgeScores = scores.filter((s) => s.judge_id === judge.id)
              const progress = computeJudgeProgress({
                openedAt: judge.opened_at,
                submittedAt: judge.submitted_at,
                prawnIds,
                criterionIds,
                judgeScores,
              })

              return (
                <li key={judge.id} className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {judge.name}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {judge.nominator_name
                            ? `Nominated by ${judge.nominator_name}`
                            : 'Bonus Judge'}
                        </span>
                        {judge.entered_by_host ? (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                            Entered by Host
                          </span>
                        ) : null}
                        {judge.excluded ? (
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                            Excluded Scorecard
                          </span>
                        ) : null}
                      </div>
                      {judge.phone ? (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Phone: {judge.phone}
                        </p>
                      ) : null}
                    </div>

                    {/* Judge Status Badge (Issue #14) */}
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                        progress.kind === 'submitted'
                          ? 'bg-emerald-100 text-emerald-900'
                          : progress.kind === 'in_progress'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {progress.label}
                    </span>
                  </div>

                  {/* Per-judge Action Bar */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <PendingButton
                      type="button"
                      pendingLabel="Copying…"
                      onClick={() => handleCopyInviteLink(judge)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {copiedJudgeId === judge.id
                        ? '✓ Link Copied'
                        : 'Copy Invite Link'}
                    </PendingButton>

                    <button
                      type="button"
                      onClick={() => openWhatsAppModal(judge)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Send on WhatsApp
                    </button>

                    <PendingButton
                      type="button"
                      pending={isActionPending(`regen-judge:${judge.id}`)}
                      disabled={isPending}
                      pendingLabel="Revoking…"
                      onClick={() => {
                        const fd = new FormData()
                        fd.set('competition_id', competition.id)
                        fd.set('judge_id', judge.id)
                        runAction(
                          `regen-judge:${judge.id}`,
                          () => regenerateJudgeLinkAction(fd),
                          `Revoked old link and generated a new Invite Link for ${judge.name}.`
                        )
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Revoke &amp; New Link
                    </PendingButton>

                    {!judge.submitted_at && !isClosed ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => openReplaceJudgeModal(judge)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                      >
                        Replace Judge…
                      </button>
                    ) : null}

                    {isJudging ? (
                      <Link
                        href={`/host/competitions/${competition.id}/judges/${judge.id}/scorecard`}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Enter Scorecard for Judge
                      </Link>
                    ) : null}

                    {judge.submitted_at && isJudging ? (
                      <PendingButton
                        type="button"
                        pending={isActionPending(`reopen-judge:${judge.id}`)}
                        disabled={isPending}
                        pendingLabel="Reopening…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          runAction(
                            `reopen-judge:${judge.id}`,
                            () => reopenJudgeScorecardAction(fd),
                            `Reopened ${judge.name}'s Scorecard for editing.`
                          )
                        }}
                        className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-60"
                      >
                        Reopen Scorecard
                      </PendingButton>
                    ) : null}

                    {judge.submitted_at ? (
                      <PendingButton
                        type="button"
                        pending={isActionPending(`exclude-judge:${judge.id}`)}
                        disabled={isPending}
                        pendingLabel={
                          judge.excluded ? 'Including…' : 'Excluding…'
                        }
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          fd.set('excluded', String(!judge.excluded))
                          runAction(
                            `exclude-judge:${judge.id}`,
                            () => toggleExcludeScorecardAction(fd),
                            judge.excluded
                              ? `Restored ${judge.name}'s Scorecard.`
                              : `Excluded ${judge.name}'s Scorecard from results.`
                          )
                        }}
                        className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        {judge.excluded
                          ? 'Include Scorecard'
                          : 'Exclude Scorecard'}
                      </PendingButton>
                    ) : (
                      <PendingButton
                        type="button"
                        pending={isActionPending(`delete-judge:${judge.id}`)}
                        disabled={isPending}
                        pendingLabel="Removing…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          runAction(
                            `delete-judge:${judge.id}`,
                            () => deleteJudgeAction(fd),
                            `Removed Judge ${judge.name}.`
                          )
                        }}
                        className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Remove
                      </PendingButton>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      </>
      ) : null}

      {tab === 'setup' ? (
      <>
      {/* 4. Prawns & Media Section (Issues #5, #17, #26) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Prawns &amp; Media ({prawns.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              One Prawn per Peeler, each with a unique Prawn Label (A–Z) matching the plate. Photos are automatically shrunk and stripped of metadata; videos are capped at 50 MB.
            </p>
          </div>
        </div>

        {isSetup ? (
          availablePeelersForPrawns.length > 0 && availableAddPrawnLabels.length > 0 ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const fd = new FormData(e.currentTarget)
                fd.set('competition_id', competition.id)
                runAction(
                  'add-prawn',
                  () => addPrawnAction(fd),
                  'Prawn added for Peeler.'
                )
              }}
              className="mt-4 flex flex-wrap items-end gap-2"
            >
              <div className="min-w-[160px] flex-1">
                <label
                  htmlFor="add-prawn-peeler"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Peeler *
                </label>
                <select
                  id="add-prawn-peeler"
                  name="peeler_id"
                  required
                  key={availablePeelersForPrawns[0]?.id ?? 'none'}
                  defaultValue={availablePeelersForPrawns[0]?.id ?? ''}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {availablePeelersForPrawns.map((pe) => (
                    <option key={pe.id} value={pe.id}>
                      {pe.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="w-32">
                <label
                  htmlFor="add-prawn-label"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Plate Letter *
                </label>
                <select
                  id="add-prawn-label"
                  name="label"
                  required
                  key={nextFreePrawnLabel ?? 'none'}
                  defaultValue={nextFreePrawnLabel ?? ''}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900"
                >
                  {availableAddPrawnLabels.map((letter) => (
                    <option key={letter} value={letter}>
                      Prawn {letter}
                    </option>
                  ))}
                </select>
              </div>

              <PendingButton
                type="submit"
                pending={isActionPending('add-prawn')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Peeler&apos;s Prawn
              </PendingButton>
            </form>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              {peelers.length === 0
                ? 'Add family Peelers on the main Host Dashboard first.'
                : availableAddPrawnLabels.length === 0
                  ? 'All 26 Prawn Labels (A–Z) are in use for this Competition.'
                  : 'Every Peeler in your family list has a Prawn in this Competition.'}
            </p>
          )
        ) : null}

        {prawns.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Prawns entered yet.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {prawns.map((prawn) => {
              const availableForThisPrawn = getAvailablePrawnLabels(
                usedPrawnLabels,
                prawn.label
              )
              return (
                <div
                  key={prawn.id}
                  className="rounded-xl border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {prawn.label ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-xs font-bold text-amber-900">
                          {prawn.label}
                        </span>
                      ) : (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-xs font-bold text-rose-800">
                          ?
                        </span>
                      )}
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {prawn.peeler_name}&apos;s Prawn
                          {prawn.label ? ` (Prawn ${prawn.label})` : ' (No label yet)'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {prawn.media.length} media item
                          {prawn.media.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      {prawn.disqualified ? (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          Disqualified (DQ)
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isSetup ? (
                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor={`prawn-label-${prawn.id}`}
                            className="text-xs font-medium text-slate-600"
                          >
                            Label:
                          </label>
                          <select
                            id={`prawn-label-${prawn.id}`}
                            aria-label={`Prawn Label for ${prawn.peeler_name}'s Prawn`}
                            value={prawn.label ?? ''}
                            disabled={isPending}
                            onChange={(e) => {
                              const nextLabel = e.target.value
                              if (!nextLabel || nextLabel === prawn.label) return
                              const fd = new FormData()
                              fd.set('competition_id', competition.id)
                              fd.set('prawn_id', prawn.id)
                              fd.set('label', nextLabel)
                              runAction(
                                `label-prawn:${prawn.id}`,
                                () => updatePrawnLabelAction(fd),
                                `Updated ${prawn.peeler_name}'s Prawn to Prawn ${nextLabel}.`
                              )
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-amber-600 focus:outline-none disabled:opacity-60"
                          >
                            {!prawn.label ? (
                              <option value="">Choose…</option>
                            ) : null}
                            {availableForThisPrawn.map((letter) => (
                              <option key={letter} value={letter}>
                                Prawn {letter}
                              </option>
                            ))}
                          </select>
                          {isActionPending(`label-prawn:${prawn.id}`) ? (
                            <span className="text-xs font-medium text-amber-800">
                              Saving…
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {!isSetup ? (
                        <PendingButton
                          type="button"
                          pending={isActionPending(`dq-prawn:${prawn.id}`)}
                          disabled={isPending}
                          pendingLabel={
                            prawn.disqualified ? 'Undoing…' : 'Disqualifying…'
                          }
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('prawn_id', prawn.id)
                            fd.set('disqualified', String(!prawn.disqualified))
                            runAction(
                              `dq-prawn:${prawn.id}`,
                              () => toggleDisqualifyPrawnAction(fd),
                              prawn.disqualified
                                ? `Reinstated Prawn ${prawn.label ?? ''}.`
                                : `Disqualified Prawn ${prawn.label ?? ''}.`
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          {prawn.disqualified ? 'Undo Disqualify' : 'Disqualify Prawn'}
                        </PendingButton>
                      ) : (
                        <PendingButton
                          type="button"
                          pending={isActionPending(`delete-prawn:${prawn.id}`)}
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('prawn_id', prawn.id)
                            runAction(
                              `delete-prawn:${prawn.id}`,
                              () => deletePrawnAction(fd),
                              'Prawn removed.'
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Remove Prawn
                        </PendingButton>
                      )}
                    </div>
                  </div>

                {/* Media Gallery */}
                {prawn.media.length > 0 ? (
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {prawn.media.map((m) => (
                      <div
                        key={m.id}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                      >
                        {m.signed_url ? (
                          m.kind === 'video' ? (
                            <video
                              src={m.signed_url}
                              controls
                              playsInline
                              className="h-36 w-full bg-black object-cover"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={m.signed_url}
                              alt={m.caption || 'Prawn photo'}
                              className="h-36 w-full object-cover"
                            />
                          )
                        ) : (
                          <div className="flex h-36 items-center justify-center text-xs text-slate-400">
                            Private media
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-1 p-2">
                          <span className="truncate text-xs text-slate-600">
                            {m.caption || (m.kind === 'video' ? 'Video' : 'Photo')}
                          </span>
                          {isSetup ? (
                            <PendingButton
                              type="button"
                              pending={isActionPending(`delete-media:${m.id}`)}
                              disabled={isPending}
                              pendingLabel="Deleting…"
                              onClick={() => {
                                const fd = new FormData()
                                fd.set('competition_id', competition.id)
                                fd.set('media_id', m.id)
                                runAction(
                                  `delete-media:${m.id}`,
                                  () => deletePrawnMediaAction(fd),
                                  'Media removed.'
                                )
                              }}
                              className="shrink-0 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-60"
                            >
                              Delete
                            </PendingButton>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Upload Media Form (only in Setup) */}
                {isSetup ? (
                  <form
                    onSubmit={(e) => handleMediaUpload(e, prawn.id)}
                    className="mt-3 flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
                  >
                    <input
                      type="file"
                      name="files"
                      accept="image/*,video/*"
                      multiple
                      required
                      aria-label={`Upload photos or videos for ${prawn.peeler_name}'s Prawn`}
                      className="text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                    />
                    <input
                      type="text"
                      name="caption"
                      placeholder="Optional caption…"
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                    <PendingButton
                      type="submit"
                      pending={uploadingPrawnId === prawn.id}
                      disabled={uploadingPrawnId !== null}
                      pendingLabel="Uploading…"
                      className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      Upload Media
                    </PendingButton>
                  </form>
                ) : null}
              </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 5. Criteria & Weights Section (Issue #4) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Criteria &amp; Weights ({criteria.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Judges score each Criterion from 1 to 10. Weight defaults to 1.{' '}
          {!isSetup ? 'Locked while Judging or Closed.' : ''}
        </p>

        {isSetup ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              fd.set('competition_id', competition.id)
              runAction(
                'add-criterion',
                async () => {
                  const res = await addCriterionAction(fd)
                  if (res.ok) form.reset()
                  return res
                },
                'Criterion added.'
              )
            }}
            className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:grid-cols-4"
          >
            <div>
              <label
                htmlFor="crit-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Criterion Name *
              </label>
              <input
                id="crit-name"
                name="name"
                type="text"
                required
                placeholder="e.g. Cleanliness"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="crit-desc"
                className="block text-xs font-semibold text-slate-700"
              >
                Description (optional)
              </label>
              <input
                id="crit-desc"
                name="description"
                type="text"
                placeholder="No shell or vein left"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="crit-weight"
                className="block text-xs font-semibold text-slate-700"
              >
                Weight *
              </label>
              <input
                id="crit-weight"
                name="weight"
                type="number"
                step="0.1"
                min="0.1"
                defaultValue="1"
                required
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div className="flex items-end">
              <PendingButton
                type="submit"
                pending={isActionPending('add-criterion')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Criterion
              </PendingButton>
            </div>
          </form>
        ) : null}

        {criteria.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Criteria added yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {criteria.map((c, idx) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                {editingCriterionId === c.id && isSetup ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editCritName}
                      onChange={(e) => setEditCritName(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <input
                      type="text"
                      value={editCritDesc}
                      onChange={(e) => setEditCritDesc(e.target.value)}
                      placeholder="Description"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={editCritWeight}
                      onChange={(e) => setEditCritWeight(e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <PendingButton
                      type="button"
                      pending={isActionPending(`save-crit:${c.id}`)}
                      disabled={isPending}
                      pendingLabel="Saving…"
                      onClick={() => {
                        const fd = new FormData()
                        fd.set('competition_id', competition.id)
                        fd.set('criterion_id', c.id)
                        fd.set('name', editCritName)
                        fd.set('description', editCritDesc)
                        fd.set('weight', editCritWeight)
                        runAction(
                          `save-crit:${c.id}`,
                          async () => {
                            const res = await updateCriterionAction(fd)
                            if (res.ok) setEditingCriterionId(null)
                            return res
                          },
                          'Criterion updated.'
                        )
                      }}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      Save
                    </PendingButton>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setEditingCriterionId(null)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {c.name}
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          Weight ×{c.weight}
                        </span>
                      </div>
                      {c.description ? (
                        <p className="text-xs text-slate-500">{c.description}</p>
                      ) : null}
                    </div>

                    {isSetup ? (
                      <div className="flex items-center gap-1.5">
                        <PendingButton
                          type="button"
                          pending={isActionPending(`move-crit:${c.id}:up`)}
                          disabled={idx === 0 || isPending}
                          pendingLabel="…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            fd.set('direction', 'up')
                            runAction(`move-crit:${c.id}:up`, () =>
                              moveCriterionAction(fd)
                            )
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-40"
                          aria-label="Move criterion up"
                        >
                          ↑
                        </PendingButton>
                        <PendingButton
                          type="button"
                          pending={isActionPending(`move-crit:${c.id}:down`)}
                          disabled={idx === criteria.length - 1 || isPending}
                          pendingLabel="…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            fd.set('direction', 'down')
                            runAction(`move-crit:${c.id}:down`, () =>
                              moveCriterionAction(fd)
                            )
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-40"
                          aria-label="Move criterion down"
                        >
                          ↓
                        </PendingButton>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            setEditingCriterionId(c.id)
                            setEditCritName(c.name)
                            setEditCritDesc(c.description ?? '')
                            setEditCritWeight(String(c.weight))
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-60"
                        >
                          Edit
                        </button>
                        <PendingButton
                          type="button"
                          pending={isActionPending(`delete-crit:${c.id}`)}
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            runAction(
                              `delete-crit:${c.id}`,
                              () => deleteCriterionAction(fd),
                              'Criterion removed.'
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 disabled:opacity-60"
                        >
                          Remove
                        </PendingButton>
                      </div>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Competition Rules Section (Issue #4) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Competition Rules
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Every Judge must read and confirm these Rules before scoring.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            fd.set('competition_id', competition.id)
            runAction(
              'save-rules',
              () => updateCompetitionRulesAction(fd),
              'Rules saved.'
            )
          }}
          className="mt-3 space-y-3"
        >
          <textarea
            name="rules"
            rows={5}
            readOnly={!isSetup}
            defaultValue={competition.rules}
            placeholder="Write the judging rules here (e.g. tail must stay intact, vein removed, no knives allowed)…"
            className="block w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 read-only:bg-slate-50 focus:border-amber-600 focus:outline-none"
          />
          {isSetup ? (
            <PendingButton
              type="submit"
              pending={isActionPending('save-rules')}
              disabled={isPending}
              pendingLabel="Saving…"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              Save Rules
            </PendingButton>
          ) : null}
        </form>
      </section>
      </>
      ) : null}

      {tab === 'settings' ? (
      <>
      {/* 7. Danger Zone: Delete Competition (Issue #21) */}
      <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-rose-900">
              Delete Competition
            </h2>
            <p className="text-xs text-slate-600">
              Permanently deletes this Competition, its Scorecards, and all uploaded Media files.
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() => deleteDialogRef.current?.showModal()}
            className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
          >
            Delete Competition…
          </button>
        </div>
      </section>
      </>
      ) : null}

      {tab === 'judges' ? (
      <>
      {/* WhatsApp Invite Modal (Issue #7) */}
      <dialog
        ref={whatsAppDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, whatsAppDialogRef.current)}
        className="m-auto w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Send Invite Link on WhatsApp{whatsAppJudgeName ? ` to ${whatsAppJudgeName}` : ''}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Edit the message below if you like, then tap Open WhatsApp.
        </p>

        <div className="mt-3 space-y-3">
          <div>
            <label
              htmlFor="wa-phone"
              className="block text-xs font-semibold text-slate-700"
            >
              Phone Number (optional — leave blank to pick chat in WhatsApp)
            </label>
            <input
              id="wa-phone"
              type="tel"
              value={whatsAppPhone}
              onChange={(e) => setWhatsAppPhone(e.target.value)}
              placeholder="+61 4..."
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="wa-msg"
              className="block text-xs font-semibold text-slate-700"
            >
              Message
            </label>
            <textarea
              id="wa-msg"
              rows={5}
              value={whatsAppMessage}
              onChange={(e) => setWhatsAppMessage(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-xs leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => whatsAppDialogRef.current?.close()}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <a
              href={buildWhatsAppInviteUrl({
                phone: whatsAppPhone,
                message: whatsAppMessage,
              })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => whatsAppDialogRef.current?.close()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Open WhatsApp →
            </a>
          </div>
        </div>
      </dialog>

      {/* Replace Judge Modal (Issue #19) */}
      <dialog
        ref={replaceJudgeDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, replaceJudgeDialogRef.current)}
        className="m-auto w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Replace Judge {replacingJudge ? `(${replacingJudge.name})` : ''}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Transfers their nomination to the replacement and issues a brand-new Invite Link. The old link stops working immediately.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!replacingJudge) return
            const fd = new FormData()
            fd.set('competition_id', competition.id)
            fd.set('judge_id', replacingJudge.id)
            fd.set('name', replaceName)
            fd.set('phone', replacePhone)
            fd.set('nominator_peeler_id', replaceNominatorId)
            runAction(
              'replace-judge',
              () => replaceJudgeAction(fd),
              'Judge replaced and new Invite Link issued.',
              () => replaceJudgeDialogRef.current?.close()
            )
          }}
          className="mt-3 space-y-3"
        >
          <div>
            <label
              htmlFor="rep-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Replacement Judge Name *
            </label>
            <input
              id="rep-name"
              type="text"
              required
              value={replaceName}
              onChange={(e) => setReplaceName(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="rep-phone"
              className="block text-xs font-semibold text-slate-700"
            >
              Phone Number (optional)
            </label>
            <input
              id="rep-phone"
              type="tel"
              value={replacePhone}
              onChange={(e) => setReplacePhone(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="rep-nom"
              className="block text-xs font-semibold text-slate-700"
            >
              Nominator
            </label>
            <select
              id="rep-nom"
              value={replaceNominatorId}
              onChange={(e) => setReplaceNominatorId(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Bonus Judge (no Nominator)</option>
              {peelers.map((pe) => {
                const usedByOther =
                  nominatedPeelerIds.has(pe.id) &&
                  replacingJudge?.nominator_peeler_id !== pe.id
                return (
                  <option key={pe.id} value={pe.id} disabled={usedByOther}>
                    Nominated by {pe.name}
                  </option>
                )
              })}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isActionPending('replace-judge')}
              onClick={() => replaceJudgeDialogRef.current?.close()}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
            >
              Cancel
            </button>
            <PendingButton
              type="submit"
              pending={isActionPending('replace-judge')}
              disabled={isPending}
              pendingLabel="Replacing…"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              Replace &amp; Issue New Link
            </PendingButton>
          </div>
        </form>
      </dialog>
      </>
      ) : null}

      {tab === 'results' ? (
      <>
      {/* Confirm Close Competition Dialog (Issue #15) */}
      <dialog
        ref={closeDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, closeDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Close Competition?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Closing stops all Judge scoring. Only submitted Scorecards count towards the final Ranking; unfinished drafts are ignored. You can reopen the Competition later if needed.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={isActionPending('close-competition')}
            onClick={() => closeDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            Cancel
          </button>
          <PendingButton
            type="button"
            pending={isActionPending('close-competition')}
            disabled={isPending}
            pendingLabel="Closing…"
            onClick={() => {
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              runAction(
                'close-competition',
                () => closeCompetitionAction(fd),
                'Competition closed. Results are now final.',
                () => closeDialogRef.current?.close()
              )
            }}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            Confirm Close
          </PendingButton>
        </div>
      </dialog>

      {/* Confirm Reopen Competition Dialog (Issue #15) */}
      <dialog
        ref={reopenDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, reopenDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Reopen Competition to Judging?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Judge Invite Links will become active again so unsubmitted or reopened Judges can submit their Scorecards.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={isActionPending('reopen-competition')}
            onClick={() => reopenDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            Cancel
          </button>
          <PendingButton
            type="button"
            pending={isActionPending('reopen-competition')}
            disabled={isPending}
            pendingLabel="Reopening…"
            onClick={() => {
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              runAction(
                'reopen-competition',
                () => reopenCompetitionAction(fd),
                'Competition reopened to Judging.',
                () => reopenDialogRef.current?.close()
              )
            }}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            Confirm Reopen
          </PendingButton>
        </div>
      </dialog>
      </>
      ) : null}

      {tab === 'settings' ? (
      <>
      {/* Confirm Delete Competition Dialog (Issue #21) */}
      <dialog
        ref={deleteDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, deleteDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-rose-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-rose-900">
          Delete {competition.name}?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          This permanently deletes the Competition, all Prawns, all uploaded photos and videos, and all Judge Scorecards. This cannot be undone.
        </p>
        <form
          action={async (fd) => {
            fd.set('competition_id', competition.id)
            const res = await deleteCompetitionAction(fd)
            if (res && !res.ok) {
              deleteDialogRef.current?.close()
              setBannerError(res.error ?? 'Failed to delete Competition.')
            }
          }}
          className="mt-4 flex justify-end gap-2"
        >
          <button
            type="button"
            onClick={() => deleteDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <PendingButton
            type="submit"
            pendingLabel="Deleting…"
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            Permanently Delete
          </PendingButton>
        </form>
      </dialog>
      </>
      ) : null}

      {tab === 'setup' || tab === 'results' ? (
      <>
      {/* AI Judge Live Gemini Model Picker Dialog (Issue #33) */}
      <dialog
        ref={aiModelDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, aiModelDialogRef.current)}
        className="m-auto w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              🤖 Choose Gemini Model for Judge Robo-Prawn
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Fetched live from Gemini. Showing multimodal models capable of judging photos and videos, newest first.
            </p>
          </div>
          <a
            href="https://aistudio.google.com/usage"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Check usage &amp; limits ↗
          </a>
        </div>

        {aiModelsLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs font-medium text-slate-600"
          >
            Loading live Gemini models…
          </div>
        ) : aiModelsError ? (
          <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
            <p className="font-semibold">
              Couldn&apos;t load Gemini models: {aiModelsError}
            </p>
            <button
              type="button"
              onClick={() => void loadLiveAiModels()}
              className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800"
            >
              Retry loading models
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!selectedAiModelId) return
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              fd.set('model_id', selectedAiModelId)
              if (aiPickerMode === 'start_judging') {
                runAction(
                  'start-judging',
                  () => startJudgingAction(fd),
                  `Judging started! 🤖 Judge Robo-Prawn (${selectedAiModelId}) is now judging in the background.`,
                  () => aiModelDialogRef.current?.close()
                )
              } else if (aiPickerMode === 'start_verdict') {
                runAction(
                  'start-ai-verdict',
                  () => startAiVerdictAction(fd),
                  `🤖 Judge Robo-Prawn (${selectedAiModelId}) is now judging in the background!`,
                  () => aiModelDialogRef.current?.close()
                )
              } else {
                runAction(
                  'save-ai-model',
                  () => saveAiJudgeModelSelectionAction(fd),
                  `🤖 Selected Gemini model: ${selectedAiModelId}`,
                  () => aiModelDialogRef.current?.close()
                )
              }
            }}
            className="mt-4 space-y-4"
          >
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {aiModels.map((model) => {
                const isSelected = selectedAiModelId === model.id
                const failureWarning = aiModelFailureWarnings[model.id]
                return (
                  <label
                    key={model.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="model_id"
                      value={model.id}
                      checked={isSelected}
                      onChange={() => setSelectedAiModelId(model.id)}
                      className="mt-0.5 h-4 w-4 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {model.displayName}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {model.contextSizeLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {model.id}
                      </p>
                      <p className="mt-1 text-slate-600">{model.description}</p>
                      {failureWarning ? (
                        <p
                          data-testid={`ai-model-warning-${model.id}`}
                          className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900"
                        >
                          ⚠️ {failureWarning}
                        </p>
                      ) : null}
                    </div>
                  </label>
                )
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={
                  isActionPending('save-ai-model') ||
                  isActionPending('start-judging') ||
                  isActionPending('start-ai-verdict')
                }
                onClick={() => aiModelDialogRef.current?.close()}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
              >
                Cancel
              </button>
              <PendingButton
                type="submit"
                pending={
                  isActionPending('save-ai-model') ||
                  isActionPending('start-judging') ||
                  isActionPending('start-ai-verdict')
                }
                disabled={!selectedAiModelId || isPending}
                pendingLabel={
                  aiPickerMode === 'start_judging' ||
                  aiPickerMode === 'start_verdict'
                    ? 'Starting…'
                    : 'Saving…'
                }
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {aiPickerMode === 'start_judging'
                  ? 'Start Judging & AI Verdict'
                  : aiPickerMode === 'start_verdict'
                    ? 'Start AI Verdict'
                    : 'Save Model Selection'}
              </PendingButton>
            </div>
          </form>
        )}
      </dialog>
      </>
      ) : null}
    </div>
  )
}
