"use client"

import type { StockVideo } from "@leadstudio/site-schema"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { pickStockVideoAction, searchStockVideosAction } from "@/server/editor-actions"
import { StockSearch } from "./stock-search"

/**
 * Escolha do vídeo de fundo da abertura nos bancos licenciados (Pexels ou
 * Pixabay, com crédito). Busca e escolha passam pelo servidor (as chaves
 * nunca chegam ao navegador); a prévia toca sem som ao passar o mouse.
 */
export function VideoPicker({ open, onOpenChange, orgId, initialQuery, onPick }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  initialQuery: string
  onPick: (video: StockVideo) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Escolher vídeo de fundo</DialogTitle>
          <DialogDescription>
            Vídeos de banco licenciado, com crédito ao autor. Visitantes que preferem menos movimento veem só a imagem de capa.
          </DialogDescription>
        </DialogHeader>
        <StockSearch
          orgId={orgId}
          kind="video"
          initialQuery={initialQuery}
          placeholder="Ex.: coffee shop, barber, ocean"
          search={searchStockVideosAction}
          onPick={async (hit) => {
            const res = await pickStockVideoAction({ orgId, provider: hit.provider, id: hit.id })
            if (!res.ok) return res.error
            onPick(res.data.video)
            onOpenChange(false)
            return null
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
