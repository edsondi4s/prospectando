import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { ArrowRight, Globe } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { getMyOrganizations } from "@/lib/auth"
import { publicSiteUrl } from "@/lib/site-host"
import { createClient } from "@/lib/supabase/server"
import { AcceptSiteButton } from "./accept-button"

export const metadata: Metadata = { title: "Meus sites" }

export default async function ClientHomePage() {
  const supabase = await createClient()
  const [{ data }, orgs] = await Promise.all([supabase.rpc("my_client_sites"), getMyOrganizations()])
  const sites = data ?? []
  return (
    <div className="grid gap-6">
      <PageHeader title="Meus sites" description="Edite os textos, as fotos, os dados de contato e o catálogo do seu site, e acompanhe as visitas." />
      {orgs[0] ? (
        <p className="text-sm text-muted-foreground">
          Você também faz parte de uma agência. <Link className="underline underline-offset-2" href={`/o/${orgs[0].slug}`}>Ir para o painel da agência</Link>
        </p>
      ) : null}
      {sites.length === 0 ? (
        <EmptyState
          icon={<Globe aria-hidden />}
          title="Nenhum site liberado"
          description="Quando a agência liberar o acesso ao seu site para este e-mail, ele aparece aqui. Confira se você entrou com o mesmo e-mail informado à agência."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sites.map((s) => {
            const url = s.published ? publicSiteUrl({ slug: s.site_slug }) : null
            return (
              <Card key={s.client_id}>
                <CardHeader>
                  <CardDescription>{s.agency_name}</CardDescription>
                  <CardTitle className="text-lg">{s.site_name}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <div className="flex flex-wrap gap-2">
                    {s.status === "pending" ? <Badge tone="warning">Convite pendente</Badge> : <Badge tone="success">Acesso liberado</Badge>}
                    {s.published ? <Badge tone="primary">No ar</Badge> : <Badge>Ainda não publicado</Badge>}
                  </div>
                  {url ? <a href={url} target="_blank" rel="noreferrer" className="truncate text-sm text-muted-foreground underline underline-offset-2">{url.replace(/^https?:\/\//, "")}</a> : null}
                  <div>
                    {s.status === "pending" ? (
                      <AcceptSiteButton clientId={s.client_id} />
                    ) : (
                      <Button size="sm" asChild><Link href={`/cliente/${s.prototype_id}`}>Abrir <ArrowRight /></Link></Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
