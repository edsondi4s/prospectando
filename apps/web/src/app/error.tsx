"use client"

import { Button } from "@leadstudio/ui/button"

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="dark flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <h1 className="font-display font-medium tracking-[-0.02em] text-3xl leading-tight">Algo deu errado</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Ocorreu um erro inesperado. A equipe foi notificada pelos logs.
        {error.digest ? (
          <>
            {" "}
            Código: <code className="font-mono text-xs">{error.digest}</code>
          </>
        ) : null}
      </p>
      <Button onClick={reset}>Tentar novamente</Button>
    </main>
  )
}
