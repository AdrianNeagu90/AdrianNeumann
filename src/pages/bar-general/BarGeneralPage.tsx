import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, Plus, Trash2 } from 'lucide-react'
import { PageHeader, EmptyState, Loading, ErrorState, SessionStatusBadge } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/common/Dialogs'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { formatDate, formatDateTime, formatMoney, todayRO, firstOfMonth } from '@/lib/format'
import type { BarSession } from '@/lib/types'
import { toRomanianError } from '@/lib/errors'

type Row = BarSession & { totals: { valoare_stoc: number; valoare_vanduta: number; valoare_protocol: number; negative: number } }

export default function BarGeneralPage() {
  const { can } = useAuth()
  const editable = can('bar_general.edit')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [from, setFrom] = useState(() => firstOfMonth(todayRO()).slice(0, 5) + '01-01')
  const [to, setTo] = useState(todayRO())
  const [newOpen, setNewOpen] = useState(false)
  const [newDate, setNewDate] = useState(todayRO())
  const [del, setDel] = useState<BarSession | null>(null)
  const key = ['bar_sessions', from, to]
  useRealtime([{ table: 'bar_inventory_sessions' }], [key])

  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bar_inventory_sessions')
        .select('*, bar_inventory_items(valoare_stoc, valoare_vanduta, valoare_protocol, stoc_final)')
        .gte('inventory_date', from)
        .lte('inventory_date', to)
        .order('inventory_date', { ascending: false })
      if (error) throw error
      return (data as (BarSession & { bar_inventory_items: { valoare_stoc: number | null; valoare_vanduta: number | null; valoare_protocol: number | null; stoc_final: number }[] })[]).map((s) => {
        const items = s.bar_inventory_items ?? []
        const sum = (k: 'valoare_stoc' | 'valoare_vanduta' | 'valoare_protocol') => items.reduce((a, i) => a + Number(i[k] ?? 0), 0)
        return { ...s, totals: { valoare_stoc: sum('valoare_stoc'), valoare_vanduta: sum('valoare_vanduta'), valoare_protocol: sum('valoare_protocol'), negative: items.filter((i) => Number(i.stoc_final) < 0).length } } as Row
      })
    },
  })

  return (
    <div>
      <PageHeader
        title="Inventar Bar – Stoc general"
        description="Instantanee zilnice ale stocului general al barului. Stocul final este reportat automat ca stoc inițial în perioada următoare."
        actions={editable && <Button onClick={() => setNewOpen(true)} data-testid="new-bar-session"><Plus /> Inventar nou</Button>}
      />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><Label className="text-xs">De la</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></div>
        <div className="grid gap-1"><Label className="text-xs">Până la</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" /></div>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data?.length ? (
        <EmptyState title="Niciun inventar în perioada selectată" description="Creați primul inventar general de bar. Stocul inițial se preia din ultimul inventar finalizat." action={editable && <Button onClick={() => setNewOpen(true)}><Plus /> Inventar nou</Button>} />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Valoare stoc (cost)</TableHead>
                <TableHead className="text-right">Valoare vândută</TableHead><TableHead className="text-right">Valoare protocol</TableHead>
                <TableHead>Semnalări</TableHead><TableHead>Finalizat</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => navigate(`/bar/general/${s.id}`)}>
                  <TableCell className="font-medium"><Link to={`/bar/general/${s.id}`} onClick={(e) => e.stopPropagation()}>{formatDate(s.inventory_date)}</Link></TableCell>
                  <TableCell><SessionStatusBadge status={s.status} /></TableCell>
                  <TableCell className="num">{formatMoney(s.totals.valoare_stoc)}</TableCell>
                  <TableCell className="num">{formatMoney(s.totals.valoare_vanduta)}</TableCell>
                  <TableCell className="num">{formatMoney(s.totals.valoare_protocol)}</TableCell>
                  <TableCell className="space-x-1">
                    {s.needs_reconciliation && <span className="inline-flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" /> Reconciliere</span>}
                    {s.totals.negative > 0 && <span className="text-xs text-destructive">{s.totals.negative} stocuri negative</span>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(s.finalized_at)}</TableCell>
                  <TableCell className="text-right">
                    {editable && s.status === 'ciorna' && (
                      <Button size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); setDel(s) }} aria-label="Șterge ciorna"><Trash2 /></Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        title="Inventar general nou"
        description="Se încarcă toate produsele active de bar. Stocul inițial = stocul final din ultimul inventar finalizat anterior datei."
        confirmLabel="Creează"
        onConfirm={async () => {
          try {
            const id = await rpc<string>('create_bar_session', { p_date: newDate })
            toast.success('Inventarul a fost creat.')
            setNewOpen(false)
            await qc.invalidateQueries({ queryKey: ['bar_sessions'] })
            navigate(`/bar/general/${id}`)
          } catch (e) {
            toast.error(toRomanianError(e))
          }
        }}
      >
        <div className="grid gap-1.5"><Label>Data inventarului</Label><Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} data-testid="new-bar-date" /></div>
      </ConfirmDialog>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Ștergere ciornă"
        description={`Ciorna din ${formatDate(del?.inventory_date)} va fi ștearsă definitiv. Inventarele finalizate nu pot fi șterse.`}
        destructive
        confirmLabel="Șterge"
        onConfirm={async () => {
          const { error } = await supabase.from('bar_inventory_sessions').delete().eq('id', del!.id)
          if (error) return void toast.error(toRomanianError(error))
          toast.success('Ciorna a fost ștearsă.')
          setDel(null)
          await qc.invalidateQueries({ queryKey: ['bar_sessions'] })
        }}
      />
    </div>
  )
}
