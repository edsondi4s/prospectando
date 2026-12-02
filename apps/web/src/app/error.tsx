"use client"

import { Button } from "@leadstudio/ui/button"

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Algo deu errado</h1>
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
