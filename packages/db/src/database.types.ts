/**
 * Tipos do banco no formato esperado por @supabase/supabase-js.
 *
 * Mantidos manualmente em sincronia com `supabase/migrations` porque a geração
 * automática (`pnpm --filter @leadstudio/db gen:types`) requer a stack Supabase
 * (Docker). Pendência registrada: substituir pelo arquivo gerado no CI.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type OrgRoleEnum = "admin" | "manager" | "developer" | "sales"
export type LeadSourceEnum = "google_places" | "openstreetmap" | "instagram" | "manual" | "import" | "form"
export type StageKindEnum =
  | "new"
  | "analysis"
  | "qualified"
  | "prototype_in_progress"
  | "prototype_done"
  | "proposal_ready"
  | "proposal_sent"
  | "negotiation"
  | "won"
  | "site_published"
  | "lost"
export type ContactKindEnum = "phone" | "email" | "whatsapp" | "instagram" | "website" | "other"
export type ConsentStatusEnum = "unknown" | "granted" | "denied"
export type GenerationStatusEnum = "queued" | "running" | "succeeded" | "failed" | "canceled"
export type PrototypeStatusEnum = "generating" | "draft" | "published" | "archived"
export type IntegrationProvider = "ga4" | "gtm" | "google_ads" | "meta_pixel" | "tiktok_pixel" | "clarity" | "hotjar"
export type DomainStatus = "pending" | "verifying" | "active" | "failed"
export type SiteConversion = "whatsapp" | "phone" | "email" | "form" | "cta" | "map"
export type BillingInterval = "month" | "year"
export type SubscriptionStatus = "pending" | "incomplete" | "trialing" | "active" | "past_due" | "unpaid" | "paused" | "canceled" | "incomplete_expired"
export type ProposalChannel = "email" | "whatsapp"
export type TagColor = "neutral" | "primary" | "success" | "warning" | "danger" | "violet"

type Rel<Name extends string, Col extends string, Ref extends string, One extends boolean = false> = {
  foreignKeyName: Name
  columns: [Col]
  isOneToOne: One
  referencedRelation: Ref
  referencedColumns: ["id"]
}

export type LeadRow = {
  id: string
  organization_id: string
  name: string
  normalized_name: string | null
  category: string | null
  niche: string | null
  website_url: string | null
  has_website: boolean
  phone_e164: string | null
  phone_display: string | null
  email: string | null
  address: string | null
  city: string | null
  state: string | null
  latitude: number | null
  longitude: number | null
  rating: number | null
  ratings_count: number | null
  google_maps_url: string | null
  source: LeadSourceEnum
  opportunity_score: number
  score_breakdown: Json
  score_version: number
  owner_id: string | null
  do_not_contact: boolean
  created_by: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

type LeadEditable = Partial<
  Pick<
    LeadRow,
    | "name"
    | "category"
    | "niche"
    | "website_url"
    | "phone_e164"
    | "phone_display"
    | "email"
    | "address"
    | "city"
    | "state"
    | "latitude"
    | "longitude"
    | "rating"
    | "ratings_count"
    | "google_maps_url"
    | "opportunity_score"
    | "score_breakdown"
    | "score_version"
    | "owner_id"
    | "do_not_contact"
    | "deleted_at"
  >
>

export interface Database {
  __InternalSupabase: { PostgrestVersion: "12.2" }
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string
          name: string
          slug: string
          require_mfa: boolean
          prospecting_monthly_limit: number
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: { name?: string; require_mfa?: boolean }
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          email: string
          full_name: string | null
          avatar_path: string | null
          locale: string
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: { full_name?: string | null; avatar_path?: string | null; locale?: string }
        Relationships: []
      }
      organization_members: {
        Row: {
          organization_id: string
          user_id: string
          role: OrgRoleEnum
          invited_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          id: string
          organization_id: string
          email: string
          role: OrgRoleEnum
          invited_by: string | null
          expires_at: string
          accepted_at: string | null
          accepted_by: string | null
          revoked_at: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      audit_logs: {
        Row: {
          id: number
          organization_id: string | null
          actor_id: string | null
          action: string
          entity_type: string | null
          entity_id: string | null
          metadata: Json
          ip: string | null
          user_agent: string | null
          request_id: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_profiles_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: LeadRow
        Insert: LeadEditable & { organization_id: string; name: string; source?: LeadSourceEnum }
        Update: LeadEditable
        Relationships: []
      }
      lead_sources: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          provider: LeadSourceEnum
          external_id: string
          raw_payload: Json
          fetched_at: string
          expires_at: string | null
        }
        Insert: never
        Update: never
        Relationships: [Rel<"lead_sources_organization_id_lead_id_fkey", "lead_id", "leads">]
      }
      lead_contacts: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          kind: ContactKindEnum
          value: string
          label: string | null
          is_primary: boolean
          consent_status: ConsentStatusEnum
      generation_status: GenerationStatusEnum
      prototype_status: PrototypeStatusEnum
          consent_at: string | null
          created_at: string
        }
        Insert: {
          organization_id: string
          lead_id: string
          kind: ContactKindEnum
          value: string
          label?: string | null
          is_primary?: boolean
          consent_status?: ConsentStatusEnum
          consent_at?: string | null
        }
        Update: {
          kind?: ContactKindEnum
          value?: string
          label?: string | null
          is_primary?: boolean
          consent_status?: ConsentStatusEnum
          consent_at?: string | null
        }
        Relationships: [Rel<"lead_contacts_organization_id_lead_id_fkey", "lead_id", "leads">]
      }
      tags: {
        Row: { id: string; organization_id: string; name: string; color: TagColor; created_at: string }
        Insert: { organization_id: string; name: string; color?: TagColor }
        Update: { name?: string; color?: TagColor }
        Relationships: []
      }
      lead_tags: {
        Row: { organization_id: string; lead_id: string; tag_id: string; created_at: string }
        Insert: { organization_id: string; lead_id: string; tag_id: string }
        Update: never
        Relationships: [
          Rel<"lead_tags_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"lead_tags_organization_id_tag_id_fkey", "tag_id", "tags">,
        ]
      }
      lead_notes: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          author_id: string | null
          body: string
          created_at: string
          updated_at: string
        }
        Insert: { organization_id: string; lead_id: string; author_id: string; body: string }
        Update: { body?: string }
        Relationships: [
          Rel<"lead_notes_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"lead_notes_author_id_fkey", "author_id", "profiles">,
        ]
      }
      lead_activities: {
        Row: {
          id: number
          organization_id: string
          lead_id: string
          actor_id: string | null
          type: string
          payload: Json
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          Rel<"lead_activities_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"lead_activities_actor_id_fkey", "actor_id", "profiles">,
        ]
      }
      pipeline_stages: {
        Row: {
          id: string
          organization_id: string
          kind: StageKindEnum | null
          name: string
          position: number
          color: TagColor
          created_at: string
        }
        Insert: never
        Update: { name?: string; color?: TagColor }
        Relationships: []
      }
      pipeline_cards: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          stage_id: string
          position: number
          entered_stage_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          Rel<"pipeline_cards_organization_id_lead_id_fkey", "lead_id", "leads", true>,
          Rel<"pipeline_cards_organization_id_stage_id_fkey", "stage_id", "pipeline_stages">,
        ]
      }
      reminders: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          user_id: string
          remind_at: string
          note: string
          done_at: string | null
          created_by: string | null
          created_at: string
        }
        Insert: { organization_id: string; lead_id: string; user_id: string; remind_at: string; note: string }
        Update: { remind_at?: string; note?: string; done_at?: string | null }
        Relationships: [Rel<"reminders_organization_id_lead_id_fkey", "lead_id", "leads">]
      }
      prospecting_searches: {
        Row: {
          id: string
          organization_id: string
          user_id: string | null
          provider: LeadSourceEnum
          params: Json
          status: "pending" | "completed" | "failed"
          from_cache: boolean
          results_count: number | null
          imported_count: number
          error_code: string | null
          created_at: string
          completed_at: string | null
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prospecting_searches_user_id_fkey", "user_id", "profiles">]
      }
      usage_records: {
        Row: {
          id: number
          organization_id: string
          user_id: string | null
          kind: string
          units: number
          cost_micros: number
          reference_id: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      generation_jobs: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          prototype_id: string | null
          kind: "site"
          engine: "ai" | "template"
          guidelines: Json
          status: GenerationStatusEnum
          current_step: string | null
          steps: Json
          input: Json
          attempts: number
          cost_micros: number
          error_code: string | null
          error_message: string | null
          idempotency_key: string
          requested_by: string | null
          heartbeat_at: string | null
          started_at: string | null
          finished_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          Rel<"generation_jobs_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"generation_jobs_requested_by_fkey", "requested_by", "profiles">,
        ]
      }
      prototypes: {
        Row: {
          id: string
          organization_id: string
          lead_id: string | null
          name: string
          status: PrototypeStatusEnum
          schema_version: number
          theme: Json
          globals: Json
          draft_revision: number
          current_version_id: string | null
          business: Json
          language: "pt-BR" | "en-US" | "es-ES"
          settings: Json
          site_slug: string | null
          published_version_id: string | null
          published_at: string | null
          billing_required: boolean
          billing_plan_id: string | null
          catalog_agency_access: boolean
          client_advanced_editor_at: string | null
          client_advanced_editor_by: string | null
          created_by: string | null
          deleted_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototypes_organization_id_lead_id_fkey", "lead_id", "leads">]
      }
      catalog_items: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          name: string
          category: string
          summary: string
          description: string
          price: string
          image_asset_id: string | null
          visible: boolean
          position: number
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      notifications: {
        Row: {
          id: string
          organization_id: string
          kind: string
          audience: "team" | "billing"
          title: string
          body: string | null
          link: string | null
          actor_id: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      notification_reads: {
        Row: { notification_id: string; user_id: string; read_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      site_clients: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          email: string
          name: string
          user_id: string | null
          invited_by: string | null
          accepted_at: string | null
          revoked_at: string | null
          checkout_session_id: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      billing_accounts: {
        Row: {
          organization_id: string
          stripe_account_id: string | null
          charges_enabled: boolean
          payouts_enabled: boolean
          details_submitted: boolean
          grace_days: number
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      landing_settings: {
        Row: {
          id: boolean
          integrations: Json
          scripts: Json
          analytics: boolean
          updated_by: string | null
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      intake_forms: {
        Row: {
          organization_id: string
          enabled: boolean
          plan_id: string | null
          headline: string | null
          intro: string | null
          updated_by: string | null
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      billing_plans: {
        Row: {
          id: string
          organization_id: string
          name: string
          description: string
          amount_cents: number
          setup_fee_cents: number
          trial_days: number
          currency: string
          billing_interval: BillingInterval
          active: boolean
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      subscriptions: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          lead_id: string | null
          plan_id: string | null
          status: SubscriptionStatus
          stripe_checkout_session_id: string | null
          stripe_subscription_id: string | null
          stripe_customer_id: string | null
          amount_cents: number
          currency: string
          billing_interval: BillingInterval
          customer_name: string | null
          customer_email: string | null
          current_period_end: string | null
          cancel_at_period_end: boolean
          trial_end: string | null
          canceled_at: string | null
          activated_at: string | null
          grace_until: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          Rel<"subscriptions_organization_id_prototype_id_fkey", "prototype_id", "prototypes">,
          Rel<"subscriptions_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"subscriptions_organization_id_plan_id_fkey", "plan_id", "billing_plans">,
        ]
      }
      billing_invoices: {
        Row: {
          id: string
          organization_id: string
          subscription_id: string | null
          stripe_invoice_id: string
          status: "draft" | "open" | "paid" | "uncollectible" | "void"
          amount_due_cents: number
          amount_paid_cents: number
          fee_cents: number
          currency: string
          number: string | null
          hosted_invoice_url: string | null
          attempt_count: number
          period_start: string | null
          period_end: string | null
          due_at: string | null
          paid_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"billing_invoices_organization_id_subscription_id_fkey", "subscription_id", "subscriptions">]
      }
      proposal_templates: {
        Row: {
          id: string
          organization_id: string
          name: string
          email_subject: string
          email_body: string
          whatsapp_body: string
          is_default: boolean
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      proposals: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          prototype_id: string | null
          template_id: string | null
          plan_id: string | null
          share_link_id: string | null
          channel: ProposalChannel
          recipient: string
          subject: string | null
          body: string
          sent_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          Rel<"proposals_organization_id_lead_id_fkey", "lead_id", "leads">,
          Rel<"proposals_organization_id_prototype_id_fkey", "prototype_id", "prototypes">,
        ]
      }
      prototype_domains: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          hostname: string
          status: DomainStatus
          verification_token: string
          verified_at: string | null
          last_checked_at: string | null
          last_error: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_domains_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      site_events: {
        Row: {
          id: number
          organization_id: string
          prototype_id: string
          occurred_at: string
          kind: "pageview" | "engagement" | "click" | "conversion"
          visitor: string
          path: string
          source: string | null
          referrer_host: string | null
          utm_source: string | null
          utm_medium: string | null
          utm_campaign: string | null
          device: "mobile" | "tablet" | "desktop" | null
          browser: string | null
          os: string | null
          country: string | null
          region: string | null
          city: string | null
          lat: number | null
          lon: number | null
          viewport_w: number | null
          duration_ms: number | null
          scroll_pct: number | null
          x: number | null
          y: number | null
          page_h: number | null
          target: string | null
          conversion: SiteConversion | null
        }
        Insert: never
        Update: never
        Relationships: [Rel<"site_events_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      prototype_assets: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          storage_path: string
          mime: "image/webp" | "image/jpeg" | "image/png"
          bytes: number
          width: number
          height: number
          created_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_assets_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      prototype_integrations: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          provider: IntegrationProvider
          config: Json
          enabled: boolean
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_integrations_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      prototype_scripts: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          name: string
          placement: "head" | "body_end"
          content: string
          allowed_origins: string[]
          enabled: boolean
          approved_by: string | null
          approved_at: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_scripts_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      generation_guidelines: {
        Row: {
          id: string
          organization_id: string
          title: string
          description: string | null
          content: string
          segments: string[]
          enabled: boolean
          source: "text" | "file"
          source_filename: string | null
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      prototype_share_links: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          expires_at: string | null
          revoked_at: string | null
          view_count: number
          last_viewed_at: string | null
          created_by: string | null
          created_at: string
          /** Token cifrado pelo servidor do app (só ele tem a chave). */
          token_ciphertext: string | null
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_share_links_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      prototype_pages: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          path: string
          title: string
          position: number
          content: Json
          seo: Json
          revision: number
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_pages_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      prototype_versions: {
        Row: {
          id: string
          organization_id: string
          prototype_id: string
          number: number
          snapshot: Json
          schema_version: number
          reason: "generation" | "template" | "manual" | "autosave" | "publish" | "restore"
          created_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"prototype_versions_organization_id_prototype_id_fkey", "prototype_id", "prototypes">]
      }
      ai_generations: {
        Row: {
          id: number
          organization_id: string
          job_id: string
          step: string
          attempt: number
          provider: string
          model: string
          prompt_id: string
          prompt_version: number
          prompt_hash: string
          input_tokens: number
          output_tokens: number
          cache_read_tokens: number
          cost_micros: number
          latency_ms: number
          stop_reason: string | null
          output: Json | null
          validation_errors: Json | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: [Rel<"ai_generations_organization_id_job_id_fkey", "job_id", "generation_jobs">]
      }
    }
    Views: Record<never, never>
    Functions: {
      my_organizations: {
        Args: Record<never, never>
        Returns: { id: string; name: string; slug: string; role: OrgRoleEnum; require_mfa: boolean }[]
      }
      create_organization: {
        Args: { p_name: string; p_slug: string }
        Returns: Database["public"]["Tables"]["organizations"]["Row"]
      }
      update_organization: {
        Args: { p_org: string; p_name: string; p_require_mfa: boolean }
        Returns: Database["public"]["Tables"]["organizations"]["Row"]
      }
      delete_organization: { Args: { p_org: string; p_confirm_slug: string }; Returns: undefined }
      create_invitation: {
        Args: { p_org: string; p_email: string; p_role: OrgRoleEnum }
        Returns: { invitation_id: string; token: string; expires_at: string }[]
      }
      revoke_invitation: { Args: { p_invitation: string }; Returns: undefined }
      get_invitation: {
        Args: { p_token: string }
        Returns: {
          organization_name: string
          email: string
          role: OrgRoleEnum
          expires_at: string
          status: "pending" | "accepted" | "revoked" | "expired"
        }[]
      }
      accept_invitation: { Args: { p_token: string }; Returns: { organization_id: string; slug: string }[] }
      update_member_role: { Args: { p_org: string; p_user: string; p_role: OrgRoleEnum }; Returns: undefined }
      remove_member: { Args: { p_org: string; p_user: string }; Returns: undefined }
      log_account_event: { Args: { p_action: string; p_metadata?: Json }; Returns: undefined }
      list_my_sessions: {
        Args: Record<never, never>
        Returns: {
          id: string
          created_at: string
          last_active_at: string
          user_agent: string | null
          ip: string | null
          aal: string | null
          is_current: boolean
        }[]
      }
      revoke_my_session: { Args: { p_session: string }; Returns: undefined }
      move_pipeline_card: {
        Args: { p_card: string; p_stage: string; p_before?: string | null; p_after?: string | null }
        Returns: { stage_id: string; position: number }[]
      }
      prospecting_quota: {
        Args: { p_org: string }
        Returns: { used: number; monthly_limit: number; resets_at: string }[]
      }
      begin_prospecting_search: {
        Args: { p_org: string; p_params: Json; p_from_cache: boolean; p_cost_micros: number }
        Returns: { search_id: string; used: number; monthly_limit: number }[]
      }
      complete_prospecting_search: {
        Args: { p_search: string; p_status: "completed" | "failed"; p_results: number; p_error_code?: string | null }
        Returns: undefined
      }
      check_lead_duplicates: {
        Args: { p_org: string; p_items: Json }
        Returns: { place_id: string; lead_id: string | null }[]
      }
      import_places_leads: {
        Args: { p_org: string; p_search: string | null; p_items: Json }
        Returns: { place_id: string; lead_id: string; status: "created" | "duplicate" }[]
      }
      dashboard_metrics: { Args: { p_org: string; p_days?: number }; Returns: Json }
      ai_budget_status: {
        Args: { p_org: string }
        Returns: { used_micros: number; budget_micros: number; resets_at: string }[]
      }
      request_site_generation: {
        Args: { p_org: string; p_lead: string; p_input: Json; p_idempotency_key: string }
        Returns: { job_id: string; status: GenerationStatusEnum; created: boolean }[]
      }
      cancel_generation: { Args: { p_job: string }; Returns: undefined }
      retry_generation: { Args: { p_job: string; p_model?: string }; Returns: { job_id: string; status: GenerationStatusEnum }[] }
      create_prototype_share_link: {
        Args: { p_prototype: string; p_days: number | null }
        Returns: { link_id: string; token: string; expires_at: string | null }[]
      }
      revoke_prototype_share_link: { Args: { p_link: string }; Returns: undefined }
      set_share_link_ciphertext: { Args: { p_link: string; p_ciphertext: string }; Returns: undefined }
      get_shared_prototype: { Args: { p_token: string }; Returns: Json }
      save_generation_guideline: {
        Args: {
          p_org: string
          p_id: string | null
          p_title: string
          p_description: string | null
          p_content: string
          p_segments: string[]
          p_enabled: boolean | null
          p_source: "text" | "file"
          p_source_filename: string | null
        }
        Returns: string
      }
      set_generation_guideline_enabled: { Args: { p_id: string; p_enabled: boolean }; Returns: undefined }
      delete_generation_guideline: { Args: { p_id: string }; Returns: undefined }
      create_template_prototype: {
        Args: { p_org: string; p_lead: string; p_document: Json; p_audit: Json; p_idempotency_key: string }
        Returns: { job_id: string; prototype_id: string; created: boolean }[]
      }
      delete_lead: { Args: { p_org: string; p_lead: string }; Returns: { prototypes: number; asset_paths: string[] }[] }
      delete_leads: { Args: { p_org: string; p_leads: string[] }; Returns: { leads: number; prototypes: number; asset_paths: string[] }[] }
      delete_prototypes: { Args: { p_org: string; p_prototypes: string[] }; Returns: { prototypes: number; asset_paths: string[] }[] }
      save_prototype_draft: {
        Args: { p_prototype: string; p_revision: number; p_document: Json; p_settings?: Json | null }
        Returns: number
      }
      create_prototype_version: { Args: { p_prototype: string }; Returns: number }
      site_slug_available: { Args: { p_slug: string; p_prototype?: string | null }; Returns: boolean }
      publish_prototype: {
        Args: { p_prototype: string; p_slug: string }
        Returns: { version_number: number; site_slug: string; published_at: string }[]
      }
      unpublish_prototype: { Args: { p_prototype: string }; Returns: undefined }
      add_prototype_domain: {
        Args: { p_prototype: string; p_hostname: string }
        Returns: { domain_id: string; hostname: string; verification_token: string }[]
      }
      remove_prototype_domain: { Args: { p_domain: string }; Returns: undefined }
      request_domain_check: { Args: { p_domain: string }; Returns: undefined }
      set_domain_check_result: { Args: { p_domain: string; p_ok: boolean; p_error?: string | null }; Returns: DomainStatus | null }
      public_site: { Args: { p_slug?: string | null; p_host?: string | null }; Returns: Json }
      prototype_subscription_live: { Args: { p_prototype: string }; Returns: boolean }
      save_billing_plan: {
        Args: {
          p_org: string
          p_plan: string | null
          p_name: string
          p_description: string
          p_amount_cents: number
          p_setup_fee_cents: number
          p_interval: BillingInterval
          p_active: boolean
          p_trial_days?: number
        }
        Returns: string
      }
      save_intake_form: {
        Args: { p_org: string; p_enabled: boolean; p_plan: string | null; p_headline: string; p_intro: string }
        Returns: undefined
      }
      public_intake_form: { Args: { p_slug: string }; Returns: Json }
      public_intake_submit: {
        Args: {
          p_slug: string
          p_lead: Json
          p_document: Json
          p_audit: Json
          p_link_id: string
          p_token: string
          p_ciphertext: string
          p_consent: Json
        }
        Returns: Json
      }
      set_billing_grace_days: { Args: { p_org: string; p_days: number }; Returns: undefined }
      set_prototype_billing: { Args: { p_prototype: string; p_plan: string | null; p_required: boolean }; Returns: undefined }
      save_proposal_template: {
        Args: { p_org: string; p_template: string | null; p_name: string; p_subject: string; p_email_body: string; p_whatsapp_body: string; p_default: boolean }
        Returns: string
      }
      delete_proposal_template: { Args: { p_template: string }; Returns: undefined }
      record_proposal: {
        Args: {
          p_lead: string
          p_prototype: string | null
          p_template: string | null
          p_plan: string | null
          p_share_link: string | null
          p_channel: ProposalChannel
          p_recipient: string
          p_subject: string | null
          p_body: string
        }
        Returns: string
      }
      billing_link_account: { Args: { p_org: string; p_account: string }; Returns: undefined }
      billing_account_status: { Args: { p_account: string; p_charges: boolean; p_payouts: boolean; p_details: boolean }; Returns: undefined }
      billing_checkout_target: { Args: { p_token: string }; Returns: Json }
      billing_record_checkout: {
        Args: { p_org: string; p_prototype: string; p_lead: string | null; p_plan: string; p_session: string; p_amount: number; p_interval: BillingInterval }
        Returns: string
      }
      billing_claim_event: { Args: { p_event: string; p_account: string | null; p_type: string }; Returns: boolean }
      billing_release_event: { Args: { p_event: string }; Returns: undefined }
      billing_sync_subscription: { Args: { p_account: string; p_data: Json }; Returns: string }
      billing_sync_subscription_by: { Args: { p_actor: string | null; p_account: string; p_data: Json }; Returns: string }
      billing_trial_will_end: { Args: { p_account: string; p_subscription: string }; Returns: undefined }
      client_subscription: { Args: { p_prototype: string }; Returns: Json }
      list_notifications: {
        Args: { p_org: string; p_limit?: number }
        Returns: { id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read: boolean }[]
      }
      unread_notifications_count: { Args: { p_org: string }; Returns: number }
      mark_notifications_read: { Args: { p_org: string; p_ids?: string[] | null }; Returns: undefined }
      billing_sync_invoice: { Args: { p_account: string; p_data: Json }; Returns: undefined }
      domain_is_served: { Args: { p_host: string }; Returns: boolean }
      track_site_events: { Args: { p_site: string; p_ip: string; p_ua: string; p_ctx: Json; p_events: Json }; Returns: number }
      site_insights: { Args: { p_prototype: string; p_days?: number; p_tz?: string }; Returns: Json }
      site_places: { Args: { p_prototype: string; p_days?: number }; Returns: Json }
      site_heatmap: { Args: { p_prototype: string; p_path: string; p_device: string; p_days?: number }; Returns: Json }
      purge_site_analytics: { Args: Record<never, never>; Returns: number }
      track_landing_events: { Args: { p_ip: string; p_ua: string; p_ctx: Json; p_events: Json }; Returns: number }
      landing_insights: { Args: { p_days?: number; p_tz?: string }; Returns: Json }
      landing_places: { Args: { p_days?: number }; Returns: Json }
      landing_heatmap: { Args: { p_path: string; p_device: string; p_days?: number }; Returns: Json }
      purge_landing_analytics: { Args: Record<never, never>; Returns: number }
      save_landing_settings: {
        Args: { p_org: string; p_actor: string; p_integrations: Json; p_scripts: Json; p_analytics: boolean }
        Returns: undefined
      }
      register_prototype_asset: { Args: { p_path: string; p_width: number; p_height: number }; Returns: string }
      save_catalog_item: {
        Args: {
          p_prototype: string
          p_item: string | null
          p_name: string
          p_category: string
          p_summary: string
          p_description: string
          p_price: string
          p_image_asset: string | null
          p_visible: boolean
        }
        Returns: string
      }
      delete_catalog_item: { Args: { p_item: string }; Returns: undefined }
      reorder_catalog_items: { Args: { p_prototype: string; p_ids: string[] }; Returns: undefined }
      invite_site_client: { Args: { p_prototype: string; p_email: string; p_name: string }; Returns: string }
      revoke_site_client: { Args: { p_client: string }; Returns: undefined }
      accept_site_client: { Args: { p_client: string }; Returns: string }
      my_client_sites: {
        Args: Record<string, never>
        Returns: {
          client_id: string
          prototype_id: string
          organization_id: string
          site_name: string
          agency_name: string
          status: "pending" | "active"
          site_slug: string | null
          published: boolean
        }[]
      }
      client_site: { Args: { p_prototype: string }; Returns: Json }
      client_claim_info: { Args: { p_prototype: string; p_session: string }; Returns: Json }
      client_claim_checkout: { Args: { p_prototype: string; p_session: string; p_email: string; p_name: string; p_user: string | null; p_allow_catalog?: boolean }; Returns: string }
      catalog_agency_status: { Args: { p_prototype: string }; Returns: string | null }
      set_catalog_agency_access: { Args: { p_prototype: string; p_allow: boolean }; Returns: undefined }
      client_catalog_access: { Args: { p_prototype: string }; Returns: boolean }
      client_add_domain: { Args: { p_prototype: string; p_hostname: string }; Returns: string }
      client_remove_domain: { Args: { p_domain: string }; Returns: undefined }
      client_request_domain_check: { Args: { p_domain: string }; Returns: undefined }
      client_publish_site: { Args: { p_user: string; p_prototype: string; p_version: string; p_document: Json }; Returns: string }
      client_advanced_editor_ok: { Args: { p_org: string; p_prototype?: string | null }; Returns: boolean }
      set_client_advanced_editor: { Args: { p_prototype: string; p_enable: boolean }; Returns: undefined }
      client_publish_draft: { Args: { p_prototype: string }; Returns: number }
      create_pipeline_stage: { Args: { p_org: string; p_name: string; p_color?: string }; Returns: string }
      delete_pipeline_stage: { Args: { p_stage: string; p_target?: string | null }; Returns: undefined }
      reorder_pipeline_stages: { Args: { p_org: string; p_ids: string[] }; Returns: undefined }
      set_prototype_integration: {
        Args: { p_prototype: string; p_provider: IntegrationProvider; p_id: string | null; p_enabled?: boolean }
        Returns: undefined
      }
      save_prototype_script: {
        Args: {
          p_prototype: string
          p_script: string | null
          p_name: string
          p_placement: "head" | "body_end"
          p_content: string
          p_origins: string[]
        }
        Returns: string
      }
      set_prototype_script_enabled: { Args: { p_script: string; p_enabled: boolean }; Returns: undefined }
      delete_prototype_script: { Args: { p_script: string }; Returns: undefined }
    }
    Enums: {
      org_role: OrgRoleEnum
      lead_source: LeadSourceEnum
      stage_kind: StageKindEnum
      contact_kind: ContactKindEnum
      consent_status: ConsentStatusEnum
      generation_status: GenerationStatusEnum
      prototype_status: PrototypeStatusEnum
      billing_interval: BillingInterval
      subscription_status: SubscriptionStatus
      proposal_channel: ProposalChannel
    }
    CompositeTypes: Record<never, never>
  }
}

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"]
export type Rpc<T extends keyof Database["public"]["Functions"]> = Database["public"]["Functions"][T]
