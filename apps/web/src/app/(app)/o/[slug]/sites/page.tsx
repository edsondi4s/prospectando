import type { Metadata } from "next"
import { PrototypeIndex } from "@/components/prototypes/prototype-index"
import { requireOrg } from "@/lib/auth"

export const metadata: Metadata = { title: "Sites publicados" }

/** Protótipos publicados; ao despublicar, voltam para a lista de protótipos. */
export default async function PublishedSitesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  return <PrototypeIndex ctx={ctx} scope="published" searchParams={await searchParams} />
}
