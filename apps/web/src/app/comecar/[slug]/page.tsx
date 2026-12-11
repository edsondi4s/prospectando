import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import { z } from "zod"
import { AdminRoot } from "@/components/admin-root"
import { createAdminClient } from "@/lib/supabase/admin"
import { IntakeWizard } from "./intake-wizard"

export const metadata: Metadata = { title: "Crie seu site", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const formSchema = z.object({
  orgName: z.string(),
  headline: z.string().nullable(),
  intro: z.string().nullable(),
  plan: z
    .object({ name: z.string(), amountCents: z.number(), interval: z.string(), setupFeeCents: z.number(), trialDays: z.number() })
    .nullable(),
})

export type IntakeForm = z.infer<typeof formSchema>

async function loadForm(slug: string): Promise<IntakeForm | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null
  const admin = createAdminClient()
  if (!admin) return null
  const { data } = await admin.rpc("public_intake_form", { p_slug: slug })
  const parsed = data ? formSchema.safeParse(data) : null
  return parsed?.success ? parsed.data : null
}

/** Formulário público "Crie seu site" da organização. */
export default async function IntakePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const form = await loadForm(slug)
  return (
    <AdminRoot>
      <main className="min-h-dvh bg-background">
        {form ? (
          <IntakeWizard slug={slug} form={form} />
        ) : (
          <div className="mx-auto flex min-h-dvh max-w-md items-center px-4">
            <Alert tone="warning" title="Formulário indisponível">
              Este link não está ativo no momento. Fale com quem enviou o link para você.
            </Alert>
          </div>
        )}
      </main>
    </AdminRoot>
  )
}
