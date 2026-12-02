"use client"

import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { Plus } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { createLeadAction } from "@/server/lead-actions"
import { EMPTY_LEAD, LeadForm } from "./lead-form"

export function CreateLeadDialog({ orgId, slug }: { orgId: string; slug: string }) {
  const [open, setOpen] = React.useState(false)
  const router = useRouter()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden /> Novo lead
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo lead</DialogTitle>
          <DialogDescription>Cadastro manual. O score de oportunidade é calculado automaticamente.</DialogDescription>
        </DialogHeader>
        <LeadForm
          defaultValues={EMPTY_LEAD}
          submitLabel="Criar lead"
          action={(values) => createLeadAction({ orgId, values })}
          onSuccess={(data, message) => {
            toast.success(message ?? "Lead criado.")
            setOpen(false)
            router.push(`/o/${slug}/leads/${data.id}`)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
