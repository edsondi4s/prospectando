"use client"

import { useId, useState } from "react"
import { parseYouTubeUrl, youtubeEmbedUrl, type YouTubeVideo } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Input } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { Switch } from "@leadstudio/ui/switch"

/**
 * Vídeo de fundo da abertura a partir de um link do YouTube. Só o ID do vídeo
 * vai para o documento; o site toca pelo player sem cookies, sem som e em
 * loop. Use vídeos próprios ou com permissão de incorporação.
 */
export function VideoPicker({ open, onOpenChange, initial, onPick }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial?: YouTubeVideo | undefined
  onPick: (video: YouTubeVideo) => void
}) {
  const id = useId()
  const [text, setText] = useState(initial ? `https://youtu.be/${initial.id}${initial.start ? `?t=${String(initial.start)}` : ""}` : "")
  const [crop, setCrop] = useState(initial?.crop === true)
  const parsed = text.trim() ? parseYouTubeUrl(text) : null
  const video = parsed ? { ...parsed, ...(crop ? { crop: true } : {}) } : null
  const invalid = text.trim() !== "" && !video

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Vídeo de fundo do YouTube</DialogTitle>
          <DialogDescription>
            Cole o link do vídeo. Ele toca sem som, em loop e sem controles. Quem prefere menos movimento ou economiza dados vê só a foto.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!video) return
            onPick(video)
            onOpenChange(false)
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={id}>Link do vídeo</Label>
            <Input id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" autoComplete="off" spellCheck={false}
              aria-invalid={invalid || undefined} aria-describedby={`${id}-hint`} autoFocus />
            <p id={`${id}-hint`} className={invalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
              {invalid
                ? "Não reconheci esse link. Use um endereço do youtube.com ou youtu.be."
                : "Aceita links de vídeo, Shorts e youtu.be. Para começar num ponto, use ?t=30 no link. Use vídeos seus ou com permissão de uso."}
            </p>
          </div>
          <div className="aspect-video overflow-hidden rounded-md border border-border bg-surface-2">
            {video ? (
              <iframe key={`${video.id}-${String(video.start ?? 0)}`} src={youtubeEmbedUrl(video)} title="Prévia do vídeo" className="size-full border-0"
                allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
            ) : (
              <div className="grid size-full place-items-center text-sm text-muted-foreground">A prévia aparece aqui</div>
            )}
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="grid gap-0.5">
              <Label htmlFor={`${id}-crop`}>Cortar faixas pretas</Label>
              <p className="text-xs text-muted-foreground">Para vídeos em formato de cinema, com faixas pretas em cima e embaixo: amplia o vídeo para preencher a abertura.</p>
            </div>
            <Switch id={`${id}-crop`} checked={crop} onCheckedChange={setCrop} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={!video}>Usar este vídeo</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
