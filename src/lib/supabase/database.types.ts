
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ai_verdict_comments": {
                  Row: {
                    "comment": string,"competition_id": string,"created_at": string,"id": string,"prawn_id": string,"verdict_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string,"competition_id": string,"created_at"?: string,"id"?: string,"prawn_id": string,"verdict_id": string
                  }
                  Update: {
                    "comment"?: string,"competition_id"?: string,"created_at"?: string,"id"?: string,"prawn_id"?: string,"verdict_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_verdict_comments_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdict_comments_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdict_comments_verdict_id_fkey"
      columns: ["verdict_id"]
isOneToOne: false
      referencedRelation: "ai_verdicts"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_verdict_scores": {
                  Row: {
                    "competition_id": string,"created_at": string,"criterion_id": string,"id": string,"prawn_id": string,"value": number,"verdict_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"created_at"?: string,"criterion_id": string,"id"?: string,"prawn_id": string,"value": number,"verdict_id": string
                  }
                  Update: {
                    "competition_id"?: string,"created_at"?: string,"criterion_id"?: string,"id"?: string,"prawn_id"?: string,"value"?: number,"verdict_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_verdict_scores_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdict_scores_criterion_id_fkey"
      columns: ["criterion_id"]
isOneToOne: false
      referencedRelation: "criteria"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdict_scores_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdict_scores_verdict_id_fkey"
      columns: ["verdict_id"]
isOneToOne: false
      referencedRelation: "ai_verdicts"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_verdicts": {
                  Row: {
                    "attempt_count": number,"competition_id": string,"created_at": string,"error_message": string | null,"finished_at": string | null,"gemini_interaction_id": string | null,"id": string,"judges_seen_count": number,"model_id": string,"overall_commentary": string | null,"raw_error_code": number | null,"raw_error_message": string | null,"raw_error_status": string | null,"started_at": string,"status": string,"tokens_used": number | null,"tone": string,"top_pick_prawn_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_count"?: number,"competition_id": string,"created_at"?: string,"error_message"?: string | null,"finished_at"?: string | null,"gemini_interaction_id"?: string | null,"id"?: string,"judges_seen_count"?: number,"model_id": string,"overall_commentary"?: string | null,"raw_error_code"?: number | null,"raw_error_message"?: string | null,"raw_error_status"?: string | null,"started_at"?: string,"status": string,"tokens_used"?: number | null,"tone"?: string,"top_pick_prawn_id"?: string | null
                  }
                  Update: {
                    "attempt_count"?: number,"competition_id"?: string,"created_at"?: string,"error_message"?: string | null,"finished_at"?: string | null,"gemini_interaction_id"?: string | null,"id"?: string,"judges_seen_count"?: number,"model_id"?: string,"overall_commentary"?: string | null,"raw_error_code"?: number | null,"raw_error_message"?: string | null,"raw_error_status"?: string | null,"started_at"?: string,"status"?: string,"tokens_used"?: number | null,"tone"?: string,"top_pick_prawn_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_verdicts_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_verdicts_top_pick_prawn_id_fkey"
      columns: ["top_pick_prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    }
                  ]
                },"competition_moments": {
                  Row: {
                    "competition_id": string,"created_at": string,"id": string,"media_kind": string | null,"media_path": string | null,"mime_type": string | null,"sort_order": number,"text": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"created_at"?: string,"id"?: string,"media_kind"?: string | null,"media_path"?: string | null,"mime_type"?: string | null,"sort_order"?: number,"text"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "competition_id"?: string,"created_at"?: string,"id"?: string,"media_kind"?: string | null,"media_path"?: string | null,"mime_type"?: string | null,"sort_order"?: number,"text"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "competition_moments_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    }
                  ]
                },"competitions": {
                  Row: {
                    "active_ai_verdict_id": string | null,"ai_judge_count_in_results": boolean,"ai_judge_enabled": boolean,"ai_judge_tone": string,"ai_last_model_id": string | null,"created_at": string,"deadline": string | null,"id": string,"location_address": string | null,"location_lat": number | null,"location_lng": number | null,"location_nickname": string | null,"location_place_id": string | null,"name": string,"rules": string,"stage": string,"welcome_banner_path": string | null,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active_ai_verdict_id"?: string | null,"ai_judge_count_in_results"?: boolean,"ai_judge_enabled"?: boolean,"ai_judge_tone"?: string,"ai_last_model_id"?: string | null,"created_at"?: string,"deadline"?: string | null,"id"?: string,"location_address"?: string | null,"location_lat"?: number | null,"location_lng"?: number | null,"location_nickname"?: string | null,"location_place_id"?: string | null,"name": string,"rules"?: string,"stage"?: string,"welcome_banner_path"?: string | null,"year": number
                  }
                  Update: {
                    "active_ai_verdict_id"?: string | null,"ai_judge_count_in_results"?: boolean,"ai_judge_enabled"?: boolean,"ai_judge_tone"?: string,"ai_last_model_id"?: string | null,"created_at"?: string,"deadline"?: string | null,"id"?: string,"location_address"?: string | null,"location_lat"?: number | null,"location_lng"?: number | null,"location_nickname"?: string | null,"location_place_id"?: string | null,"name"?: string,"rules"?: string,"stage"?: string,"welcome_banner_path"?: string | null,"year"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "competitions_active_ai_verdict_id_fkey"
      columns: ["active_ai_verdict_id"]
isOneToOne: false
      referencedRelation: "ai_verdicts"
      referencedColumns: ["id"]
    }
                  ]
                },"criteria": {
                  Row: {
                    "competition_id": string,"created_at": string,"description": string,"id": string,"name": string,"sort_order": number,"weight": number
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"created_at"?: string,"description"?: string,"id"?: string,"name": string,"sort_order"?: number,"weight"?: number
                  }
                  Update: {
                    "competition_id"?: string,"created_at"?: string,"description"?: string,"id"?: string,"name"?: string,"sort_order"?: number,"weight"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "criteria_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    }
                  ]
                },"host_allowlist": {
                  Row: {
                    "created_at": string,"email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"judges": {
                  Row: {
                    "competition_id": string,"created_at": string,"entered_by_host": boolean,"excluded": boolean,"id": string,"invite_token": string,"name": string,"nominator_peeler_id": string | null,"opened_at": string | null,"phone": string,"prawn_order": NonNullable<Json>,"rules_confirmed_at": string | null,"submitted_at": string | null,"top_pick_prawn_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"created_at"?: string,"entered_by_host"?: boolean,"excluded"?: boolean,"id"?: string,"invite_token"?: string,"name": string,"nominator_peeler_id"?: string | null,"opened_at"?: string | null,"phone"?: string,"prawn_order"?: NonNullable<Json>,"rules_confirmed_at"?: string | null,"submitted_at"?: string | null,"top_pick_prawn_id"?: string | null
                  }
                  Update: {
                    "competition_id"?: string,"created_at"?: string,"entered_by_host"?: boolean,"excluded"?: boolean,"id"?: string,"invite_token"?: string,"name"?: string,"nominator_peeler_id"?: string | null,"opened_at"?: string | null,"phone"?: string,"prawn_order"?: NonNullable<Json>,"rules_confirmed_at"?: string | null,"submitted_at"?: string | null,"top_pick_prawn_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "judges_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judges_nominator_peeler_id_fkey"
      columns: ["nominator_peeler_id"]
isOneToOne: false
      referencedRelation: "peelers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "judges_top_pick_prawn_id_fkey"
      columns: ["top_pick_prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    }
                  ]
                },"peeler_past_wins": {
                  Row: {
                    "created_at": string,"id": string,"peeler_id": string,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"peeler_id": string,"year": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"peeler_id"?: string,"year"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "peeler_past_wins_peeler_id_fkey"
      columns: ["peeler_id"]
isOneToOne: false
      referencedRelation: "peelers"
      referencedColumns: ["id"]
    }
                  ]
                },"peelers": {
                  Row: {
                    "cartoon_error": string | null,"cartoon_model_id": string | null,"cartoon_portrait_path": string | null,"cartoon_status": string,"created_at": string,"id": string,"name": string,"portrait_path": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cartoon_error"?: string | null,"cartoon_model_id"?: string | null,"cartoon_portrait_path"?: string | null,"cartoon_status"?: string,"created_at"?: string,"id"?: string,"name": string,"portrait_path"?: string | null
                  }
                  Update: {
                    "cartoon_error"?: string | null,"cartoon_model_id"?: string | null,"cartoon_portrait_path"?: string | null,"cartoon_status"?: string,"created_at"?: string,"id"?: string,"name"?: string,"portrait_path"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"prawn_comments": {
                  Row: {
                    "comment": string,"competition_id": string,"hidden_in_reveal": boolean,"id": string,"judge_id": string,"prawn_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string,"competition_id": string,"hidden_in_reveal"?: boolean,"id"?: string,"judge_id": string,"prawn_id": string,"updated_at"?: string
                  }
                  Update: {
                    "comment"?: string,"competition_id"?: string,"hidden_in_reveal"?: boolean,"id"?: string,"judge_id"?: string,"prawn_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prawn_comments_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prawn_comments_judge_id_fkey"
      columns: ["judge_id"]
isOneToOne: false
      referencedRelation: "judges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prawn_comments_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    }
                  ]
                },"prawn_media": {
                  Row: {
                    "byte_size": number,"caption": string,"competition_id": string,"created_at": string,"gemini_file_name": string | null,"gemini_file_uploaded_at": string | null,"gemini_file_uri": string | null,"id": string,"kind": string,"mime_type": string,"prawn_id": string,"sort_order": number,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "byte_size"?: number,"caption"?: string,"competition_id": string,"created_at"?: string,"gemini_file_name"?: string | null,"gemini_file_uploaded_at"?: string | null,"gemini_file_uri"?: string | null,"id"?: string,"kind": string,"mime_type": string,"prawn_id": string,"sort_order"?: number,"storage_path": string
                  }
                  Update: {
                    "byte_size"?: number,"caption"?: string,"competition_id"?: string,"created_at"?: string,"gemini_file_name"?: string | null,"gemini_file_uploaded_at"?: string | null,"gemini_file_uri"?: string | null,"id"?: string,"kind"?: string,"mime_type"?: string,"prawn_id"?: string,"sort_order"?: number,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prawn_media_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prawn_media_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    }
                  ]
                },"prawns": {
                  Row: {
                    "competition_id": string,"created_at": string,"disqualified": boolean,"id": string,"label": string | null,"peeler_id": string,"tiebreak_position": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"created_at"?: string,"disqualified"?: boolean,"id"?: string,"label"?: string | null,"peeler_id": string,"tiebreak_position"?: number | null
                  }
                  Update: {
                    "competition_id"?: string,"created_at"?: string,"disqualified"?: boolean,"id"?: string,"label"?: string | null,"peeler_id"?: string,"tiebreak_position"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "prawns_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prawns_peeler_id_fkey"
      columns: ["peeler_id"]
isOneToOne: false
      referencedRelation: "peelers"
      referencedColumns: ["id"]
    }
                  ]
                },"reveal_clips": {
                  Row: {
                    "attempt_count": number,"competition_id": string,"completed_turns": number,"created_at": string,"error_message": string | null,"gemini_interaction_id": string | null,"id": string,"kind": string,"last_completed_interaction_id": string | null,"model_id": string | null,"place": number,"prawn_id": string | null,"raw_error_code": number | null,"raw_error_message": string | null,"raw_error_status": string | null,"reveal_id": string,"source_fingerprint": string,"status": string,"storage_path": string | null,"target_seconds": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_count"?: number,"competition_id": string,"completed_turns"?: number,"created_at"?: string,"error_message"?: string | null,"gemini_interaction_id"?: string | null,"id"?: string,"kind"?: string,"last_completed_interaction_id"?: string | null,"model_id"?: string | null,"place": number,"prawn_id"?: string | null,"raw_error_code"?: number | null,"raw_error_message"?: string | null,"raw_error_status"?: string | null,"reveal_id": string,"source_fingerprint": string,"status"?: string,"storage_path"?: string | null,"target_seconds": number,"updated_at"?: string
                  }
                  Update: {
                    "attempt_count"?: number,"competition_id"?: string,"completed_turns"?: number,"created_at"?: string,"error_message"?: string | null,"gemini_interaction_id"?: string | null,"id"?: string,"kind"?: string,"last_completed_interaction_id"?: string | null,"model_id"?: string | null,"place"?: number,"prawn_id"?: string | null,"raw_error_code"?: number | null,"raw_error_message"?: string | null,"raw_error_status"?: string | null,"reveal_id"?: string,"source_fingerprint"?: string,"status"?: string,"storage_path"?: string | null,"target_seconds"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reveal_clips_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reveal_clips_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reveal_clips_reveal_id_fkey"
      columns: ["reveal_id"]
isOneToOne: false
      referencedRelation: "reveals"
      referencedColumns: ["id"]
    }
                  ]
                },"reveal_lines": {
                  Row: {
                    "audio_error": string | null,"audio_path": string | null,"audio_status": string,"beat_key": string,"competition_id": string,"created_at": string,"edited_by_host": boolean,"id": string,"model_id": string | null,"reveal_id": string,"source_fingerprint": string,"text": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audio_error"?: string | null,"audio_path"?: string | null,"audio_status"?: string,"beat_key": string,"competition_id": string,"created_at"?: string,"edited_by_host"?: boolean,"id"?: string,"model_id"?: string | null,"reveal_id": string,"source_fingerprint": string,"text": string,"updated_at"?: string
                  }
                  Update: {
                    "audio_error"?: string | null,"audio_path"?: string | null,"audio_status"?: string,"beat_key"?: string,"competition_id"?: string,"created_at"?: string,"edited_by_host"?: boolean,"id"?: string,"model_id"?: string | null,"reveal_id"?: string,"source_fingerprint"?: string,"text"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reveal_lines_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reveal_lines_reveal_id_fkey"
      columns: ["reveal_id"]
isOneToOne: false
      referencedRelation: "reveals"
      referencedColumns: ["id"]
    }
                  ]
                },"reveals": {
                  Row: {
                    "briefing_error": string | null,"briefing_fingerprint": string | null,"briefing_status": string,"competition_id": string,"created_at": string,"error_message": string | null,"id": string,"location_briefing": string | null,"plan_fingerprint": string,"song_error": string | null,"song_fingerprint": string | null,"song_lyrics": string | null,"song_path": string | null,"song_run_id": string | null,"song_source": string | null,"song_status": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "briefing_error"?: string | null,"briefing_fingerprint"?: string | null,"briefing_status"?: string,"competition_id": string,"created_at"?: string,"error_message"?: string | null,"id"?: string,"location_briefing"?: string | null,"plan_fingerprint": string,"song_error"?: string | null,"song_fingerprint"?: string | null,"song_lyrics"?: string | null,"song_path"?: string | null,"song_run_id"?: string | null,"song_source"?: string | null,"song_status"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "briefing_error"?: string | null,"briefing_fingerprint"?: string | null,"briefing_status"?: string,"competition_id"?: string,"created_at"?: string,"error_message"?: string | null,"id"?: string,"location_briefing"?: string | null,"plan_fingerprint"?: string,"song_error"?: string | null,"song_fingerprint"?: string | null,"song_lyrics"?: string | null,"song_path"?: string | null,"song_run_id"?: string | null,"song_source"?: string | null,"song_status"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reveals_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: true
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    }
                  ]
                },"scores": {
                  Row: {
                    "competition_id": string,"criterion_id": string,"id": string,"judge_id": string,"prawn_id": string,"updated_at": string,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "competition_id": string,"criterion_id": string,"id"?: string,"judge_id": string,"prawn_id": string,"updated_at"?: string,"value": number
                  }
                  Update: {
                    "competition_id"?: string,"criterion_id"?: string,"id"?: string,"judge_id"?: string,"prawn_id"?: string,"updated_at"?: string,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "scores_competition_id_fkey"
      columns: ["competition_id"]
isOneToOne: false
      referencedRelation: "competitions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scores_criterion_id_fkey"
      columns: ["criterion_id"]
isOneToOne: false
      referencedRelation: "criteria"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scores_judge_id_fkey"
      columns: ["judge_id"]
isOneToOne: false
      referencedRelation: "judges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scores_prawn_id_fkey"
      columns: ["prawn_id"]
isOneToOne: false
      referencedRelation: "prawns"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "can_judge_read_media":
{ Args: { "p_storage_path": string }; Returns: boolean
                           },
"host_storage_bytes_used":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"host_swap_prawn_peelers":
{ Args: { "p_competition_id": string,"p_peeler_a": string,"p_peeler_b": string,"p_prawn_a": string,"p_prawn_b": string }; Returns: undefined
                           },
"is_host":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"judge_confirm_rules":
{ Args: { "p_token": string }; Returns: Json
                           },
"judge_get_session":
{ Args: { "p_token": string }; Returns: Json
                           },
"judge_save_comment":
{ Args: { "p_comment": string,"p_prawn_id": string,"p_token": string }; Returns: Json
                           },
"judge_save_score":
{ Args: { "p_criterion_id": string,"p_prawn_id": string,"p_token": string,"p_value": number }; Returns: Json
                           },
"judge_set_top_pick":
{ Args: { "p_prawn_id": string,"p_token": string }; Returns: Json
                           },
"judge_submit_scorecard":
{ Args: { "p_chosen_top_pick_prawn_id"?: string,"p_token": string }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
