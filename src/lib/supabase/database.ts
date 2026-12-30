import type {
  AiJudgeTone,
  AiVerdictStatus,
  CompetitionMomentMediaKind,
  CompetitionStage,
  PeelerCartoonStatus,
  PrawnMedia,
} from '@/lib/competition/domain'
import type {
  RevealAudioStatus,
  RevealBriefingStatus,
  RevealClipKind,
  RevealClipStatus,
  RevealSongSource,
  RevealSongStatus,
  RevealStatus,
} from '@/lib/competition/reveal'
import type { Database as GeneratedDatabase } from './database.types'

/**
 * Columns that are `text` with a CHECK constraint in Postgres, so the generated types
 * only know `string`. Their Row types are narrowed to the domain unions here (the
 * generated file is never hand-edited). Insert / Update keep the generated `string`.
 */
interface RowOverrides {
  competitions: { stage: CompetitionStage; ai_judge_tone: AiJudgeTone }
  peelers: { cartoon_status: PeelerCartoonStatus }
  prawn_media: { kind: PrawnMedia['kind'] }
  ai_verdicts: { status: AiVerdictStatus; tone: AiJudgeTone }
  competition_moments: { media_kind: CompetitionMomentMediaKind | null }
  reveals: {
    status: RevealStatus
    briefing_status: RevealBriefingStatus
    song_status: RevealSongStatus
    song_source: RevealSongSource | null
  }
  reveal_lines: { audio_status: RevealAudioStatus }
  reveal_clips: { status: RevealClipStatus; kind: RevealClipKind }
}

type GeneratedTables = GeneratedDatabase['public']['Tables']

type NarrowedTables = {
  [T in keyof GeneratedTables]: Omit<GeneratedTables[T], 'Row'> & {
    Row: T extends keyof RowOverrides
      ? Omit<GeneratedTables[T]['Row'], keyof RowOverrides[T]> & RowOverrides[T]
      : GeneratedTables[T]['Row']
  }
}

export type Database = Omit<GeneratedDatabase, 'public'> & {
  public: Omit<GeneratedDatabase['public'], 'Tables'> & {
    Tables: NarrowedTables
  }
}
