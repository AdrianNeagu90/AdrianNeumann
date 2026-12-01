import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, Lock, PackagePlus, RefreshCcw, Search, Unlock, Upload } from 'lucide-react'
import { PageHeader, Loading, ErrorState, SessionStatusBadge, EmptyState } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { NumberInput } from '@/components/common/NumberInput'
import { ConfirmDialog, ReasonDialog } from '@/components/common/Dialogs'
import { ReconcileDialog } from '@/components/common/ReconcileDialog'
import { ImportWizard } from '@/components/common/ImportWizard'
import { ExportMenu } from '@/components/common/ExportMenu'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { overlayQueued, useRowAutosave } from '@/hooks/useRowAutosave'
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { fetchAll } from '@/lib/queries'
import { calcBarGeneral, sumBy } from '@/lib/calc'
import { collator, formatDate, formatMoney, formatNumber, normalizeName } from '@/lib/format'
import { UNIT_LABELS, UNIT_SHORT } from '@/lib/units'
import { cellKeyDown } from '@/lib/cellNav'
import type { BarItem, BarSession } from '@/lib/types'
import type { ImportKind } from '@/lib/excelImport'
import { toRomanianError } from '@/lib/errors'
import { useSyncState } from '@/lib/syncStatus'
import { cn } from '@/lib/utils'

type Field = 'stoc_initial' | 'intrari' | 'iesiri' | 'protocol'
const FIELDS: { key: Field; label: string }[] = [
  { key: 'stoc_initial', label: 'Stoc inițial' },
  { key: 'intrari', label: 'Intrări' },
  { key: 'iesiri', label: 'Ieșiri' },
  { key: 'protocol', label: 'Protocol' },
]
const PAGE = 150

export default function BarSessionPage() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const sync = useSyncState()
  const sKey = ['bar_session', id]
  const iKey = ['bar_items', id]
  useRealtime([{ table: 'bar_inventory_sessions', filter: `id=eq.${id}` }, { table: 'bar_inventory_items', filter: `session_id=eq.${id}` }], [sKey, iKey])

  const session = useQuery({
    queryKey: sKey,
    queryFn: async () => {
      const { data, error } = await supabase.from('bar_inventory_sessions').select('*').eq('id', id).single()
      if (error) throw error
      return data as BarSession
    },
  })
  const items = useQuery({
    queryKey: iKey,
    queryFn: async () => {
      const rows = await fetchAll<BarItem>((a, b) => supabase.from('bar_inventory_items').select('*').eq('session_id', id).order('product_name').range(a, b))
      return overlayQueued('bar_inventory_items', rows)
    },
  })
  const { schedule, flushNow } = useRowAutosave<BarItem>({ table: 'bar_inventory_items', queryKey: iKey, scope: id })
  useUnsavedWarning()

  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [flag, setFlag] = useState<'all' | 'low' | 'neg'>('all')
  const [sort, setSort] = useState<'cat' | 'alpha'>('cat')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(0)
  const [confirmFinal, setConfirmFinal] = useState(false)
  const [reopen, setReopen] = useState(false)
  const [reconcile, setReconcile] = useState(false)
  const [importKind, setImportKind] = useState<ImportKind | null>(null)

  const s = session.data
  const editable = can('bar_general.edit') && !!s && s.status !== 'finalizat'
  const fin = can('financials.view')

  const computed = useMemo(() => (items.data ?? []).map((i) => ({ ...i, ...calcBarGeneral(i) })), [items.data])
  const categories = useMemo(() => [...new Set(computed.map((i) => i.category_name ?? 'Fără categorie'))].sort(collator.compare), [computed])
  const filtered = useMemo(() => {
    const nq = normalizeName(q)
    return computed
      .filter((i) => (cat === 'all' || (i.category_name ?? 'Fără categorie') === cat))
      .filter((i) => !nq || normalizeName(i.product_name).includes(nq))
      .filter((i) => flag === 'all' || (flag === 'neg' ? i.stoc_final < 0 : i.min_stock !== null && i.stoc_final < Number(i.min_stock)))
      .sort((a, b) => (sort === 'cat' ? collator.compare(a.category_name ?? '', b.category_name ?? '') : 0) || collator.compare(a.product_name, b.product_name))
  }, [computed, q, cat, flag, sort])
  const paged = filtered.length > PAGE ? filtered.slice(page * PAGE, page * PAGE + PAGE) : filtered
  const pages = Math.ceil(filtered.length / PAGE)

  const totals = {
    vanduta: sumBy(computed, (i) => i.valoare_vanduta),
    stoc: sumBy(computed, (i) => i.valoare_stoc),
    protocol: sumBy(computed, (i) => i.valoare_protocol),
    negative: computed.filter((i) => i.stoc_final < 0).length,
    low: computed.filter((i) => i.min_stock !== null && i.stoc_final < Number(i.min_stock)).length,
  }

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: sKey }), qc.invalidateQueries({ queryKey: iKey }), qc.invalidateQueries({ queryKey: ['bar_sessions'] })])

  const exportDoc = () => ({
    title: 'Inventar general bar',
    period: formatDate(s?.inventory_date),
    subtitle: `Status: ${s?.status === 'finalizat' ? 'Finalizat' : s?.status === 'redeschis' ? 'Redeschis' : 'Ciornă'}`,
    filename: `Inventar_bar_${s?.inventory_date}`,
    groupBy: 'category_name',
    columns: [
      { key: 'nr', header: 'Nr. crt.', type: 'number' as const, width: 7 },
      { key: 'product_name', header: 'Produs', width: 32 },
      { key: 'unit_label', header: 'U.M.', width: 8 },
      { key: 'stoc_initial', header: 'Stoc inițial', type: 'qty' as const },
      { key: 'intrari', header: 'Intrări', type: 'qty' as const },
      { key: 'iesiri', header: 'Ieșiri', type: 'qty' as const },
      { key: 'protocol', header: 'Protocol', type: 'qty' as const },
      { key: 'stoc_final', header: 'Stoc final', type: 'qty' as const },
      ...(fin
        ? [
            { key: 'pret', header: 'Preț unitar', type: 'money' as const },
            { key: 'valoare_vanduta', header: 'Valoare vândută', type: 'money' as const, total: true },
            { key: 'valoare_protocol', header: 'Valoare protocol', type: 'money' as const, total: true },
            { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money' as const, total: true },
          ]
        : []),
    ],
    rows: filtered.map((i, n) => ({ ...i, nr: n + 1, unit_label: UNIT_LABELS[i.unit], category_name: i.category_name ?? 'Fără categorie', pret: i.sale_price })),
  })

  if (session.isLoading || items.isLoading) return <Loading />
  if (session.error) return <ErrorState error={session.error} />
  if (!s) return null

  let lastCat: string | null = null
  let rowIndex = 0
  return (
    <div className="pb-20">
      <Link to="/bar/general" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Toate inventarele</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">Inventar bar – {formatDate(s.inventory_date)} <SessionStatusBadge status={s.status} /></span>}
        description={s.status === 'finalizat' ? 'Inventar finalizat și blocat. Valorile și prețurile istorice sunt păstrate.' : 'Valorile se salvează automat în baza de date. Prețurile sunt preluate din nomenclator.'}
        actions={
          <>
            <ExportMenu build={exportDoc} />
            {editable && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline"><Upload /> Import</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setImportKind('inventar_bar')}>Inventar bar (toate coloanele)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setImportKind('stoc_initial')}>Stoc inițial</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setImportKind('intrari')}>Intrări stoc</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {editable && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline"><RefreshCcw /> Actualizări</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={async () => {
                    try { const n = await rpc<number>('sync_inventory_products', { p_module: 'bar_general', p_session_id: id }); toast.success(`${n} produse noi adăugate.`); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
                  }}><PackagePlus /> Adaugă produsele noi din nomenclator</DropdownMenuItem>
                  <DropdownMenuItem onSelect={async () => {
                    try { const n = await rpc<number>('refresh_inventory_prices', { p_module: 'bar_general', p_session_id: id }); toast.success(`Prețuri actualizate la ${n} produse.`); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
                  }}><RefreshCcw /> Actualizează prețurile din nomenclator</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {can('bar_general.edit') && s.status === 'finalizat' && <Button variant="outline" onClick={() => setReopen(true)}><Unlock /> Redeschide</Button>}
            {editable && <Button onClick={() => setConfirmFinal(true)} disabled={!sync.online} data-testid="finalize-bar"><Lock /> Finalizează</Button>}
          </>
        }
      />

      {s.needs_reconciliation && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning-bg px-4 py-2 text-sm">
          <AlertTriangle className="h-4 w-4 text-warning" />
          <span>Stocul inițial diferă de stocul final al inventarului anterior (corecție ulterioară sau stoc negativ). Este necesară verificarea administratorului.</span>
          {can('bar_general.edit') && <Button size="sm" variant="outline" onClick={() => setReconcile(true)}>Reconciliază</Button>}
        </div>
      )}

      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Mini label="Produse" value={String(computed.length)} />
        {fin && <Mini label="Valoare vândută" value={formatMoney(totals.vanduta)} />}
        {fin && <Mini label="Valoare protocol (cost)" value={formatMoney(totals.protocol)} />}
        {fin && <Mini label="Valoare stoc (cost)" value={formatMoney(totals.stoc)} />}
        <Mini label="Semnalări" value={`${totals.negative} negative · ${totals.low} sub minim`} tone={totals.negative ? 'danger' : totals.low ? 'warning' : undefined} />
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} placeholder="Caută produs…" className="pl-8" /></div>
        <Select value={cat} onValueChange={(v) => { setCat(v); setPage(0) }}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Toate categoriile</SelectItem>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={flag} onValueChange={(v) => setFlag(v as typeof flag)}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Toate produsele</SelectItem><SelectItem value="low">Sub stoc minim</SelectItem><SelectItem value="neg">Stoc negativ</SelectItem></SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as typeof sort)}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="cat">Grupat pe categorii</SelectItem><SelectItem value="alpha">Alfabetic</SelectItem></SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? <EmptyState title="Niciun produs" description="Niciun produs nu corespunde filtrelor." /> : (
        <div className="overflow-auto rounded-xl border bg-card" style={{ maxHeight: '68vh' }}>
          <table className="sheet-table w-full min-w-[1100px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-xs uppercase text-muted-foreground">
                <th className="w-10 px-2 py-2 text-left">Nr.</th>
                <th className="px-2 py-2 text-left">Produs</th>
                <th className="px-2 py-2 text-left">Categorie</th>
                <th className="px-2 py-2 text-left">U.M.</th>
                {FIELDS.map((f) => <th key={f.key} className="w-28 px-2 py-2 text-right">{f.label}</th>)}
                <th className="w-24 px-2 py-2 text-right">Stoc final</th>
                {fin && <th className="px-2 py-2 text-right">Preț unitar</th>}
                {fin && <th className="px-2 py-2 text-right">Valoare vândută</th>}
                {fin && <th className="px-2 py-2 text-right">Valoare stoc</th>}
                <th className="px-2 py-2 text-left">Observații</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((i) => {
                const c = i.category_name ?? 'Fără categorie'
                const header = sort === 'cat' && c !== lastCat
                lastCat = c
                const isCollapsed = collapsed.has(c)
                const r = rowIndex++
                const low = i.min_stock !== null && i.stoc_final < Number(i.min_stock)
                const neg = i.stoc_final < 0
                const catRows = computed.filter((x) => (x.category_name ?? 'Fără categorie') === c)
                return [
                  header && (
                    <tr key={`h-${c}`} className="bg-secondary/70">
                      <td colSpan={fin ? 13 : 10} className="px-2 py-1.5">
                        <button className="flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide" onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n })}>
                          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} {c}
                          <span className="ml-auto font-normal normal-case text-muted-foreground">{catRows.length} produse{fin && ` · vândut ${formatMoney(sumBy(catRows, (x) => x.valoare_vanduta))} · stoc ${formatMoney(sumBy(catRows, (x) => x.valoare_stoc))}`}</span>
                        </button>
                      </td>
                    </tr>
                  ),
                  !(sort === 'cat' && isCollapsed) && (
                    <tr key={i.id} className={cn('hover:bg-muted/40', neg && 'bg-danger-bg', !neg && low && 'bg-warning-bg')}>
                      <td className="px-2 py-1 text-xs text-muted-foreground">{r + 1 + page * PAGE}</td>
                      <td className="min-w-[180px] px-2 py-1 font-medium">{i.product_name}</td>
                      <td className="px-2 py-1 text-xs text-muted-foreground">{i.category_name}</td>
                      <td className="px-2 py-1 text-xs">{UNIT_LABELS[i.unit]}</td>
                      {FIELDS.map((f) => (
                        <td key={f.key} className="px-1 py-1">
                          {editable ? (
                            <NumberInput value={i[f.key]} onValueChange={(v) => schedule(i.id, { [f.key]: v ?? 0 })} data-row={r} data-col={f.key} onKeyDown={cellKeyDown} aria-label={`${f.label} ${i.product_name}`} />
                          ) : <span className="num block">{formatNumber(i[f.key])}</span>}
                        </td>
                      ))}
                      <td className={cn('num px-2 py-1 font-semibold', neg && 'text-destructive', !neg && low && 'text-warning')} data-testid={`final-${i.product_name}`}>
                        {formatNumber(i.stoc_final)} <span className="text-[10px] font-normal text-muted-foreground">{UNIT_SHORT[i.unit]}</span>
                        {neg && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" aria-label="Stoc negativ" />}
                      </td>
                      {fin && <td className="num px-2 py-1 text-xs">{formatMoney(i.sale_price)}{Number(i.portion_qty) !== 1 && <span className="block text-[10px] text-muted-foreground">/ {formatNumber(i.portion_qty)} {UNIT_SHORT[i.unit]}</span>}</td>}
                      {fin && <td className="num px-2 py-1">{formatMoney(i.valoare_vanduta)}</td>}
                      {fin && <td className="num px-2 py-1">{formatMoney(i.valoare_stoc)}</td>}
                      <td className="px-1 py-1">
                        {editable ? <NotesInput value={i.notes} onSave={(v) => schedule(i.id, { notes: v })} /> : <span className="text-xs text-muted-foreground">{i.notes}</span>}
                      </td>
                    </tr>
                  ),
                ]
              })}
            </tbody>
            {fin && (
              <tfoot className="sticky bottom-0 bg-muted font-semibold">
                <tr>
                  <td colSpan={10} className="px-2 py-2 text-right">TOTAL</td>
                  <td className="num px-2 py-2">{formatMoney(totals.vanduta)}</td>
                  <td className="num px-2 py-2">{formatMoney(totals.stoc)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Înapoi</Button>
          <span>Pagina {page + 1} din {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Înainte</Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmFinal}
        onOpenChange={setConfirmFinal}
        title="Finalizare inventar general"
        wide
        description="După finalizare inventarul este blocat, prețurile curente sunt salvate ca istorice, iar stocul final devine stoc inițial pentru perioada următoare."
        confirmLabel="Finalizează"
        onConfirm={async () => {
          try {
            await flushNow()
            const r = await rpc<{ discrepancies: number; negative_items: number }>('finalize_bar_session', { p_session_id: id })
            toast.success('Inventarul a fost finalizat și blocat.')
            if (r.discrepancies > 0) toast.warning(`Inventarul următor are ${r.discrepancies} diferențe de stoc inițial – necesită reconciliere.`)
            setConfirmFinal(false)
            await refresh()
          } catch (e) {
            toast.error(toRomanianError(e))
          }
        }}
      >
        <ul className="space-y-1 rounded-md bg-muted p-3 text-sm">
          <li>Produse: <strong>{computed.length}</strong></li>
          {fin && <li>Valoare vândută: <strong>{formatMoney(totals.vanduta)}</strong></li>}
          {fin && <li>Valoare protocol (cost): <strong>{formatMoney(totals.protocol)}</strong></li>}
          {fin && <li>Valoare stoc final (cost): <strong>{formatMoney(totals.stoc)}</strong></li>}
          {totals.negative > 0 && <li className="text-destructive"><AlertTriangle className="mr-1 inline h-4 w-4" /> {totals.negative} produse au stoc final negativ – vor fi semnalate pentru verificare (nu sunt transformate în zero).</li>}
          {sync.queued > 0 && <li className="text-warning">Există {sync.queued} modificări offline nesincronizate.</li>}
        </ul>
      </ConfirmDialog>
      <ReasonDialog open={reopen} onOpenChange={setReopen} title="Redeschidere inventar" description="Inventarul va putea fi modificat din nou. Acțiunea este înregistrată în jurnalul de audit." confirmLabel="Redeschide"
        onConfirm={async (reason) => {
          try { await rpc('reopen_bar_session', { p_session_id: id, p_reason: reason }); toast.success('Inventarul a fost redeschis.'); setReopen(false); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
        }} />
      <ReconcileDialog open={reconcile} onOpenChange={setReconcile} kind="bar" id={id} locked={s.status === 'finalizat'} onDone={() => void refresh()} />
      {importKind && <ImportWizard open onOpenChange={(o) => !o && setImportKind(null)} kind={importKind} target={{ module: 'bar_general', sessionId: id, label: `Inventar bar ${formatDate(s.inventory_date)}` }} onDone={() => void refresh()} />}
      {s.status === 'finalizat' && (
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> Finalizat la {formatDate(s.finalized_at)}{s.reopen_reason && ` · redeschis anterior: ${s.reopen_reason}`}</p>
      )}
    </div>
  )
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warning' }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('font-semibold tabular-nums', tone === 'danger' && 'text-destructive', tone === 'warning' && 'text-warning')}>{value}</p>
    </div>
  )
}

export function NotesInput({ value, onSave, className }: { value: string | null; onSave: (v: string | null) => void; className?: string }) {
  const [v, setV] = useState(value ?? '')
  const [focused, setFocused] = useState(false)
  const shown = focused ? v : value ?? ''
  return (
    <input
      value={shown}
      onFocus={() => { setFocused(true); setV(value ?? '') }}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { setFocused(false); if ((value ?? '') !== v) onSave(v.trim() || null) }}
      placeholder="—"
      className={cn('h-8 w-full min-w-[120px] rounded-md border border-transparent bg-transparent px-2 text-xs hover:border-input focus:border-input focus:bg-card focus:outline-none', className)}
    />
  )
}
