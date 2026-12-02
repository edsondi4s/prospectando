"use client"

import "leaflet/dist/leaflet.css"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Spinner } from "@leadstudio/ui/spinner"
import type * as Leaflet from "leaflet"
import { Crosshair } from "lucide-react"
import * as React from "react"

/**
 * Mapa da prospecção com OpenStreetMap (Leaflet), sem chave de API: escolhe o
 * centro/raio da busca e mostra os resultados (também do OpenStreetMap, ADR-011).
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
const MUTED_COLOR = "#8a90a2"

export interface MapPoint {
  id: string
  name: string
  latitude: number
  longitude: number
  /** Sem website: destacado. */
  highlighted: boolean
}

type LatLng = { latitude: number; longitude: number }

/** Região escolhida (cidade, estado ou texto): contorno oficial ou, na falta dele, a caixa. */
export interface MapBoundary {
  bbox: { south: number; west: number; north: number; east: number }
  outline: [number, number][][] | null
}

function textNode(text: string): HTMLElement {
  const el = document.createElement("span")
  el.textContent = text
  return el
}

export function ProspectMap({
  center,
  radiusKm,
  boundary,
  points,
  onPickCenter,
}: {
  center: LatLng | null
  radiusKm: number
  boundary: MapBoundary | null
  points: MapPoint[]
  onPickCenter: (center: LatLng) => void
}) {
  const container = React.useRef<HTMLDivElement>(null)
  const lib = React.useRef<typeof Leaflet | null>(null)
  const map = React.useRef<Leaflet.Map | null>(null)
  const area = React.useRef<Leaflet.LayerGroup | null>(null)
  const markers = React.useRef<Leaflet.LayerGroup | null>(null)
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
        markers.current = L.layerGroup().addTo(m)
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
      markers.current = null
    }
  }, [])

  React.useEffect(() => {
    const L = lib.current
    if (state !== "ready" || !L || !map.current || !area.current) return
    area.current.clearLayers()
    const style = { color: AREA_COLOR, weight: 1.5, opacity: 0.8, fillColor: AREA_COLOR, fillOpacity: 0.08, interactive: false }
    if (!center) {
      if (!boundary) return
      const { south, west, north, east } = boundary.bbox
      const shape = boundary.outline
        ? L.polygon(boundary.outline, style)
        : L.rectangle([[south, west], [north, east]], { ...style, dashArray: "4 4" })
      shape.addTo(area.current)
      map.current.fitBounds([[south, west], [north, east]], { padding: [16, 16] })
      return
    }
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
  }, [state, center, radiusKm, boundary])

  React.useEffect(() => {
    const L = lib.current
    if (state !== "ready" || !L || !map.current || !markers.current) return
    markers.current.clearLayers()
    for (const p of points) {
      L.circleMarker([p.latitude, p.longitude], {
        radius: p.highlighted ? 7 : 5,
        color: "#ffffff",
        weight: 2,
        fillColor: p.highlighted ? AREA_COLOR : MUTED_COLOR,
        fillOpacity: 1,
      })
        // Leaflet insere strings como HTML: o nome (dado externo) vai como textContent.
        .bindTooltip(textNode(p.name.slice(0, 120)), { direction: "top" })
        .addTo(markers.current)
    }
    if (points.length > 0 && !center && !boundary) {
      map.current.fitBounds(L.latLngBounds(points.map((p) => [p.latitude, p.longitude] as Leaflet.LatLngTuple)), { padding: [24, 24], maxZoom: 16 })
    }
  }, [state, points, center, boundary])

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
        <span>Clique no mapa para buscar ao redor de um ponto. Pontos roxos: empresas sem website.</span>
        <Button type="button" variant="secondary" size="sm" onClick={useMapCenter} disabled={state !== "ready"}>
          <Crosshair aria-hidden /> Usar o centro do mapa
        </Button>
      </div>
    </div>
  )
}
