"use client"

import "leaflet/dist/leaflet.css"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Spinner } from "@leadstudio/ui/spinner"
import type * as Leaflet from "leaflet"
import { Crosshair } from "lucide-react"
import * as React from "react"

/**
 * Seletor de área da prospecção com OpenStreetMap (Leaflet), sem chave de API.
 *
 * IMPORTANTE (ADR-011): este mapa serve SOMENTE para escolher o centro e o raio
 * da busca. Os termos da Google Maps Platform proíbem exibir conteúdo do Places
 * (pins, nomes, posições dos resultados) em mapas que não sejam do Google, por
 * isso os resultados aparecem apenas na lista. Não adicione marcadores de
 * resultados aqui.
 *
 * Tiles públicos do OSM seguem a política de uso justo
 * (operations.osmfoundation.org/policies/tiles): atribuição visível e Referer
 * enviado (Referrer-Policy strict-origin-when-cross-origin). Para volume alto,
 * troque TILE_URL por um provedor de tiles e ajuste a CSP (src/lib/csp.ts).
 */

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
const DEFAULT_VIEW: Leaflet.LatLngExpression = [-23.5505, -46.6333]
const AREA_COLOR = "#5b53f5"

type LatLng = { latitude: number; longitude: number }

export function ProspectMap({
  center,
  radiusKm,
  onPickCenter,
}: {
  center: LatLng | null
  radiusKm: number
  onPickCenter: (center: LatLng) => void
}) {
  const container = React.useRef<HTMLDivElement>(null)
  const lib = React.useRef<typeof Leaflet | null>(null)
  const map = React.useRef<Leaflet.Map | null>(null)
  const area = React.useRef<Leaflet.LayerGroup | null>(null)
  const pick = React.useRef(onPickCenter)
  const [state, setState] = React.useState<"loading" | "ready" | "error">("loading")

  React.useEffect(() => {
    pick.current = onPickCenter
  }, [onPickCenter])

  React.useEffect(() => {
    let cancelled = false
    // Leaflet acessa `window` ao ser importado: carregamento somente no cliente.
    import("leaflet")
      .then((mod) => {
        const L = (mod as { default?: typeof Leaflet }).default ?? (mod as typeof Leaflet)
        if (cancelled || !container.current) return
        lib.current = L
        const m = L.map(container.current, { center: DEFAULT_VIEW, zoom: 11 })
        m.attributionControl.setPrefix(false)
        L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m)
        m.on("click", (e: Leaflet.LeafletMouseEvent) => pick.current({ latitude: e.latlng.lat, longitude: e.latlng.lng }))
        area.current = L.layerGroup().addTo(m)
        map.current = m
        setState("ready")
      })
      .catch(() => {
        if (!cancelled) setState("error")
      })
    return () => {
      cancelled = true
      map.current?.remove()
      map.current = null
      area.current = null
    }
  }, [])

  React.useEffect(() => {
    const L = lib.current
    if (state !== "ready" || !L || !map.current || !area.current) return
    area.current.clearLayers()
    if (!center) return
    const latlng: Leaflet.LatLngExpression = [center.latitude, center.longitude]
    const circle = L.circle(latlng, {
      radius: radiusKm * 1000,
      color: AREA_COLOR,
      weight: 1.5,
      opacity: 0.8,
      fillColor: AREA_COLOR,
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(area.current)
    L.circleMarker(latlng, { radius: 5, color: "#ffffff", weight: 2, fillColor: AREA_COLOR, fillOpacity: 1, interactive: false }).addTo(area.current)
    map.current.fitBounds(circle.getBounds(), { padding: [16, 16] })
  }, [state, center, radiusKm])

  const useMapCenter = () => {
    const c = map.current?.getCenter()
    if (c) pick.current({ latitude: c.lat, longitude: c.lng })
  }

  if (state === "error") {
    return <Alert tone="warning">Não foi possível carregar o mapa. Informe a região por texto.</Alert>
  }

  return (
    <div className="grid gap-2">
      <div className="relative isolate h-72 overflow-hidden rounded-lg border border-border sm:h-80">
        <div
          ref={container}
          className="size-full"
          role="application"
          aria-label="Mapa: clique para definir o centro da busca. Use as setas para mover e + ou − para zoom."
        />
        {state === "loading" ? (
          <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-surface-2">
            <Spinner aria-label="Carregando mapa" />
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>O mapa serve só para escolher a área; os resultados aparecem na lista.</span>
        <Button type="button" variant="secondary" size="sm" onClick={useMapCenter} disabled={state !== "ready"}>
          <Crosshair aria-hidden /> Usar o centro do mapa
        </Button>
      </div>
    </div>
  )
}
