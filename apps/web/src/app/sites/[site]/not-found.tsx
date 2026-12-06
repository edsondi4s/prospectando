import Link from "next/link"

/** 404 dos sites publicados (sem links para o painel). */
export default function SiteNotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-white p-6 text-center text-neutral-900">
      <div className="grid max-w-sm gap-2">
        <p className="font-mono text-sm text-neutral-500">404</p>
        <h1 className="text-2xl font-semibold">Página não encontrada</h1>
        <p className="text-sm text-neutral-600">O endereço não existe ou o site não está no ar.</p>
        <Link href="/" className="mt-2 text-sm font-medium underline underline-offset-4">
          Ir para a página inicial
        </Link>
      </div>
    </main>
  )
}
