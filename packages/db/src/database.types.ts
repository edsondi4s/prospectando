/**
 * Tipos do banco no formato esperado por @supabase/supabase-js.
 *
 * Mantidos manualmente em sincronia com `supabase/migrations` porque a geração
 * automática (`pnpm --filter @leadstudio/db gen:types`) requer a stack Supabase
 * (Docker). Pendência registrada: substituir pelo arquivo gerado no CI.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type OrgRoleEnum = "admin" | "manager" | "developer" | "sales"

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
    }
    Enums: { org_role: OrgRoleEnum }
    CompositeTypes: Record<never, never>
  }
}

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"]
export type Rpc<T extends keyof Database["public"]["Functions"]> = Database["public"]["Functions"][T]
