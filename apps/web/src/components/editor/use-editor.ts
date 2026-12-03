"use client"

import type { SiteDocument, SiteSettings } from "@leadstudio/site-schema"
import { toast } from "@leadstudio/ui/toaster"
import { useCallback, useEffect, useRef, useState } from "react"
import { saveDraftAction } from "@/server/editor-actions"

export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict"

interface Snapshot {
  doc: SiteDocument
  settings: SiteSettings
}

interface State extends Snapshot {
  past: Snapshot[]
  future: Snapshot[]
  /** Chave da última alteração (digitação no mesmo campo vira um único passo de desfazer). */
  mergeKey: string | null
  mergeAt: number
}

const HISTORY = 60
const MERGE_MS = 1200
const AUTOSAVE_MS = 2500

export interface EditorApi {
  doc: SiteDocument
  settings: SiteSettings
  status: SaveStatus
  revision: number
  canUndo: boolean
  canRedo: boolean
  /** Aplica uma operação pura no documento (e opcionalmente nas configurações). Erros viram aviso. */
  apply: (fn: (doc: SiteDocument, settings: SiteSettings) => Partial<Snapshot> | SiteDocument, mergeKey?: string) => boolean
  undo: () => void
  redo: () => void
  save: () => Promise<boolean>
}

/**
 * Estado do editor: documento + configurações, histórico para desfazer e
 * salvamento automático com controle de revisão (conflito = outra pessoa
 * salvou antes; nada é sobrescrito).
 */
export function useEditor(init: { orgId: string; prototypeId: string; doc: SiteDocument; settings: SiteSettings; revision: number }): EditorApi {
  const [state, setState] = useState<State>({ doc: init.doc, settings: init.settings, past: [], future: [], mergeKey: null, mergeAt: 0 })
  const [status, setStatus] = useState<SaveStatus>("saved")
  const [revision, setRevision] = useState(init.revision)
  const stateRef = useRef(state)
  const revisionRef = useRef(init.revision)
  const savedRef = useRef<Snapshot>({ doc: init.doc, settings: init.settings })
  const savingRef = useRef(false)
  const statusRef = useRef<SaveStatus>("saved")

  const commit = useCallback((next: State) => {
    stateRef.current = next
    setState(next)
    const dirty = next.doc !== savedRef.current.doc || next.settings !== savedRef.current.settings
    if (statusRef.current !== "conflict" && statusRef.current !== "saving") {
      const s: SaveStatus = dirty ? "dirty" : "saved"
      statusRef.current = s
      setStatus(s)
    }
  }, [])

  const apply = useCallback<EditorApi["apply"]>(
    (fn, mergeKey) => {
      const cur = stateRef.current
      let result: Partial<Snapshot> | SiteDocument
      try {
        result = fn(cur.doc, cur.settings)
      } catch (err) {
        toast.error(err instanceof Error && err.message.length < 200 ? `Alteração não aplicada: ${err.message}` : "Alteração não aplicada: conteúdo inválido.")
        return false
      }
      const snap: Snapshot = "schemaVersion" in result ? { doc: result as SiteDocument, settings: cur.settings } : { doc: result.doc ?? cur.doc, settings: result.settings ?? cur.settings }
      if (snap.doc === cur.doc && snap.settings === cur.settings) return true
      const now = Date.now()
      const merge = mergeKey !== undefined && mergeKey === cur.mergeKey && now - cur.mergeAt < MERGE_MS
      commit({
        ...snap,
        past: merge ? cur.past : [...cur.past.slice(-(HISTORY - 1)), { doc: cur.doc, settings: cur.settings }],
        future: [],
        mergeKey: mergeKey ?? null,
        mergeAt: now,
      })
      return true
    },
    [commit],
  )

  const undo = useCallback(() => {
    const cur = stateRef.current
    const prev = cur.past.at(-1)
    if (!prev) return
    commit({ ...prev, past: cur.past.slice(0, -1), future: [{ doc: cur.doc, settings: cur.settings }, ...cur.future], mergeKey: null, mergeAt: 0 })
  }, [commit])

  const redo = useCallback(() => {
    const cur = stateRef.current
    const [next, ...rest] = cur.future
    if (!next) return
    commit({ ...next, past: [...cur.past, { doc: cur.doc, settings: cur.settings }], future: rest, mergeKey: null, mergeAt: 0 })
  }, [commit])

  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current || statusRef.current === "conflict") return false
    const snap = { doc: stateRef.current.doc, settings: stateRef.current.settings }
    if (snap.doc === savedRef.current.doc && snap.settings === savedRef.current.settings) return true
    savingRef.current = true
    statusRef.current = "saving"
    setStatus("saving")
    const res = await saveDraftAction({
      orgId: init.orgId,
      prototypeId: init.prototypeId,
      revision: revisionRef.current,
      document: snap.doc,
      settings: snap.settings,
    }).catch(() => ({ ok: false as const, error: "Sem conexão com o servidor.", code: "network" }))
    savingRef.current = false
    if (res.ok) {
      revisionRef.current = res.data.revision
      setRevision(res.data.revision)
      savedRef.current = snap
      const cur = stateRef.current
      const s: SaveStatus = cur.doc === snap.doc && cur.settings === snap.settings ? "saved" : "dirty"
      statusRef.current = s
      setStatus(s)
      return true
    }
    const s: SaveStatus = res.code === "conflict" ? "conflict" : "error"
    statusRef.current = s
    setStatus(s)
    toast.error(res.error)
    return false
  }, [init.orgId, init.prototypeId])

  // Salvamento automático após uma pausa na edição.
  useEffect(() => {
    if (status !== "dirty") return
    const t = setTimeout(() => void save(), AUTOSAVE_MS)
    return () => clearTimeout(t)
  }, [state.doc, state.settings, status, save])

  // Aviso ao sair com alterações não salvas.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (statusRef.current === "dirty" || statusRef.current === "saving" || statusRef.current === "error") e.preventDefault()
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [])

  return {
    doc: state.doc,
    settings: state.settings,
    status,
    revision,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    apply,
    undo,
    redo,
    save,
  }
}
