import { can } from "@leadstudio/security"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { ProposalTemplatesManager } from "@/components/billing/proposal-templates"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Modelos de proposta" }

export default async function ProposalTemplatesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "proposals.send")
  const supabase = await createClient()
  const { data } = await supabase
    .from("proposal_templates")
    .select("id, name, email_subject, email_body, whatsapp_body, is_default")
    .eq("organization_id", ctx.org.id)
    .order("is_default", { ascending: false })
    .order("name")
  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader title="Modelos de proposta" description="Textos usados ao enviar a proposta por e-mail ou WhatsApp. Use as variáveis para personalizar." />
      <ProposalTemplatesManager
        orgId={ctx.org.id}
        canEdit={can(ctx.role, "proposals.templates")}
        templates={(data ?? []).map((t) => ({
          id: t.id,
          name: t.name,
          subject: t.email_subject,
          emailBody: t.email_body,
          whatsappBody: t.whatsapp_body,
          isDefault: t.is_default,
        }))}
      />
    </div>
  )
}
