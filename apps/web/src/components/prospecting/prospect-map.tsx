"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Spinner } from "@leadstudio/ui/spinner"
import * as React from "react"

/**
 * Mapa da prospecção com Google Maps JS (exigência dos termos para exibir dados
 * do Places — ADR-011). Carregado sob demanda somente quando a chave de navegador
 * e o Map ID estão configurados; a CSP libera as origens apenas nesta rota.
 */

declare global {
  interface Window {
    __leadstudioMapsReady?: () => void
  }
}

let loader: Promise<void> | null = null

function loadMaps(apiKey: string): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("ssr"))
  if ("google" in window && typeof google.maps.importLibrary === "function") return Promise.resolve()
  loader ??= new Promise<void>((resolve, reject) => {
    window.__leadstudioMapsReady = () => resolve()
    const script = document.createElement("script")
    const params = new URLSearchParams({ key: apiKey, v: "weekly", loading: "async", callback: "__leadstudioMapsReady", language: "pt-BR", region: "BR" })
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`
    script.async = true
    script.onerror = () => {
      loader = null
      reject(new Error("Falha ao carregar o Google Maps"))
    }
    document.head.append(script)
  })
  return loader
}

export interface MapPoint {
  id: string
  name: string
  latitude: number
  longitude: number
  highlighted: boolean
}

export function ProspectMap({
  apiKey,
  mapId,
  center,
  radiusKm,
  points,
  onPickCenter,
}: {
  apiKey: string
  mapId: string
  center: { latitude: number; longitude: number } | null
  radiusKm: number
  points: MapPoint[]
  onPickCenter: (center: { latitude: number; longitude: number }) => void
}) {
  const container = React.useRef<HTMLDivElement>(null)
  const map = React.useRef<google.maps.Map | null>(null)
  const circle = React.useRef<google.maps.Circle | null>(null)
  const markers = React.useRef<google.maps.marker.AdvancedMarkerElement[]>([])
  const pick = React.useRef(onPickCenter)
  const [state, setState] = React.useState<"loading" | "ready" | "error">("loading")

  React.useEffect(() => {
    pick.current = onPickCenter
  }, [onPickCenter])

  React.useEffect(() => {
    let cancelled = false
    loadMaps(apiKey)
      .then(async () => {
        const { Map } = (await google.maps.importLibrary("maps")) as google.maps.MapsLibrary
        await google.maps.importLibrary("marker")
        if (cancelled || !container.current) return
        map.current = new Map(container.current, {
          mapId,
          center: { lat: -23.5505, lng: -46.6333 },
          zoom: 11,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          clickableIcons: false,
        })
        map.current.addListener("click", (event: google.maps.MapMouseEvent) => {
          if (event.latLng) pick.current({ latitude: event.latLng.lat(), longitude: event.latLng.lng() })
        })
        setState("ready")
      })
      .catch(() => {
        if (!cancelled) setState("error")
      })
    return () => {
      cancelled = true
    }
  }, [apiKey, mapId])

  React.useEffect(() => {
    if (state !== "ready" || !map.current) return
    circle.current?.setMap(null)
    circle.current = null
    if (center) {
      circle.current = new google.maps.Circle({
        map: map.current,
        center: { lat: center.latitude, lng: center.longitude },
        radius: radiusKm * 1000,
        strokeColor: "#5b53f5",
        strokeOpacity: 0.8,
        strokeWeight: 1.5,
        fillColor: "#5b53f5",
        fillOpacity: 0.08,
        clickable: false,
      })
      const bounds = circle.current.getBounds()
      if (bounds && points.length === 0) map.current.fitBounds(bounds)
    }
  }, [state, center, radiusKm, points.length])

  React.useEffect(() => {
    if (state !== "ready" || !map.current) return
    for (const marker of markers.current) marker.map = null
    markers.current = points.map((p) => {
      const pin = new google.maps.marker.PinElement({
        background: p.highlighted ? "#5b53f5" : "#8a90a2",
        borderColor: "#ffffff",
        glyphColor: "#ffffff",
        scale: p.highlighted ? 1 : 0.8,
      })
      return new google.maps.marker.AdvancedMarkerElement({
        map: map.current,
        position: { lat: p.latitude, lng: p.longitude },
        title: p.name,
        content: pin.element,
      })
    })
    if (points.length > 0) {
      const bounds = new google.maps.LatLngBounds()
      for (const p of points) bounds.extend({ lat: p.latitude, lng: p.longitude })
      map.current.fitBounds(bounds, 48)
    }
  }, [state, points])

  if (state === "error") {
    return <Alert tone="warning">Não foi possível carregar o mapa. Informe a região por texto.</Alert>
  }

  return (
    <div className="relative h-72 overflow-hidden rounded-lg border border-border sm:h-80">
      <div ref={container} className="size-full" role="application" aria-label="Mapa: clique para definir o centro da busca" />
      {state === "loading" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-surface-2">
          <Spinner aria-label="Carregando mapa" />
        </div>
      ) : null}
    </div>
  )
}
