import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, Lock, PackagePlus, RefreshCcw, Save, Search, Unlock, Upload } from 'lucide-react'
import { PageHeader, Loading, ErrorState, SessionStatusBadge, EmptyState } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Progress } from '@/components/ui/progress'
import { NumberInput } from '@/components/common/NumberInput'
import { ConfirmDialog, ReasonDialog } from '@/components/common/Dialogs'
import { ImportWizard } from '@/components/common/ImportWizard'
import { ExportMenu } from '@/components/common/ExportMenu'
import { SyncStatus } from '@/components/common/SyncStatus'
import { NotesInput } from '@/pages/bar-general/BarSessionPage'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { overlayQueued, useRowAutosave } from '@/hooks/useRowAutosave'
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { fetchAll } from '@/lib/queries'
import { calcKitchen, pctChange, sumBy } from '@/lib/calc'
import { collator, formatDate, formatMoney, formatNumber, formatPercent, normalizeName } from '@/lib/format'
import { UNIT_LABELS, UNIT_SHORT } from '@/lib/units'
import { cellKeyDown } from '@/lib/cellNav'
import type { KitchenItem, KitchenSession } from '@/lib/types'
import { toRomanianError } from '@/lib/errors'
import { useSyncState } from '@/lib/syncStatus'
import { cn } from '@/lib/utils'

export default function KitchenSessionPage() {
  const { id = '' } = useParams()
  const { can, role } = useAuth()
  const fin = can('financials.view')
  const qc = useQueryClient()
  const sync = useSyncState()
  const sKey = ['kitchen_session', id]
  const iKey = ['kitchen_items', id]
  useRealtime([{ table: 'kitchen_inventory_sessions', filter: `id=eq.${id}` }, { table: 'kitchen_inventory_items', filter: `session_id=eq.${id}` }], [sKey, iKey])

  const session = useQuery({
    queryKey: sKey,
    queryFn: async () => {
      const { data, error } = await supabase.from('kitchen_inventory_sessions').select('*').eq('id', id).single()
      if (error) throw error
      return data as KitchenSession
    },
  })
  const items = useQuery({
    queryKey: iKey,
    queryFn: async () => overlayQueued('kitchen_inventory_items', await fetchAll<KitchenItem>((a, b) => supabase.from('kitchen_inventory_items').select('*').eq('session_id', id).order('product_name').range(a, b))),
  })
  // Inventarul anterior finalizat: pentru diferențe și variație procentuală.
  const previous = useQuery({
    queryKey: ['kitchen_prev', session.data?.previous_session_id],
    enabled: fin && !!session.data?.previous_session_id,
    queryFn: async () => {
      const { data, error } = await supabase.from('kitchen_inventory_items').select('product_id, category_name, valoare_stoc').eq('session_id', session.data!.previous_session_id!)
      if (error) throw error
      return data as { product_id: string; category_name: string | null; valoare_stoc: number | null }[]
    },
  })
  const { schedule, flushNow } = useRowAutosave<KitchenItem>({ table: 'kitchen_inventory_items', queryKey: iKey, scope: id })
  useUnsavedWarning()

  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [finalOpen, setFinalOpen] = useState(false)
  const [reopen, setReopen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const s = session.data
  const editable = !!s && ((role === 'administrator' && s.status !== 'finalizat') || (role === 'bucatarie' && s.status === 'ciorna'))
  const priceEditable = editable && role === 'administrator'

  const rows = useMemo(() => (items.data ?? []).map((i) => ({ ...i, ...calcKitchen(i.stoc_faptic, i.purchase_price, i.package_qty) })), [items.data])
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category_name ?? 'Fără categorie'))].sort(collator.compare), [rows])
  const filtered = useMemo(() => {
    const nq = normalizeName(q)
    return rows
      .filter((r) => cat === 'all' || (r.category_name ?? 'Fără categorie') === cat)
      .filter((r) => !nq || normalizeName(r.product_name).includes(nq))
      .filter((r) => !onlyMissing || r.stoc_faptic === null)
      .sort((a, b) => collator.compare(a.category_name ?? '', b.category_name ?? '') || collator.compare(a.product_name, b.product_name))
  }, [rows, q, cat, onlyMissing])
  const missing = rows.filter((r) => r.stoc_faptic === null)
  const total = sumBy(rows, (r) => r.valoare_stoc)
  const prevTotal = previous.data ? sumBy(previous.data, (r) => r.valoare_stoc) : null
  const prevByCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of previous.data ?? []) m.set(r.category_name ?? 'Fără categorie', (m.get(r.category_name ?? 'Fără categorie') ?? 0) + Number(r.valoare_stoc ?? 0))
    return m
  }, [previous.data])

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: sKey }), qc.invalidateQueries({ queryKey: iKey }), qc.invalidateQueries({ queryKey: ['kitchen_sessions'] })])

  if (session.isLoading || items.isLoading) return <Loading />
  if (session.error) return <ErrorState error={session.error} />
  if (!s) return null

  const exportDoc = () => ({
    title: 'Inventar lunar bucătărie',
    period: formatDate(s.inventory_date),
    subtitle: `Status: ${s.status === 'finalizat' ? 'Finalizat' : s.status === 'redeschis' ? 'Redeschis' : 'Ciornă'}`,
    filename: `Inventar_bucatarie_${s.inventory_date}`,
    groupBy: 'category_name',
    summary: fin && prevTotal !== null ? [{ label: 'Diferență față de inventarul anterior', value: `${formatMoney(total - prevTotal)} (${formatPercent(pctChange(total, prevTotal))})` }] : undefined,
    columns: [
      { key: 'nr', header: 'Nr. crt.', type: 'number' as const, width: 7 },
      { key: 'product_name', header: 'Produs', width: 30 },
      { key: 'unit_label', header: 'U.M.', width: 8 },
      { key: 'stoc_faptic', header: 'Stoc faptic', type: 'qty' as const },
      ...(fin ? [{ key: 'pret', header: 'Preț unitar', width: 18 }, { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money' as const, total: true }] : []),
      { key: 'notes', header: 'Observații', width: 24 },
    ],
    rows: filtered.map((r, n) => ({ ...r, nr: n + 1, unit_label: UNIT_LABELS[r.unit], category_name: r.category_name ?? 'Fără categorie', pret: r.purchase_price === null ? '' : `${formatMoney(r.purchase_price)} / ${formatNumber(r.package_qty)} ${UNIT_SHORT[r.unit]}` })),
  })

  let lastCat: string | null = null
  let ri = 0
  return (
    <div className="pb-24">
      <Link to="/bucatarie" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Toate inventarele</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">Inventar bucătărie – {formatDate(s.inventory_date)} <SessionStatusBadge status={s.status} /></span>}
        description="Câmpurile goale înseamnă „nenumărat”; introduceți 0 pentru stoc zero."
        actions={
          <>
            <SyncStatus />
            <ExportMenu build={exportDoc} />
            {editable && role === 'administrator' && <Button variant="outline" onClick={() => setImportOpen(true)}><Upload /> Import</Button>}
            {editable && (
              <Button variant="outline" onClick={async () => {
                try { const n = await rpc<number>('sync_inventory_products', { p_module: 'bucatarie', p_session_id: id }); toast.success(n ? `${n} produse noi adăugate.` : 'Toate produsele active sunt deja incluse.'); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
              }}><PackagePlus /> Produse noi</Button>
            )}
            {priceEditable && (
              <Button variant="outline" onClick={async () => {
                try { const n = await rpc<number>('refresh_inventory_prices', { p_module: 'bucatarie', p_session_id: id }); toast.success(`Prețuri actualizate la ${n} produse.`); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
              }}><RefreshCcw /> Prețuri</Button>
            )}
            {can('kitchen.reopen') && s.status === 'finalizat' && <Button variant="outline" onClick={() => setReopen(true)}><Unlock /> Redeschide</Button>}
          </>
        }
      />

      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border bg-card px-3 py-2">
          <p className="text-[11px] uppercase text-muted-foreground">Progres numărare</p>
          <p className="font-semibold">{rows.length - missing.length} / {rows.length}</p>
          <Progress value={rows.length ? ((rows.length - missing.length) / rows.length) * 100 : 0} className="mt-1" />
        </div>
        {fin && <div className="rounded-lg border bg-card px-3 py-2"><p className="text-[11px] uppercase text-muted-foreground">Valoare totală stoc</p><p className="font-semibold tabular-nums" data-testid="kitchen-total">{formatMoney(total)}</p></div>}
        {fin && <div className="rounded-lg border bg-card px-3 py-2"><p className="text-[11px] uppercase text-muted-foreground">Diferență față de anterior</p><p className="font-semibold tabular-nums">{prevTotal === null ? '—' : formatMoney(total - prevTotal)}</p></div>}
        {fin && <div className="rounded-lg border bg-card px-3 py-2"><p className="text-[11px] uppercase text-muted-foreground">Variație procentuală</p><p className="font-semibold tabular-nums">{prevTotal === null ? '—' : formatPercent(pctChange(total, prevTotal))}</p></div>}
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută produs…" className="pl-8" /></div>
        <Select value={cat} onValueChange={setCat}><SelectTrigger className="w-52"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Toate categoriile</SelectItem>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
        <label className="flex items-center gap-2 text-sm"><Switch checked={onlyMissing} onCheckedChange={setOnlyMissing} /> Doar necompletate ({missing.length})</label>
      </div>

      {filtered.length === 0 ? <EmptyState title="Niciun produs" /> : (
        <div className="overflow-auto rounded-xl border bg-card" style={{ maxHeight: '68vh' }}>
          <table className="sheet-table w-full min-w-[760px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-xs uppercase text-muted-foreground">
                <th className="w-10 px-2 py-2 text-left">Nr.</th><th className="px-2 py-2 text-left">Produs</th><th className="px-2 py-2 text-left">Categorie</th><th className="px-2 py-2 text-left">U.M.</th>
                <th className="w-36 px-2 py-2 text-right">Stoc faptic</th>
                {fin && <th className="w-40 px-2 py-2 text-right">Preț unitar</th>}
                {fin && <th className="px-2 py-2 text-right">Valoare stoc</th>}
                <th className="px-2 py-2 text-left">Observații</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const c = r.category_name ?? 'Fără categorie'
                const header = c !== lastCat
                lastCat = c
                const idx = ri++
                const catRows = rows.filter((x) => (x.category_name ?? 'Fără categorie') === c)
                const catTotal = sumBy(catRows, (x) => x.valoare_stoc)
                const prevCat = prevByCat.get(c)
                return [
                  header && (
                    <tr key={`h-${c}`} className="bg-secondary/70">
                      <td colSpan={fin ? 8 : 6} className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide">
                        <span className="flex">{c}<span className="ml-auto font-normal normal-case text-muted-foreground">{catRows.length} produse{fin && ` · ${formatMoney(catTotal)}${prevCat !== undefined ? ` (${formatPercent(pctChange(catTotal, prevCat))})` : ''}`}</span></span>
                      </td>
                    </tr>
                  ),
                  <tr key={r.id} className={cn('hover:bg-muted/40', r.stoc_faptic === null && editable && 'bg-warning-bg/60')}>
                    <td className="px-2 py-1 text-xs text-muted-foreground">{idx + 1}</td>
                    <td className="px-2 py-1 font-medium">{r.product_name}{r.stoc_faptic === null && editable && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-warning" aria-label="Necompletat" />}</td>
                    <td className="px-2 py-1 text-xs text-muted-foreground">{r.category_name}</td>
                    <td className="px-2 py-1 text-xs">{UNIT_LABELS[r.unit]}</td>
                    <td className="px-1 py-1">
                      {editable ? <NumberInput value={r.stoc_faptic} onValueChange={(v) => schedule(r.id, { stoc_faptic: v })} placeholder="—" data-row={idx} data-col="stoc" onKeyDown={cellKeyDown} aria-label={`Stoc faptic ${r.product_name}`} /> : <span className="num block">{formatNumber(r.stoc_faptic)}</span>}
                    </td>
                    {fin && (
                      <td className="px-1 py-1 text-right">
                        {priceEditable ? <NumberInput value={r.purchase_price} onValueChange={(v) => schedule(r.id, { purchase_price: v })} maxDecimals={4} data-row={idx} data-col="pret" onKeyDown={cellKeyDown} aria-label={`Preț ${r.product_name}`} /> : <span className="num block">{formatMoney(r.purchase_price)}</span>}
                        <span className="block text-[10px] text-muted-foreground">per {formatNumber(r.package_qty)} {UNIT_SHORT[r.unit]}</span>
                      </td>
                    )}
                    {fin && <td className="num px-2 py-1">{formatMoney(r.valoare_stoc)}</td>}
                    <td className="px-1 py-1">{editable ? <NotesInput value={r.notes} onSave={(v) => schedule(r.id, { notes: v })} /> : <span className="text-xs text-muted-foreground">{r.notes}</span>}</td>
                  </tr>,
                ]
              })}
            </tbody>
            {fin && (
              <tfoot className="sticky bottom-0 bg-muted font-semibold">
                <tr><td colSpan={6} className="px-2 py-2 text-right">TOTAL INVENTAR BUCĂTĂRIE</td><td className="num px-2 py-2">{formatMoney(total)}</td><td /></tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {editable && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-3 pt-3 backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-[1600px] items-center gap-2">
            <p className="hidden flex-1 text-xs sm:block">{missing.length ? <span className="text-warning">{missing.length} produse necompletate</span> : <span className="text-success">Toate cantitățile sunt completate</span>}</p>
            <Button variant="outline" size="lg" className="flex-1 sm:flex-none" onClick={async () => { await flushNow(); toast.success(sync.online ? 'Ciorna a fost salvată pe server.' : 'Offline: ciorna este păstrată local și se va sincroniza automat.') }}><Save /> Salvează ciorna</Button>
            <Button size="lg" className="flex-1 sm:flex-none" onClick={() => setFinalOpen(true)} disabled={!sync.online} data-testid="finalize-kitchen"><Lock /> {role === 'bucatarie' ? 'Trimite inventarul' : 'Finalizează'}</Button>
          </div>
        </div>
      )}

      <ConfirmDialog open={finalOpen} onOpenChange={setFinalOpen} title="Finalizare inventar bucătărie" wide confirmLabel="Finalizează și blochează" confirmDisabled={missing.length > 0}
        description="După finalizare cantitățile și prețurile sunt păstrate ca istorice și nu mai pot fi modificate (doar administratorul poate redeschide)."
        onConfirm={async () => {
          try {
            await flushNow()
            await rpc('finalize_kitchen_session', { p_session_id: id })
            toast.success('Inventarul a fost finalizat.')
            setFinalOpen(false)
            await refresh()
          } catch (e) { toast.error(toRomanianError(e)) }
        }}>
        {missing.length > 0 ? (
          <div className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm">
            <p className="font-medium text-warning">Lipsesc cantitățile pentru {missing.length} produse:</p>
            <p className="mt-1 text-xs">{missing.slice(0, 20).map((m) => m.product_name).join(', ')}{missing.length > 20 && '…'}</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => { setFinalOpen(false); setOnlyMissing(true) }}>Arată produsele necompletate</Button>
          </div>
        ) : (
          <ul className="rounded-md bg-muted p-3 text-sm">
            <li>Produse numărate: <strong>{rows.length}</strong></li>
            {fin && <li>Valoare totală: <strong>{formatMoney(total)}</strong></li>}
          </ul>
        )}
      </ConfirmDialog>
      <ReasonDialog open={reopen} onOpenChange={setReopen} title="Redeschidere inventar bucătărie" confirmLabel="Redeschide"
        onConfirm={async (reason) => { try { await rpc('reopen_kitchen_session', { p_session_id: id, p_reason: reason }); toast.success('Inventarul a fost redeschis.'); setReopen(false); await refresh() } catch (e) { toast.error(toRomanianError(e)) } }} />
      <ImportWizard open={importOpen} onOpenChange={setImportOpen} kind="inventar_bucatarie" target={{ module: 'bucatarie', sessionId: id, label: `Inventar bucătărie ${formatDate(s.inventory_date)}` }} onDone={() => void refresh()} />
    </div>
  )
}
