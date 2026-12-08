import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import Link from "next/link"
import { AuthHeading } from "@/components/auth-heading"
import { LoginForm } from "./login-form"

export const metadata: Metadata = { title: "Entrar" }

const NOTICES: Record<string, string> = {
  link_invalid: "O link é inválido ou expirou. Solicite um novo.",
  code_unverified:
    "Não conseguimos concluir o login por este link — isso acontece ao abrir o e-mail em outro aparelho ou navegador. Se era a confirmação de cadastro, seu e-mail provavelmente já foi confirmado: entre com sua senha.",
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams
  const notice = params.error ? NOTICES[params.error] : undefined
  return (
    <>
      <AuthHeading
        title="Entrar"
        description={
          <>
            Não tem conta?{" "}
            <Link href="/signup" className="font-medium text-primary-text hover:underline">
              Criar conta
            </Link>
          </>
        }
      />
      {notice ? (
        <Alert tone="warning" className="mb-6">
          {notice}
        </Alert>
      ) : null}
      <LoginForm next={params.next} />
    </>
  )
}
