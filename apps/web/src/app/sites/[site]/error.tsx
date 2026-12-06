"use client"

/** Falha temporária ao carregar o site publicado (sem detalhes técnicos nem links do painel). */
export default function SiteError({ reset }: { reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-white p-6 text-center text-neutral-900">
      <div className="grid max-w-sm gap-2">
        <h1 className="text-2xl font-semibold">Site temporariamente indisponível</h1>
        <p className="text-sm text-neutral-600">Tente de novo em alguns instantes.</p>
        <button type="button" onClick={reset} className="mt-2 text-sm font-medium underline underline-offset-4">
          Tentar de novo
        </button>
      </div>
    </main>
  )
}
