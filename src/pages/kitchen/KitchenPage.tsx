import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { PageHeader, Loading, ErrorState, EmptyState, SessionStatusBadge } from '@/components/common/Page'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/common/DateInput'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/common/Dialogs'
import { ExportMenu } from '@/components/common/ExportMenu'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { collator, firstOfMonth, formatDate, formatMoney, formatNumber, formatPercent, todayRO } from '@/lib/format'
import { pctChange } from '@/lib/calc'
import type { KitchenSession, UnitMeasure } from '@/lib/types'
import { UNIT_SHORT } from '@/lib/units'
import { toRomanianError } from '@/lib/errors'

type Row = KitchenSession & { total: number; missing: number; count: number }

export function useKitchenSessions() {
  return useQuery({
    queryKey: ['kitchen_sessions'],
    queryFn: async () => {
      const { data, error } = await supabase.from('kitchen_inventory_sessions').select('*, kitchen_inventory_items(valoare_stoc, stoc_faptic)').order('inventory_date', { ascending: false })
      if (error) throw error
      return (data as (KitchenSession & { kitchen_inventory_items: { valoare_stoc: number | null; stoc_faptic: number | null }[] })[]).map((s) => ({
        ...s,
        total: s.kitchen_inventory_items.reduce((a, i) => a + Number(i.valoare_stoc ?? 0), 0),
        missing: s.kitchen_inventory_items.filter((i) => i.stoc_faptic === null).length,
        count: s.kitchen_inventory_items.length,
      })) as Row[]
    },
  })
}

export default function KitchenPage() {
  const { can } = useAuth()
  const fin = can('financials.view')
  return (
    <div>
      <PageHeader title="Inventar Bucătărie" description="Inventar lunar (standard în prima zi a lunii). Valoare stoc = Stoc faptic × Preț unitar de achiziție, cu conversia unităților." />
      {fin ? (
        <Tabs defaultValue="inventare">
          <TabsList><TabsTrigger value="inventare">Inventare</TabsTrigger><TabsTrigger value="comparatie">Comparație perioade</TabsTrigger></TabsList>
          <TabsContent value="inventare"><KitchenList /></TabsContent>
          <TabsContent value="comparatie"><KitchenComparison /></TabsContent>
        </Tabs>
      ) : <KitchenList />}
    </div>
  )
}

function KitchenList() {
  const { can, role } = useAuth()
  const fin = can('financials.view')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const sessions = useKitchenSessions()
  useRealtime([{ table: 'kitchen_inventory_sessions' }], [['kitchen_sessions']])
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(firstOfMonth(todayRO()))
  const [del, setDel] = useState<Row | null>(null)
  const alt = can('kitchen.alternate_dates')
  const canCreate = can('kitchen.edit')

  if (sessions.isLoading) return <Loading />
  if (sessions.error) return <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
  const rows = sessions.data ?? []
  return (
    <div className="space-y-3">
      {canCreate && <div className="flex justify-end"><Button onClick={() => { setDate(firstOfMonth(todayRO())); setOpen(true) }} data-testid="new-kitchen"><Plus /> Inventar lunar nou</Button></div>}
      {!rows.length ? <EmptyState title="Niciun inventar de bucătărie" description="Creați inventarul lunii curente. Se încarcă automat produsele active și ultimele prețuri de achiziție." /> : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Produse</TableHead><TableHead className="text-right">Necompletate</TableHead>{fin && <TableHead className="text-right">Valoare stoc</TableHead>}{fin && <TableHead className="text-right">Diferență</TableHead>}{fin && <TableHead className="text-right">Variație</TableHead>}<TableHead /></TableRow></TableHeader>
            <TableBody>
              {rows.map((s, idx) => {
                const prev = rows.slice(idx + 1).find((p) => p.status === 'finalizat')
                return (
                  <TableRow key={s.id} className="cursor-pointer" onClick={() => navigate(`/bucatarie/${s.id}`)}>
                    <TableCell className="font-medium"><Link to={`/bucatarie/${s.id}`} onClick={(e) => e.stopPropagation()}>{formatDate(s.inventory_date)}</Link></TableCell>
                    <TableCell><SessionStatusBadge status={s.status} /></TableCell>
                    <TableCell className="num">{s.count}</TableCell>
                    <TableCell className={`num ${s.missing ? 'text-warning' : ''}`}>{s.missing}</TableCell>
                    {fin && <TableCell className="num">{formatMoney(s.total)}</TableCell>}
                    {fin && <TableCell className="num">{prev ? formatMoney(s.total - prev.total) : '—'}</TableCell>}
                    {fin && <TableCell className="num">{prev ? formatPercent(pctChange(s.total, prev.total)) : '—'}</TableCell>}
                    <TableCell className="text-right">
                      {role === 'administrator' && s.status === 'ciorna' && <Button size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); setDel(s) }} aria-label="Șterge ciorna"><Trash2 /></Button>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Inventar lunar nou" confirmLabel="Creează"
        description={alt ? 'Data standard este prima zi a lunii; administratorul poate alege o dată alternativă.' : 'Inventarul se creează pentru prima zi a lunii curente.'}
        onConfirm={async () => {
          try {
            const id = await rpc<string>('create_kitchen_session', { p_date: date })
            toast.success('Inventarul a fost creat.')
            setOpen(false)
            await qc.invalidateQueries({ queryKey: ['kitchen_sessions'] })
            navigate(`/bucatarie/${id}`)
          } catch (e) { toast.error(toRomanianError(e)) }
        }}>
        <div className="grid gap-1.5"><Label>Data inventarului</Label><DateInput value={date} onChange={(e) => setDate(e.target.value)} disabled={!alt} /></div>
      </ConfirmDialog>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Ștergere ciornă" destructive confirmLabel="Șterge" description={`Ciorna din ${formatDate(del?.inventory_date)} va fi ștearsă.`}
        onConfirm={async () => {
          const { error } = await supabase.from('kitchen_inventory_sessions').delete().eq('id', del!.id)
          if (error) return void toast.error(toRomanianError(error))
          toast.success('Ciorna a fost ștearsă.')
          setDel(null)
          await qc.invalidateQueries({ queryKey: ['kitchen_sessions'] })
        }} />
    </div>
  )
}

interface CompRow { product_id: string; product_name: string; category_name: string | null; unit: UnitMeasure; qty_current: number | null; qty_previous: number | null; value_current: number | null; value_previous: number | null; value_diff: number; pct_change: number | null }

export function KitchenComparison() {
  const sessions = useKitchenSessions()
  const finalized = (sessions.data ?? []).filter((s) => s.status === 'finalizat')
  const [a, setA] = useState<string | null>(null)
  const [b, setB] = useState<string | null>(null)
  const cur = a ?? finalized[0]?.id ?? null
  const prev = b ?? finalized[1]?.id ?? null
  const q = useQuery({
    queryKey: ['kitchen_comparison', cur, prev],
    enabled: !!cur && !!prev,
    queryFn: () => rpc<CompRow[]>('kitchen_comparison', { p_current: cur, p_previous: prev }),
  })
  const byCat = useMemo(() => {
    const m = new Map<string, { cur: number; prev: number }>()
    for (const r of q.data ?? []) {
      const c = r.category_name ?? 'Fără categorie'
      const x = m.get(c) ?? { cur: 0, prev: 0 }
      x.cur += Number(r.value_current ?? 0)
      x.prev += Number(r.value_previous ?? 0)
      m.set(c, x)
    }
    return [...m.entries()].sort((x, y) => collator.compare(x[0], y[0]))
  }, [q.data])
  const label = (id: string | null) => formatDate(finalized.find((s) => s.id === id)?.inventory_date)
  if (sessions.isLoading) return <Loading />
  if (finalized.length < 2) return <EmptyState title="Sunt necesare cel puțin două inventare finalizate" />
  const tCur = byCat.reduce((s, [, v]) => s + v.cur, 0)
  const tPrev = byCat.reduce((s, [, v]) => s + v.prev, 0)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><Label className="text-xs">Inventar curent</Label>
          <Select value={cur ?? undefined} onValueChange={setA}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger><SelectContent>{finalized.map((s) => <SelectItem key={s.id} value={s.id}>{formatDate(s.inventory_date)}</SelectItem>)}</SelectContent></Select></div>
        <div className="grid gap-1"><Label className="text-xs">Comparat cu</Label>
          <Select value={prev ?? undefined} onValueChange={setB}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger><SelectContent>{finalized.map((s) => <SelectItem key={s.id} value={s.id}>{formatDate(s.inventory_date)}</SelectItem>)}</SelectContent></Select></div>
        <div className="ml-auto">
          <ExportMenu build={() => ({
            title: 'Comparație inventare bucătărie', period: `${label(cur)} față de ${label(prev)}`, filename: `Comparatie_bucatarie_${label(cur)}`, groupBy: 'category_name',
            columns: [
              { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.', width: 8 },
              { key: 'qty_previous', header: `Cantitate ${label(prev)}`, type: 'qty' }, { key: 'qty_current', header: `Cantitate ${label(cur)}`, type: 'qty' },
              { key: 'value_previous', header: `Valoare ${label(prev)}`, type: 'money', total: true }, { key: 'value_current', header: `Valoare ${label(cur)}`, type: 'money', total: true },
              { key: 'value_diff', header: 'Diferență', type: 'money', total: true }, { key: 'pct_change', header: 'Variație %', type: 'percent' },
            ],
            rows: (q.data ?? []).map((r) => ({ ...r, category_name: r.category_name ?? 'Fără categorie' })),
          })} />
        </div>
      </div>
      {q.isLoading ? <Loading /> : (
        <>
          <div className="rounded-xl border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Categorie</TableHead><TableHead className="text-right">{label(prev)}</TableHead><TableHead className="text-right">{label(cur)}</TableHead><TableHead className="text-right">Diferență</TableHead><TableHead className="text-right">Variație</TableHead></TableRow></TableHeader>
              <TableBody>
                {byCat.map(([c, v]) => (
                  <TableRow key={c}><TableCell>{c}</TableCell><TableCell className="num">{formatMoney(v.prev)}</TableCell><TableCell className="num">{formatMoney(v.cur)}</TableCell><TableCell className="num">{formatMoney(v.cur - v.prev)}</TableCell><TableCell className="num">{formatPercent(pctChange(v.cur, v.prev))}</TableCell></TableRow>
                ))}
              </TableBody>
              <TableFooter><TableRow><TableCell>Total bucătărie</TableCell><TableCell className="num">{formatMoney(tPrev)}</TableCell><TableCell className="num">{formatMoney(tCur)}</TableCell><TableCell className="num">{formatMoney(tCur - tPrev)}</TableCell><TableCell className="num">{formatPercent(pctChange(tCur, tPrev))}</TableCell></TableRow></TableFooter>
            </Table>
          </div>
          <div className="rounded-xl border bg-card">
            <Table wrapperClassName="max-h-[55vh]">
              <TableHeader><TableRow><TableHead>Produs</TableHead><TableHead>Categorie</TableHead><TableHead className="text-right">Cant. {label(prev)}</TableHead><TableHead className="text-right">Cant. {label(cur)}</TableHead><TableHead className="text-right">Valoare {label(prev)}</TableHead><TableHead className="text-right">Valoare {label(cur)}</TableHead><TableHead className="text-right">Diferență</TableHead><TableHead className="text-right">%</TableHead></TableRow></TableHeader>
              <TableBody>
                {(q.data ?? []).map((r) => (
                  <TableRow key={r.product_id}>
                    <TableCell className="font-medium">{r.product_name}</TableCell><TableCell className="text-xs text-muted-foreground">{r.category_name}</TableCell>
                    <TableCell className="num">{formatNumber(r.qty_previous)} {UNIT_SHORT[r.unit]}</TableCell><TableCell className="num">{formatNumber(r.qty_current)} {UNIT_SHORT[r.unit]}</TableCell>
                    <TableCell className="num">{formatMoney(r.value_previous)}</TableCell><TableCell className="num">{formatMoney(r.value_current)}</TableCell>
                    <TableCell className={`num ${r.value_diff < 0 ? 'text-destructive' : ''}`}>{formatMoney(r.value_diff)}</TableCell><TableCell className="num">{formatPercent(r.pct_change)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  )
}
