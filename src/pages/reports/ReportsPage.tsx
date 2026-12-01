import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Play } from 'lucide-react'
import { PageHeader, ErrorState } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ExportMenu } from '@/components/common/ExportMenu'
import { ReportPreview } from '@/components/common/ReportPreview'
import { useAuth } from '@/hooks/useAuth'
import { useCategories, useProducts, useSettings } from '@/lib/queries'
import { supabase } from '@/lib/supabase'
import { firstOfMonth, lastOfMonth, MONTHS_RO, todayRO } from '@/lib/format'
import type { ReportDoc } from '@/lib/export/model'
import { REPORTS, type ReportFilters } from './definitions'
import { cn } from '@/lib/utils'

export default function ReportsPage() {
  const { can } = useAuth()
  const products = useProducts()
  const categories = useCategories()
  const settings = useSettings()
  const barmen = useQuery({
    queryKey: ['barmen'],
    queryFn: async () => {
      const { data, error } = await supabase.from('bar_shifts').select('barman_name')
      if (error) throw error
      return [...new Set((data ?? []).map((d) => d.barman_name as string))].sort()
    },
  })
  const [reportId, setReportId] = useState(REPORTS[0].id)
  const today = todayRO()
  const [f, setF] = useState<ReportFilters>({ from: firstOfMonth(today), to: lastOfMonth(today), category: null, productId: null, barman: null, department: 'all' })
  const [doc, setDoc] = useState<ReportDoc | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const def = REPORTS.find((r) => r.id === reportId)!
  const years = useMemo(() => Array.from({ length: 6 }, (_, i) => Number(today.slice(0, 4)) - i), [today])
  const catNames = useMemo(() => [...new Set((categories.data ?? []).map((c) => c.name))].sort(), [categories.data])

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      setDoc(await def.build(f, { products: products.data ?? [], settings: settings.data ?? [] }))
    } catch (e) {
      setDoc(null)
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const setMonth = (ym: string) => setF((x) => ({ ...x, from: `${ym}-01`, to: lastOfMonth(`${ym}-01`) }))

  return (
    <div>
      <PageHeader title="Rapoarte" description="Toate rapoartele se bazează pe date finalizate din baza de date centrală și pot fi exportate în Excel și PDF." />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav className="space-y-1 rounded-xl border bg-card p-2" aria-label="Rapoarte disponibile">
          {REPORTS.map((r) => (
            <button key={r.id} onClick={() => { setReportId(r.id); setDoc(null); setError(null) }} className={cn('w-full rounded-md px-3 py-2 text-left text-sm', r.id === reportId ? 'bg-accent font-medium text-accent-foreground' : 'hover:bg-muted')}>
              {r.title}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div className="rounded-xl border bg-card p-4">
            <h2 className="font-semibold">{def.title}</h2>
            <p className="mb-3 text-sm text-muted-foreground">{def.description}</p>
            <div className="flex flex-wrap items-end gap-3">
              {def.filters.includes('period') && (
                <>
                  <div className="grid gap-1"><Label className="text-xs">De la</Label><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="w-40" /></div>
                  <div className="grid gap-1"><Label className="text-xs">Până la</Label><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="w-40" /></div>
                  <div className="grid gap-1"><Label className="text-xs">Lună</Label>
                    <Select value={f.from.slice(5, 7)} onValueChange={(m) => setMonth(`${f.from.slice(0, 4)}-${m}`)}>
                      <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                      <SelectContent>{MONTHS_RO.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, '0')}>{m}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1"><Label className="text-xs">An</Label>
                    <Select value={f.from.slice(0, 4)} onValueChange={(y) => setF({ ...f, from: `${y}-01-01`, to: `${y}-12-31` })}>
                      <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                      <SelectContent>{years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </>
              )}
              {def.filters.includes('category') && (
                <div className="grid gap-1"><Label className="text-xs">Categorie</Label>
                  <Select value={f.category ?? 'all'} onValueChange={(v) => setF({ ...f, category: v === 'all' ? null : v })}>
                    <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Toate</SelectItem>{catNames.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              {def.filters.includes('product') && (
                <div className="grid gap-1"><Label className="text-xs">Produs</Label>
                  <Select value={f.productId ?? 'all'} onValueChange={(v) => setF({ ...f, productId: v === 'all' ? null : v })}>
                    <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Toate</SelectItem>{(products.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              {def.filters.includes('barman') && (
                <div className="grid gap-1"><Label className="text-xs">Barman</Label>
                  <Select value={f.barman ?? 'all'} onValueChange={(v) => setF({ ...f, barman: v === 'all' ? null : v })}>
                    <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Toți</SelectItem>{(barmen.data ?? []).map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              {def.filters.includes('department') && (
                <div className="grid gap-1"><Label className="text-xs">Departament</Label>
                  <Select value={f.department} onValueChange={(v) => setF({ ...f, department: v as ReportFilters['department'] })}>
                    <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">Toate</SelectItem><SelectItem value="bar">Bar</SelectItem><SelectItem value="bucatarie">Bucătărie</SelectItem></SelectContent>
                  </Select>
                </div>
              )}
              <Button onClick={() => void run()} disabled={busy} data-testid="run-report">{busy ? <Loader2 className="animate-spin" /> : <Play />} Generează</Button>
              {doc && can('reports.export') && <ExportMenu build={() => doc} />}
            </div>
          </div>
          {error ? <ErrorState error={error} /> : doc ? <ReportPreview doc={doc} /> : null}
        </div>
      </div>
    </div>
  )
}
