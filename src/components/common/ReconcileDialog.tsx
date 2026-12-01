import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { rpc } from '@/lib/sync'
import { formatNumber } from '@/lib/format'
import { toRomanianError } from '@/lib/errors'
import { UNIT_SHORT } from '@/lib/units'
import type { UnitMeasure } from '@/lib/types'

interface Disc { product_id: string; product_name: string; unit: UnitMeasure; stoc_final_anterior: number; diferenta: number; stoc_inceput_curent?: number; stoc_initial_curent?: number }

/** Reconcilierea diferențelor dintre stocul final al perioadei anterioare și stocul de început al perioadei curente. */
export function ReconcileDialog({ open, onOpenChange, kind, id, locked, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; kind: 'shift' | 'bar'; id: string; locked: boolean; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState<'aplica' | 'accepta' | null>(null)
  const q = useQuery({
    queryKey: ['discrepancies', kind, id],
    enabled: open,
    queryFn: () => rpc<Disc[]>(kind === 'shift' ? 'shift_discrepancies' : 'bar_session_discrepancies', kind === 'shift' ? { p_shift_id: id } : { p_session_id: id }),
  })
  const run = async (mode: 'aplica' | 'accepta') => {
    setBusy(mode)
    try {
      await rpc(kind === 'shift' ? 'reconcile_shift' : 'reconcile_bar_session', kind === 'shift' ? { p_shift_id: id, p_mode: mode, p_reason: reason } : { p_session_id: id, p_mode: mode, p_reason: reason })
      toast.success(mode === 'aplica' ? 'Stocurile de început au fost aliniate.' : 'Diferențele au fost acceptate și înregistrate în audit.')
      setReason('')
      onDone()
      onOpenChange(false)
    } catch (e) {
      toast.error(toRomanianError(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Reconciliere stoc de început</DialogTitle>
          <DialogDescription>
            Perioada anterioară a fost corectată după deschiderea acestei perioade. Valorile NU au fost suprascrise automat – alegeți explicit cum se rezolvă diferențele.
          </DialogDescription>
        </DialogHeader>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Se încarcă diferențele…</p> : !q.data?.length ? (
          <p className="text-sm text-muted-foreground">Nu există diferențe.</p>
        ) : (
          <div className="max-h-[40vh] overflow-auto rounded-md border">
            <Table>
              <TableHeader><TableRow><TableHead>Produs</TableHead><TableHead className="text-right">Stoc final anterior</TableHead><TableHead className="text-right">Stoc început curent</TableHead><TableHead className="text-right">Diferență</TableHead></TableRow></TableHeader>
              <TableBody>
                {q.data.map((d) => (
                  <TableRow key={d.product_id}>
                    <TableCell>{d.product_name}</TableCell>
                    <TableCell className="num">{formatNumber(d.stoc_final_anterior)} {UNIT_SHORT[d.unit]}</TableCell>
                    <TableCell className="num">{formatNumber(d.stoc_inceput_curent ?? d.stoc_initial_curent)} {UNIT_SHORT[d.unit]}</TableCell>
                    <TableCell className={`num font-medium ${d.diferenta < 0 ? 'text-destructive' : 'text-warning'}`}>{formatNumber(d.diferenta)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {locked && <p className="text-xs text-warning">Perioada curentă este închisă: pentru a prelua valorile anterioare, redeschideți-o mai întâi. Puteți totuși accepta diferențele.</p>}
        <div className="grid gap-1.5"><Label>Motiv (obligatoriu)</Label><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Închide</Button>
          <Button variant="secondary" disabled={reason.trim().length < 3 || !!busy} onClick={() => void run('accepta')}>{busy === 'accepta' && <Loader2 className="animate-spin" />} Acceptă diferențele</Button>
          <Button disabled={reason.trim().length < 3 || !!busy || locked} onClick={() => void run('aplica')}>{busy === 'aplica' && <Loader2 className="animate-spin" />} Preia stocul final anterior</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
