import { useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'

export function ConfirmDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: ReactNode
  children?: ReactNode
  confirmLabel?: string
  destructive?: boolean
  onConfirm: () => Promise<unknown> | unknown
  wide?: boolean
  confirmDisabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={props.open} onOpenChange={(o) => !busy && props.onOpenChange(o)}>
      <DialogContent wide={props.wide}>
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          {props.description && <DialogDescription asChild><div>{props.description}</div></DialogDescription>}
        </DialogHeader>
        {props.children}
        <DialogFooter>
          <Button variant="outline" onClick={() => props.onOpenChange(false)} disabled={busy}>
            Anulează
          </Button>
          <Button
            variant={props.destructive ? 'destructive' : 'default'}
            disabled={busy || props.confirmDisabled}
            onClick={async () => {
              setBusy(true)
              try {
                await props.onConfirm()
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            {props.confirmLabel ?? 'Confirmă'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Dialog care cere un motiv obligatoriu (redeschidere, corecții, reconciliere). */
export function ReasonDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: ReactNode
  confirmLabel?: string
  destructive?: boolean
  children?: ReactNode
  onConfirm: (reason: string) => Promise<unknown> | unknown
}) {
  const [reason, setReason] = useState('')
  return (
    <ConfirmDialog
      open={props.open}
      onOpenChange={(o) => {
        if (!o) setReason('')
        props.onOpenChange(o)
      }}
      title={props.title}
      description={props.description}
      confirmLabel={props.confirmLabel}
      destructive={props.destructive}
      confirmDisabled={reason.trim().length < 3}
      onConfirm={async () => {
        await props.onConfirm(reason.trim())
        setReason('')
      }}
    >
      {props.children}
      <div className="grid gap-1.5">
        <Label htmlFor="reason">Motiv (obligatoriu)</Label>
        <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Descrieți motivul modificării…" />
      </div>
    </ConfirmDialog>
  )
}

/** Confirmare prin tastarea unui cuvânt (operațiuni ireversibile). */
export function TypedConfirmDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: ReactNode
  word: string
  confirmLabel?: string
  onConfirm: () => Promise<unknown> | unknown
  children?: ReactNode
}) {
  const [text, setText] = useState('')
  return (
    <ConfirmDialog
      open={props.open}
      onOpenChange={(o) => {
        if (!o) setText('')
        props.onOpenChange(o)
      }}
      title={props.title}
      description={props.description}
      destructive
      confirmLabel={props.confirmLabel}
      confirmDisabled={text !== props.word}
      onConfirm={props.onConfirm}
      wide
    >
      {props.children}
      <div className="grid gap-1.5">
        <Label htmlFor="typed">
          Tastați <span className="font-mono font-bold">{props.word}</span> pentru a confirma
        </Label>
        <Input id="typed" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      </div>
    </ConfirmDialog>
  )
}
