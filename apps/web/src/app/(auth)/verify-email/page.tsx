import { MailCheck } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { AuthHeading } from "@/components/auth-heading"
import { emailSchema } from "@/lib/validation"
import { ResendConfirmation } from "./resend"

export const metadata: Metadata = { title: "Confirme seu e-mail" }

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email: rawEmail } = await searchParams
  const parsed = emailSchema.safeParse(rawEmail)
  const email = parsed.success ? parsed.data : null
  return (
    <>
      <div className="mb-6 flex size-11 items-center justify-center rounded-xl border border-border bg-surface-2 text-primary-text">
        <MailCheck aria-hidden className="size-5" />
      </div>
      <AuthHeading
        title="Confirme seu e-mail"
        description={
          email ? (
            <>
              Enviamos um link de confirmação para <strong className="text-foreground">{email}</strong>. Abra-o para ativar
              sua conta.
            </>
          ) : (
            "Enviamos um link de confirmação para o seu e-mail. Abra-o para ativar sua conta."
          )
        }
      />
      {email ? <ResendConfirmation email={email} /> : null}
      <p className="mt-6 text-sm text-muted-foreground">
        Já confirmou?{" "}
        <Link href="/login" className="font-medium text-primary-text hover:underline">
          Entrar
        </Link>
      </p>
    </>
  )
}
