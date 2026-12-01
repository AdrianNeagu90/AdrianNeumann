import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, PlayCircle } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/common/DateInput'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/hooks/useAuth'
import { settingValue, useSettings } from '@/lib/queries'
import { rpc } from '@/lib/sync'
import { addDays, daysBetweenInclusive, formatTime, todayRO } from '@/lib/format'
import { toRomanianError } from '@/lib/errors'
import { useSyncState } from '@/lib/syncStatus'

export function StartShiftForm({ onStarted }: { onStarted: (id: string) => void }) {
  const { profile } = useAuth()
  const settings = useSettings()
  const sync = useSyncState()
  const qc = useQueryClient()
  const days = Number(settingValue(settings.data, 'shift_default_days', 2))
  const maxDays = Number(settingValue(settings.data, 'shift_max_days', 7))
  const [name, setName] = useState(profile?.full_name ?? '')
  const [start, setStart] = useState(todayRO())
  const [end, setEnd] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  // Identificator unic al cererii: protejează împotriva dublei trimiteri.
  const requestId = useMemo(() => crypto.randomUUID(), [])
  const endDate = end ?? addDays(start, Math.max(1, days) - 1)
  const duration = daysBetweenInclusive(start, endDate)

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl"><PlayCircle className="h-5 w-5 text-primary" /> Începe o tură nouă</CardTitle>
        <CardDescription>Stocul de început este preluat automat din stocul final al turei anterioare închise.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim()) return toast.error('Introduceți numele barmanului.')
            if (endDate < start) return toast.error('Data de sfârșit nu poate fi înaintea datei de început.')
            setBusy(true)
            try {
              const id = await rpc<string>('start_shift', { p_start_date: start, p_end_date: endDate, p_notes: notes || null, p_barman_name: name, p_client_request_id: requestId })
              toast.success('Tura a fost deschisă.')
              await qc.invalidateQueries({ queryKey: ['shifts'] })
              onStarted(id)
            } catch (err) {
              toast.error(toRomanianError(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <div className="grid gap-1.5"><Label htmlFor="barman">Nume barman</Label><Input id="barman" value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-base" required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="start">Data început tură</Label><DateInput id="start" value={start} onChange={(e) => { setStart(e.target.value); setEnd(null) }} className="h-12 text-base" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="end">Data sfârșit tură</Label><DateInput id="end" value={endDate} min={start} onChange={(e) => setEnd(e.target.value)} className="h-12 text-base" required /></div>
          </div>
          <p className="text-xs text-muted-foreground">Durată: {duration} {duration === 1 ? 'zi' : 'zile'} (implicit {days}, maxim {maxDays}) · Ora deschiderii: {formatTime(new Date())}</p>
          <div className="grid gap-1.5"><Label htmlFor="notes">Observații</Label><Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <Button type="submit" size="xl" disabled={busy || !sync.online} data-testid="start-shift">
            {busy && <Loader2 className="animate-spin" />} Deschide tura
          </Button>
          {!sync.online && <p className="text-center text-xs text-warning">Deschiderea turei necesită conexiune la server.</p>}
        </form>
      </CardContent>
    </Card>
  )
}
