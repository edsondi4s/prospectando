import { Alert } from "@leadstudio/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Logo } from "@/components/logo"
import { readPublicEnv } from "@/lib/env"

export const metadata: Metadata = { title: "Configuração necessária" }

export default function SetupPage() {
  const status = readPublicEnv()
  if (status.ok) redirect("/")
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4 py-12">
      <Logo />
      <Card>
        <CardHeader>
          <CardTitle>Configuração necessária</CardTitle>
          <CardDescription>
            O aplicativo ainda não está conectado ao Supabase. Defina as variáveis abaixo em{" "}
            <code className="font-mono text-xs">apps/web/.env.local</code> (ou no provedor de hospedagem) e reinicie.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ul className="grid gap-2">
            {status.missing.map((name) => (
              <li key={name} className="rounded-md border border-border bg-surface-2 px-3 py-2 font-mono text-[13px]">
                {name}
              </li>
            ))}
          </ul>
          <Alert tone="info" title="Referência">
            Consulte <code>apps/web/.env.example</code> e <code>docs/DEPLOY.md</code>.
          </Alert>
        </CardContent>
      </Card>
    </main>
  )
}
