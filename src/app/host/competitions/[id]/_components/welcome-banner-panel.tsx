'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import {
  acceptWelcomeBannerDraftAction,
  discardWelcomeBannerDraftAction,
  generateWelcomeBannerDraftAction,
} from '@/app/host/actions/banner'
import { removeWelcomeBannerAction } from '@/app/host/actions/competition'
import {
  MAX_BANNER_PEELERS,
  MAX_BANNER_PROMPT_CHARS,
  MAX_BANNER_REFERENCES,
  MAX_BANNER_TAGLINE_CHARS,
  findReigningChampion,
  generateBannerReferenceStoragePath,
} from '@/lib/competition/banner'
import { sanitizeAndShrinkPhoto } from '@/lib/media/sanitize-photo'
import { createClient } from '@/lib/supabase/client'
import { useHostCompetition } from './host-competition-context'

/** Optional Welcome Banner (Issue #27, SPEC-v11 and SPEC-v12): upload one, or have AI draw it. */
export function WelcomeBannerPanel() {
  const {
    competition,
    isPending,
    uploadingBanner,
    isActionPending,
    runAction,
    handleWelcomeBannerUpload,
  } = useHostCompetition()

  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Welcome Banner (optional)
          </h2>
          <p className="text-xs text-slate-600">
            Shown at the top of the Judge welcome screen. Upload your own or
            generate one with AI. Served via a private expiring link.
            Editable in any stage.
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
                'Welcome Banner removed.',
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
          {competition.welcome_banner_path ? 'Replace Banner' : 'Upload Banner'}
        </PendingButton>
      </form>

      <BannerGenerator />
    </div>
  )
}

interface Reference {
  id: string
  file: File
}

function BannerGenerator() {
  const { competition, isPending, uploadingBanner, geminiApiKeyConfigured } =
    useHostCompetition()
  const { personalisation, fields } = useBannerPersonalisation()
  const router = useRouter()
  const [description, setDescription] = useState('')
  const [includeText, setIncludeText] = useState(true)
  const [includeTagline, setIncludeTagline] = useState(false)
  const [tagline, setTagline] = useState('')
  const [change, setChange] = useState('')
  const [references, setReferences] = useState<Reference[]>([])
  const [draft, setDraft] = useState<{ path: string; url: string } | null>(null)
  const [busy, setBusy] = useState<
    'generating' | 'changing' | 'accepting' | 'discarding' | null
  >(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const disabled = busy !== null || isPending || uploadingBanner

  async function run(kind: NonNullable<typeof busy>, task: () => Promise<void>) {
    if (busy) return
    setBusy(kind)
    setError(null)
    setSuccess(null)
    try {
      await task()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  function addReferences(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'))
    const room = MAX_BANNER_REFERENCES - references.length
    setError(
      images.length > room
        ? `Attach no more than ${MAX_BANNER_REFERENCES} reference images.`
        : null,
    )
    setReferences([
      ...references,
      ...images.slice(0, room).map((file) => ({ id: crypto.randomUUID(), file })),
    ])
  }

  function generate() {
    return run('generating', async () => {
      const bucket = createClient().storage.from('prawn-media')
      const uploaded: string[] = []
      try {
        for (const { file } of references) {
          const { blob, mimeType } = await sanitizeAndShrinkPhoto(file)
          const path = generateBannerReferenceStoragePath({
            competitionId: competition.id,
            randomId: crypto.randomUUID(),
          })
          const { error: uploadErr } = await bucket.upload(path, blob, {
            contentType: mimeType,
          })
          if (uploadErr) throw new Error(uploadErr.message)
          uploaded.push(path)
        }
        const res = await generateWelcomeBannerDraftAction({
          competitionId: competition.id,
          hostPrompt: description,
          includeText,
          tagline: includeTagline ? tagline : '',
          referencePaths: uploaded,
          personalisation,
        })
        if (!res.ok || !res.draftPath || !res.previewUrl) {
          throw new Error(res.error ?? 'Could not generate a banner.')
        }
        setDraft({ path: res.draftPath, url: res.previewUrl })
      } finally {
        // The action deletes references too; this covers it never being reached.
        if (uploaded.length > 0) await bucket.remove(uploaded)
      }
    })
  }

  function applyChange(draftPath: string) {
    return run('changing', async () => {
      const res = await generateWelcomeBannerDraftAction({
        competitionId: competition.id,
        hostPrompt: '',
        includeText,
        tagline: '',
        referencePaths: [],
        personalisation,
        edit: { draftPath, change },
      })
      if (!res.ok || !res.draftPath || !res.previewUrl) {
        throw new Error(res.error ?? 'Could not change the banner.')
      }
      setDraft({ path: res.draftPath, url: res.previewUrl })
      setChange('')
    })
  }

  function accept(draftPath: string) {
    return run('accepting', async () => {
      const res = await acceptWelcomeBannerDraftAction({
        competitionId: competition.id,
        draftPath,
      })
      if (!res.ok) throw new Error(res.error ?? 'Could not use that banner.')
      setDraft(null)
      setSuccess('Welcome Banner updated.')
      router.refresh()
    })
  }

  function discard(draftPath: string) {
    return run('discarding', async () => {
      const res = await discardWelcomeBannerDraftAction({
        competitionId: competition.id,
        draftPath,
      })
      if (!res.ok) throw new Error(res.error ?? 'Could not discard that banner.')
      setDraft(null)
    })
  }

  return (
    <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
      <h3 className="text-xs font-bold text-slate-900">✨ Generate with AI</h3>
      <p className="mt-0.5 text-xs text-slate-600">
        Everything here is optional. Judges see the banner, including any
        cartoons and crown you tick, so don&apos;t include anything that shows who
        peeled which prawn.
      </p>

      <label
        htmlFor="banner-description"
        className="mt-3 block text-xs font-semibold text-slate-700"
      >
        Describe the banner
      </label>
      <textarea
        id="banner-description"
        rows={2}
        maxLength={MAX_BANNER_PROMPT_CHARS}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="e.g. a backyard Christmas lunch at sunset, retro poster style"
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
      />

      {fields}

      <label
        htmlFor="banner-references"
        className="mt-3 block text-xs font-semibold text-slate-700"
      >
        Reference images (up to {MAX_BANNER_REFERENCES}, such as a logo or the
        venue; deleted after generating)
      </label>
      <input
        id="banner-references"
        type="file"
        accept="image/*"
        multiple
        disabled={references.length >= MAX_BANNER_REFERENCES}
        onChange={(e) => {
          addReferences(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
        className="mt-1 block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
      />
      {references.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {references.map((reference) => (
            <li
              key={reference.id}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5"
            >
              <ReferenceThumbnail file={reference.file} />
              <button
                type="button"
                disabled={busy !== null}
                aria-label={`Remove ${reference.file.name}`}
                onClick={() =>
                  setReferences(references.filter((r) => r.id !== reference.id))
                }
                className="text-xs font-semibold text-rose-700 hover:underline disabled:opacity-60"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={includeText}
          onChange={(e) => setIncludeText(e.target.checked)}
          className="accent-amber-600"
        />
        Write the competition name and year in the picture
      </label>

      <label className="mt-2 flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={includeTagline}
          onChange={(e) => setIncludeTagline(e.target.checked)}
          className="accent-amber-600"
        />
        Write a tagline in the picture
      </label>
      {includeTagline ? (
        <input
          type="text"
          aria-label="Tagline"
          maxLength={MAX_BANNER_TAGLINE_CHARS}
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          placeholder="e.g. 90 seconds. No hands. Pure skill."
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
        />
      ) : null}

      <PendingButton
        type="button"
        pending={busy === 'generating'}
        disabled={disabled || !geminiApiKeyConfigured}
        pendingLabel="Drawing…"
        onClick={() => void generate()}
        className="mt-3 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
      >
        {draft ? 'Generate again' : 'Generate banner'}
      </PendingButton>
      {!geminiApiKeyConfigured ? (
        <p className="mt-1 text-xs text-slate-500">
          Add GEMINI_API_KEY on the server to generate banners. Uploading still
          works.
        </p>
      ) : null}

      <div aria-live="polite">
        {busy === 'generating' || busy === 'changing' ? (
          <p className="mt-2 text-xs text-slate-600">
            Drawing your banner. This usually takes under a minute.
          </p>
        ) : null}
        {error ? (
          <p className="mt-2 text-xs font-medium text-rose-700">{error}</p>
        ) : null}
        {success ? (
          <p className="mt-2 text-xs font-medium text-emerald-700">{success}</p>
        ) : null}

        {draft ? (
          <div className="mt-3 rounded-xl border border-slate-200 bg-white p-2">
            <p className="text-xs font-semibold text-slate-700">
              New banner (only you can see it). Check any lettering before using
              it.
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={draft.url}
              alt="Generated Welcome Banner draft"
              className="mt-2 block aspect-video w-full rounded-lg bg-slate-950 object-contain"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <PendingButton
                type="button"
                pending={busy === 'accepting'}
                disabled={disabled}
                pendingLabel="Saving…"
                onClick={() => void accept(draft.path)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                Use this banner
              </PendingButton>
              <PendingButton
                type="button"
                pending={busy === 'discarding'}
                disabled={disabled}
                pendingLabel="Discarding…"
                onClick={() => void discard(draft.path)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Discard
              </PendingButton>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (change.trim() && !disabled) void applyChange(draft.path)
              }}
              className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-end"
            >
              <label className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
                Change something
                <input
                  type="text"
                  value={change}
                  maxLength={MAX_BANNER_PROMPT_CHARS}
                  onChange={(e) => setChange(e.target.value)}
                  placeholder="e.g. make it sunnier"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-normal text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </label>
              <PendingButton
                type="submit"
                pending={busy === 'changing'}
                disabled={disabled || !change.trim()}
                pendingLabel="Changing…"
                className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                Apply change
              </PendingButton>
            </form>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Likenesses get less reliable beyond this many faces in one picture. */
const FACES_DRAWN_WELL = 4

/**
 * The "Personalise it" checkboxes (SPEC-v12): what they show, and what to send. Until the
 * Host touches a Peeler's box, it follows whether they have a Prawn in this Competition.
 */
function useBannerPersonalisation() {
  const { competition, peelers, prawns, pastWins } = useHostCompetition()
  const [picks, setPicks] = useState<Record<string, boolean>>({})
  const [includeLocation, setIncludeLocation] = useState(true)
  const [includeRules, setIncludeRules] = useState(false)
  const [crown, setCrown] = useState(false)

  const competing = new Set(prawns.map((p) => p.peeler_id))
  const drawn = peelers.filter((p) => p.cartoon_portrait_url)
  const undrawn = peelers.filter((p) => !p.cartoon_portrait_url)
  const peelerIds = drawn
    .filter((p) => picks[p.id] ?? competing.has(p.id))
    .slice(0, MAX_BANNER_PEELERS)
    .map((p) => p.id)
  const ticked = new Set(peelerIds)
  const full = peelerIds.length >= MAX_BANNER_PEELERS

  const champion = findReigningChampion(pastWins, competition.year)
  const championName = peelers.find((p) => p.id === champion?.peeler_id)?.name
  const canCrown = champion !== null && ticked.has(champion.peeler_id)
  const nickname = competition.location_nickname?.trim()
  const hasRules = Boolean(competition.rules?.trim())

  const personalisation = {
    peelerIds,
    includeLocation: includeLocation && Boolean(nickname),
    includeRules: includeRules && hasRules,
    crownChampion: crown && canCrown,
  }

  const fields = (
    <fieldset className="mt-3">
      <legend className="text-xs font-semibold text-slate-700">Personalise it</legend>

      {drawn.length > 0 ? (
        <ul className="mt-1 flex flex-wrap gap-2">
          {drawn.map((peeler) => (
            <li key={peeler.id}>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-2 text-xs text-slate-700 has-checked:border-amber-500">
                <input
                  type="checkbox"
                  checked={ticked.has(peeler.id)}
                  disabled={full && !ticked.has(peeler.id)}
                  onChange={(e) => setPicks({ ...picks, [peeler.id]: e.target.checked })}
                  className="accent-amber-600"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={peeler.cartoon_portrait_url ?? undefined}
                  alt=""
                  loading="lazy"
                  className="h-10 w-10 rounded object-cover"
                />
                {peeler.name}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-slate-600">
          Peelers can be drawn into the banner once they have a Cartoon Portrait.
        </p>
      )}
      {drawn.length > 0 && undrawn.length > 0 ? (
        <p className="mt-1 text-xs text-slate-500">
          No cartoon yet: {undrawn.map((p) => p.name).join(', ')}.
        </p>
      ) : null}
      {peelerIds.length > FACES_DRAWN_WELL ? (
        <p className="mt-1 text-xs text-amber-800">
          With more than {FACES_DRAWN_WELL} Peelers, some may look less like themselves.
        </p>
      ) : null}

      <div className="mt-2 space-y-1.5">
        <PersonaliseOption
          label={
            champion && championName
              ? `Crown the reigning champion (${championName}, ${champion.year})`
              : 'Crown the reigning champion'
          }
          checked={personalisation.crownChampion}
          onChange={setCrown}
          unavailable={
            !champion
              ? 'No Past Win from an earlier year'
              : canCrown
                ? null
                : 'Tick their cartoon first'
          }
        />
        <PersonaliseOption
          label={nickname ? `Set it at ${nickname}` : 'Set it at the Location'}
          checked={personalisation.includeLocation}
          onChange={setIncludeLocation}
          unavailable={nickname ? null : 'Add a Location Nickname first'}
        />
        <PersonaliseOption
          label="Take ideas from the Rules (none of the words are written)"
          checked={personalisation.includeRules}
          onChange={setIncludeRules}
          unavailable={hasRules ? null : 'Save some Rules first'}
        />
      </div>
    </fieldset>
  )

  return { personalisation, fields }
}

function PersonaliseOption({
  label,
  checked,
  onChange,
  unavailable,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Why the option cannot be ticked, or null when it can. */
  unavailable: string | null
}) {
  return (
    <label className="flex items-start gap-2 text-xs text-slate-700">
      <input
        type="checkbox"
        checked={checked}
        disabled={unavailable !== null}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 accent-amber-600"
      />
      <span>
        {label}
        {unavailable ? <span className="text-slate-500"> · {unavailable}</span> : null}
      </span>
    </label>
  )
}

/** The object URL lives exactly as long as the thumbnail is on screen. */
function ReferenceThumbnail({ file }: { file: File }) {
  const attach = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return
      const url = URL.createObjectURL(file)
      img.src = url
      return () => URL.revokeObjectURL(url)
    },
    [file],
  )
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={attach} alt={file.name} className="h-12 w-12 rounded object-cover" />
}
