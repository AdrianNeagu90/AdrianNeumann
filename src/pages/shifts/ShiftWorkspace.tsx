import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileDown, Lock, PackagePlus, PencilLine, Save, Search, SkipForward, Unlock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { NumberInput } from '@/components/common/NumberInput'
import { ConfirmDialog, ReasonDialog } from '@/components/common/Dialogs'
import { ReconcileDialog } from '@/components/common/ReconcileDialog'
import { ShiftStatusBadge, Loading, ErrorState } from '@/components/common/Page'
import { SyncStatus } from '@/components/common/SyncStatus'
import { ExportMenu } from '@/components/common/ExportMenu'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { overlayQueued, useRowAutosave } from '@/hooks/useRowAutosave'
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { fetchAll } from '@/lib/queries'
import { collator, formatDate, formatDateTime, formatMoney, formatNumber, normalizeName } from '@/lib/format'
import { UNIT_LABELS, UNIT_SHORT } from '@/lib/units'
import type { Shift, ShiftItem } from '@/lib/types'
import { toRomanianError } from '@/lib/errors'
import { useSyncState } from '@/lib/syncStatus'
import { cn } from '@/lib/utils'
import { buildShiftReport, shiftTotals } from './shiftReport'

/** Spațiul de lucru al unei ture – optimizat pentru introducere rapidă pe telefon. */
export function ShiftWorkspace({ shift, onChanged }: { shift: Shift; onChanged?: () => void }) {
  const { role, can } = useAuth()
  const qc = useQueryClient()
  const sync = useSyncState()
  const id = shift.id
  const iKey = ['shift_items', id]
  useRealtime([{ table: 'bar_shift_items', filter: `shift_id=eq.${id}` }, { table: 'bar_shifts', filter: `id=eq.${id}` }], [iKey, ['shifts'], ['shift', id]])

  const items = useQuery({
    queryKey: iKey,
    queryFn: async () => {
      const rows = await fetchAll<ShiftItem>((a, b) => supabase.from('bar_shift_items').select('*').eq('shift_id', id).order('product_name').range(a, b))
      return overlayQueued('bar_shift_items', rows)
    },
  })
  const { schedule, flushNow } = useRowAutosave<ShiftItem>({ table: 'bar_shift_items', queryKey: iKey, scope: id, debounceMs: 600 })
  useUnsavedWarning()

  const editable = (role === 'barman' && (shift.status === 'deschisa' || shift.status === 'in_desfasurare')) || (role === 'administrator' && shift.status !== 'inchisa')
  const isAdmin = can('bar_shifts.reopen')

  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [closeOpen, setCloseOpen] = useState(false)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [correct, setCorrect] = useState<ShiftItem | null>(null)
  const [correctValue, setCorrectValue] = useState<number | null>(null)
  const [correctReason, setCorrectReason] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  const totals = useMemo(() => shiftTotals(items.data ?? []), [items.data])
  const all = totals.rows
  const categories = useMemo(() => [...new Set(all.map((i) => i.category_name ?? 'Fără categorie'))].sort(collator.compare), [all])
  const filtered = useMemo(() => {
    const nq = normalizeName(q)
    return all
      .filter((i) => !cat || (i.category_name ?? 'Fără categorie') === cat)
      .filter((i) => !nq || normalizeName(i.product_name).includes(nq))
      .filter((i) => !onlyMissing || i.stoc_final === null)
      .sort((a, b) => collator.compare(a.category_name ?? '', b.category_name ?? '') || collator.compare(a.product_name, b.product_name))
  }, [all, q, cat, onlyMissing])
  const groups = useMemo(() => {
    const m = new Map<string, typeof filtered>()
    for (const r of filtered) {
      const c = r.category_name ?? 'Fără categorie'
      if (!m.has(c)) m.set(c, [])
      m.get(c)!.push(r)
    }
    return [...m.entries()]
  }, [filtered])
  const pct = all.length ? (totals.completed / all.length) * 100 : 0

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: iKey })
    void qc.invalidateQueries({ queryKey: ['shifts'] })
    void qc.invalidateQueries({ queryKey: ['shift', id] })
    onChanged?.()
  }

  const focusNextMissing = (afterId?: string) => {
    const order = filtered.map((r) => r.id)
    const start = afterId ? order.indexOf(afterId) + 1 : 0
    const next = [...order.slice(start), ...order.slice(0, start)].find((rid) => all.find((r) => r.id === rid)?.stoc_final === null && rid !== afterId)
    if (!next) return toast.success('Toate produsele au stocul final completat.')
    const el = document.querySelector<HTMLInputElement>(`input[data-final="${next}"]`)
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setTimeout(() => el.focus(), 250)
    } else {
      setOnlyMissing(true)
    }
  }

  if (items.isLoading) return <Loading />
  if (items.error) return <ErrorState error={items.error} onRetry={() => void items.refetch()} />

  return (
    <div className="pb-28">
      {/* Antet tură */}
      <div className="mb-3 rounded-xl border bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Tură bar</p>
            <h2 className="font-serif text-xl font-semibold">{shift.barman_name}</h2>
            <p className="text-sm text-muted-foreground">
              {formatDate(shift.start_date)} – {formatDate(shift.end_date)} · deschisă {formatDateTime(shift.opened_at)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <ShiftStatusBadge status={shift.status} />
            <SyncStatus />
          </div>
        </div>
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-xs">
            <span>Progres stoc final: <strong>{totals.completed}</strong> / {all.length}</span>
            <span className="font-semibold text-primary" data-testid="shift-sales">Vânzări: {formatMoney(totals.sales)}</span>
          </div>
          <Progress value={pct} />
        </div>
        {shift.notes && <p className="mt-2 text-xs text-muted-foreground">Observații: {shift.notes}</p>}
        {shift.reopen_reason && <p className="mt-1 text-xs text-warning">Redeschisă: {shift.reopen_reason}</p>}
        {shift.needs_reconciliation && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning">
            <AlertTriangle className="h-4 w-4" /> Stocul de început diferă de stocul final corectat al turei anterioare. Necesită reconciliere de către administrator.
            {isAdmin && <Button size="sm" variant="outline" onClick={() => setReconcileOpen(true)}>Reconciliază</Button>}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <ExportMenu label="Raport tură" build={() => buildShiftReport(shift, items.data ?? [])} />
          {editable && (
            <Button variant="outline" size="default" onClick={async () => {
              try { const n = await rpc<number>('sync_shift_products', { p_shift_id: id }); toast.success(n ? `${n} produse noi adăugate.` : 'Toate produsele active sunt deja în tură.'); refresh() } catch (e) { toast.error(toRomanianError(e)) }
            }}><PackagePlus /> Produse noi</Button>
          )}
          {isAdmin && shift.status === 'inchisa' && <Button variant="outline" onClick={() => setReopenOpen(true)}><Unlock /> Redeschide tura</Button>}
          {isAdmin && shift.previous_shift_id && !shift.needs_reconciliation && <Button variant="ghost" onClick={() => setReconcileOpen(true)}>Verifică diferențe</Button>}
        </div>
      </div>

      {/* Filtre */}
      <div className="sticky top-14 z-20 -mx-3 mb-3 space-y-2 bg-background/95 px-3 py-2 backdrop-blur">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută produs…" className="h-11 pl-9 text-base" type="search" />
          </div>
          <Button variant="outline" className="h-11" onClick={() => focusNextMissing()} title="Următorul produs necompletat"><SkipForward /> <span className="hidden sm:inline">Necompletat</span></Button>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button onClick={() => setCat(null)} className={cn('shrink-0 rounded-full border px-3 py-1 text-xs font-medium', !cat ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>Toate</button>
          {categories.map((c) => (
            <button key={c} onClick={() => setCat(c === cat ? null : c)} className={cn('shrink-0 rounded-full border px-3 py-1 text-xs font-medium', cat === c ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{c}</button>
          ))}
          <label className="ml-auto flex shrink-0 items-center gap-2 pl-2 text-xs"><Switch checked={onlyMissing} onCheckedChange={setOnlyMissing} /> Doar necompletate ({totals.missing.length})</label>
        </div>
      </div>

      {/* Produse */}
      <div ref={listRef} className="space-y-3">
        {groups.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{onlyMissing ? 'Toate produsele au stocul final completat.' : 'Niciun produs.'}</p>}
        {groups.map(([c, rows]) => {
          const isCollapsed = collapsed.has(c)
          const done = rows.filter((r) => r.stoc_final !== null).length
          return (
            <section key={c} className="rounded-xl border bg-card">
              <button className="flex w-full items-center gap-2 px-4 py-3 text-left" onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n })}>
                {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                <span className="font-semibold">{c}</span>
                <span className={cn('ml-auto text-xs', done === rows.length ? 'text-success' : 'text-muted-foreground')}>{done}/{rows.length}</span>
              </button>
              {!isCollapsed && (
                <div className="hidden border-t px-4 py-1 text-[11px] font-semibold uppercase text-muted-foreground lg:grid lg:grid-cols-[minmax(180px,2fr)_repeat(5,minmax(90px,1fr))_minmax(110px,1fr)_minmax(120px,1fr)] lg:gap-2">
                  <span>Produs</span><span className="text-right">Stoc început</span><span className="text-right">Intrări</span><span className="text-right">Ieșiri fără vânz.</span><span className="text-right">Protocol</span><span className="text-right">Stoc final</span><span className="text-right">Cant. vândută</span><span className="text-right">Valoare</span>
                </div>
              )}
              {!isCollapsed && rows.map((r) => {
                const missing = r.stoc_final === null
                return (
                  <div key={r.id} className={cn('border-t px-4 py-3 lg:grid lg:grid-cols-[minmax(180px,2fr)_repeat(5,minmax(90px,1fr))_minmax(110px,1fr)_minmax(120px,1fr)] lg:items-center lg:gap-2 lg:py-2', missing && editable && 'bg-warning-bg/50', r.discrepancy && 'bg-danger-bg')} data-testid={`shift-row-${r.product_name}`}>
                    <div className="mb-2 flex items-start justify-between gap-2 lg:mb-0">
                      <div>
                        <p className="font-medium leading-tight">{r.product_name}</p>
                        <p className="text-xs text-muted-foreground">{UNIT_LABELS[r.unit]}{r.sale_price !== null && ` · ${formatMoney(r.sale_price)}${Number(r.portion_qty) !== 1 ? ` / ${formatNumber(r.portion_qty)} ${UNIT_SHORT[r.unit]}` : ''}`}</p>
                      </div>
                      {missing && editable && <span className="shrink-0 rounded-full bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning lg:hidden">Lipsește stoc final</span>}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-4 lg:contents">
                      <div className="lg:text-right">
                        <Label className="mb-1 block text-[11px] text-muted-foreground lg:hidden">Stoc început</Label>
                        <div className="flex h-12 items-center justify-end gap-1 rounded-md bg-muted px-2 text-lg font-semibold tabular-nums lg:h-8 lg:bg-transparent lg:text-sm">
                          {formatNumber(r.stoc_initial)}
                          {editable && (
                            <button className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => { setCorrect(r); setCorrectValue(Number(r.stoc_initial)) }} aria-label={`Corectează stocul de început pentru ${r.product_name}`}><PencilLine className="h-4 w-4" /></button>
                          )}
                        </div>
                        {Number(r.stoc_initial) !== Number(r.stoc_initial_original) && <p className="text-right text-[10px] text-warning">corectat (inițial {formatNumber(r.stoc_initial_original)})</p>}
                      </div>
                      {(['intrari', 'iesiri_fara_vanzare', 'protocol'] as const).map((f) => (
                        <div key={f}>
                          <Label className="mb-1 block text-[11px] text-muted-foreground lg:hidden">{f === 'intrari' ? 'Intrări' : f === 'protocol' ? 'Protocol' : 'Ieșiri fără vânzare'}</Label>
                          {editable ? (
                            <NumberInput large className="lg:h-8 lg:text-sm lg:font-normal" value={r[f]} onValueChange={(v) => schedule(r.id, { [f]: v ?? 0 })} aria-label={`${f} ${r.product_name}`} />
                          ) : <p className="num text-sm">{formatNumber(r[f])}</p>}
                        </div>
                      ))}
                      <div>
                        <Label className="mb-1 block text-[11px] font-semibold text-foreground lg:hidden">Stoc final (numărat)</Label>
                        {editable ? (
                          <NumberInput
                            large
                            className={cn('lg:h-8 lg:text-sm', missing && 'border-warning ring-1 ring-warning/60')}
                            value={r.stoc_final}
                            onValueChange={(v) => schedule(r.id, { stoc_final: v })}
                            data-final={r.id}
                            placeholder="—"
                            enterKeyHint="next"
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); focusNextMissing(r.id) } }}
                            aria-label={`Stoc final ${r.product_name}`}
                          />
                        ) : <p className="num text-sm font-semibold">{formatNumber(r.stoc_final)}</p>}
                      </div>
                      {/* Telefon: cantitatea și valoarea vândută într-o singură celulă */}
                      <div className="text-right lg:hidden">
                        <Label className="mb-1 block text-[11px] text-muted-foreground">Vândut</Label>
                        <div className="flex h-12 flex-col items-end justify-center leading-tight">
                          <span className={cn('text-sm font-semibold tabular-nums', r.discrepancy && 'text-destructive')} data-testid={`sold-${r.product_name}`}>
                            {r.cantitate_vanduta === null ? '—' : `${formatNumber(r.cantitate_vanduta)} ${UNIT_SHORT[r.unit]}`}
                            {r.discrepancy && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" aria-label="Diferență negativă" />}
                          </span>
                          <span className="text-base font-semibold tabular-nums text-primary" data-testid={`value-${r.product_name}`}>{formatMoney(r.valoare_vanduta)}</span>
                        </div>
                      </div>
                      <p className={cn('hidden h-8 items-center justify-end text-sm font-semibold tabular-nums lg:flex', r.discrepancy && 'text-destructive')}>
                        {r.cantitate_vanduta === null ? '—' : `${formatNumber(r.cantitate_vanduta)} ${UNIT_SHORT[r.unit]}`}
                        {r.discrepancy && <AlertTriangle className="ml-1 h-4 w-4" aria-label="Diferență negativă" />}
                      </p>
                      <p className="hidden h-8 items-center justify-end text-sm font-semibold tabular-nums text-primary lg:flex">{formatMoney(r.valoare_vanduta)}</p>
                    </div>
                    {(editable || r.notes) && (
                      <div className="mt-2 lg:col-span-8 lg:mt-0">
                        {editable ? (
                          <input
                            defaultValue={r.notes ?? ''}
                            onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== r.notes) schedule(r.id, { notes: v }) }}
                            placeholder="Observații…"
                            className="h-9 w-full rounded-md border border-transparent bg-muted/50 px-2 text-sm focus:border-input focus:bg-card focus:outline-none lg:h-7 lg:text-xs"
                          />
                        ) : <p className="text-xs text-muted-foreground">{r.notes}</p>}
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>

      {/* Bară fixă de acțiuni */}
      {editable && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-3 pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-[1600px] items-center gap-2">
            <div className="hidden flex-1 text-xs text-muted-foreground sm:block">
              {totals.missing.length > 0 ? <span className="text-warning">{totals.missing.length} produse fără stoc final</span> : <span className="text-success">Toate produsele sunt completate</span>}
            </div>
            <Button variant="outline" size="lg" className="flex-1 sm:flex-none" data-testid="save-shift" onClick={async () => {
              await flushNow()
              if (sync.online) toast.success('Toate modificările au fost salvate pe server.')
              else toast.warning('Sunteți offline: modificările sunt păstrate local și vor fi sincronizate automat.')
            }}><Save /> Salvează</Button>
            <Button size="lg" className="flex-1 sm:flex-none" onClick={() => setCloseOpen(true)} disabled={!sync.online} data-testid="close-shift"><Lock /> Închide tura</Button>
          </div>
        </div>
      )}

      {/* Închidere tură */}
      <ConfirmDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        title="Închidere tură"
        wide
        description="Verificați rezumatul. După închidere toate valorile și prețurile sunt salvate definitiv, tura este blocată, iar stocul final devine stocul de început al turei următoare."
        confirmLabel="Închide definitiv tura"
        confirmDisabled={totals.missing.length > 0 || !sync.online}
        onConfirm={async () => {
          try {
            await flushNow()
            const r = await rpc<{ discrepancies: number; already_closed?: boolean }>('close_shift', { p_shift_id: id })
            toast.success(r.already_closed ? 'Tura era deja închisă.' : 'Tura a fost închisă și blocată.')
            if (r.discrepancies > 0) toast.warning(`Tura următoare are ${r.discrepancies} diferențe față de stocul final – necesită reconciliere.`)
            const { data: fresh } = await supabase.from('bar_shifts').select('*').eq('id', id).maybeSingle()
            const freshItems = qc.getQueryData<ShiftItem[]>(iKey) ?? []
            try {
              const { exportPdf } = await import('@/lib/export/pdf')
              await exportPdf(buildShiftReport((fresh as Shift) ?? { ...shift, status: 'inchisa' }, freshItems))
            } catch {
              /* raportul poate fi descărcat ulterior de administrator */
            }
            setCloseOpen(false)
            refresh()
          } catch (e) {
            toast.error(toRomanianError(e))
          }
        }}
      >
        <div className="grid gap-2 rounded-md bg-muted p-3 text-sm sm:grid-cols-2">
          <p>Barman: <strong>{shift.barman_name}</strong></p>
          <p>Perioadă: <strong>{formatDate(shift.start_date)} – {formatDate(shift.end_date)}</strong></p>
          <p>Total vânzări calculate: <strong>{formatMoney(totals.sales)}</strong></p>
          <p>Valoare protocol (cost): <strong>{formatMoney(totals.protocolValue)}</strong> ({totals.protocolLines} produse)</p>
          <p>Produse cu intrări: <strong>{totals.entriesLines}</strong></p>
          <p>Produse vândute: <strong>{totals.soldProducts}</strong></p>
        </div>
        {totals.missing.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm">
            <p className="font-medium text-warning">Nu se poate închide: {totals.missing.length} produse nu au stocul final completat.</p>
            <p className="mt-1 text-xs">{totals.missing.slice(0, 15).map((m) => m.product_name).join(', ')}{totals.missing.length > 15 && '…'}</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => { setCloseOpen(false); setOnlyMissing(true) }}>Arată produsele necompletate</Button>
          </div>
        )}
        {totals.discrepancies.length > 0 && (
          <div className="rounded-md border border-destructive/30 bg-danger-bg p-3 text-sm">
            <p className="flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="h-4 w-4" /> Diferențe negative (stoc final mai mare decât cel posibil):</p>
            <p className="mt-1 text-xs">{totals.discrepancies.map((d) => `${d.product_name} (${formatNumber(d.cantitate_vanduta)} ${UNIT_SHORT[d.unit]})`).join(', ')}</p>
            <p className="mt-1 text-xs">Acestea NU sunt transformate în zero; vor fi semnalate administratorului.</p>
          </div>
        )}
        {totals.missing.length === 0 && <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Toate cantitățile obligatorii sunt completate.</p>}
      </ConfirmDialog>

      {/* Corecție stoc început */}
      <ConfirmDialog
        open={!!correct}
        onOpenChange={(o) => !o && setCorrect(null)}
        title={`Corecție stoc început – ${correct?.product_name ?? ''}`}
        description="Corecția necesită un motiv și este înregistrată în jurnalul de audit."
        confirmLabel="Salvează corecția"
        confirmDisabled={correctValue === null || correctReason.trim().length < 3}
        onConfirm={async () => {
          const reason = correctReason.trim()
          try {
            await flushNow()
            const row = await rpc<ShiftItem>('correct_shift_opening', { p_item_id: correct!.id, p_value: correctValue, p_reason: reason, p_expected_version: correct!.version })
            qc.setQueryData<ShiftItem[]>(iKey, (rows) => rows?.map((x) => (x.id === row.id ? row : x)))
            toast.success('Stocul de început a fost corectat.')
            setCorrect(null)
            setCorrectReason('')
          } catch (e) {
            toast.error(toRomanianError(e))
            void qc.invalidateQueries({ queryKey: iKey })
          }
        }}
      >
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label>Stoc început corect ({correct && UNIT_SHORT[correct.unit]})</Label><NumberInput large value={correctValue} onValueChange={setCorrectValue} /></div>
          <div className="grid gap-1.5"><Label htmlFor="correct-reason">Motiv (obligatoriu)</Label><textarea id="correct-reason" value={correctReason} onChange={(e) => setCorrectReason(e.target.value)} className="min-h-[72px] rounded-md border border-input bg-card px-3 py-2 text-sm" /></div>
        </div>
      </ConfirmDialog>

      <ReasonDialog open={reopenOpen} onOpenChange={setReopenOpen} title="Redeschidere tură" description="Tura va putea fi corectată de administrator. Dacă există ture ulterioare, diferențele vor fi semnalate pentru reconciliere (nu se suprascriu automat)." confirmLabel="Redeschide"
        onConfirm={async (reason) => {
          try { await rpc('reopen_shift', { p_shift_id: id, p_reason: reason }); toast.success('Tura a fost redeschisă.'); setReopenOpen(false); refresh() } catch (e) { toast.error(toRomanianError(e)) }
        }} />
      <ReconcileDialog open={reconcileOpen} onOpenChange={setReconcileOpen} kind="shift" id={id} locked={shift.status === 'inchisa'} onDone={refresh} />
      {!editable && shift.status === 'inchisa' && (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><FileDown className="h-4 w-4" /> Tura este închisă la {formatDateTime(shift.closed_at)}. Valorile sunt blocate.</p>
      )}
    </div>
  )
}
