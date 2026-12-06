import { Button } from "@leadstudio/ui/button"
import Link from "next/link"

export default function NotFound() {
  return (
    <main className="dark flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="font-display font-medium tracking-[-0.02em] text-3xl leading-tight">Página não encontrada</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        O endereço não existe ou você não tem acesso a este recurso.
      </p>
      <Button asChild variant="secondary">
        <Link href="/onboarding">Voltar ao início</Link>
      </Button>
    </main>
  )
}
