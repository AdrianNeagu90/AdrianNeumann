import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { PageHeader, Loading, ErrorState, EmptyState } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/common/DateInput'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ExportMenu } from '@/components/common/ExportMenu'
import { supabase } from '@/lib/supabase'
import { addDays, formatDateTime, todayRO } from '@/lib/format'
import type { AuditLog } from '@/lib/types'

const MODULES = ['Nomenclator', 'Bar – Stoc general', 'Bar – Ture', 'Bucătărie', 'Utilizatori', 'Setări', 'Import', 'Backup']
const ACTIONS: Record<string, string> = {
  creare: 'Creare', modificare: 'Modificare', stergere: 'Ștergere', import: 'Import', import_produse: 'Import produse', import_cantitati: 'Import cantități',
  pornire_tura: 'Pornire tură', inchidere_tura: 'Închidere tură', redeschidere_tura: 'Redeschidere tură', corectie_stoc_inceput: 'Corecție stoc început',
  reconciliere_tura: 'Reconciliere tură', reconciliere_acceptata: 'Reconciliere acceptată', creare_inventar: 'Creare inventar', finalizare_inventar: 'Finalizare inventar',
  redeschidere_inventar: 'Redeschidere inventar', reconciliere_inventar: 'Reconciliere inventar', actualizare_preturi: 'Actualizare prețuri', adaugare_produse: 'Adăugare produse',
  adaugare_produse_tura: 'Adăugare produse în tură', export_backup: 'Export backup', restaurare: 'Restaurare backup',
}
const PAGE = 50

function fmtVal(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export default function AuditPage() {
  const [from, setFrom] = useState(addDays(todayRO(), -30))
  const [to, setTo] = useState(todayRO())
  const [module, setModule] = useState('all')
  const [action, setAction] = useState('all')
  const [text, setText] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const q = useQuery({
    queryKey: ['audit', from, to, module, action, text, page],
    queryFn: async () => {
      let query = supabase.from('audit_logs').select('*', { count: 'exact' })
        .gte('occurred_at', `${from}T00:00:00+02:00`).lte('occurred_at', `${to}T23:59:59+03:00`)
        .order('occurred_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (module !== 'all') query = query.eq('module', module)
      if (action !== 'all') query = query.eq('action', action)
      if (text.trim()) {
        const t = text.trim().replace(/[%,()]/g, ' ')
        query = /^[0-9a-f-]{36}$/i.test(t) ? query.eq('record_id', t) : query.or(`product_name.ilike.%${t}%,user_email.ilike.%${t}%,user_name.ilike.%${t}%,reason.ilike.%${t}%`)
      }
      const { data, error, count } = await query
      if (error) throw error
      return { rows: data as AuditLog[], count: count ?? 0 }
    },
  })
  const pages = Math.max(1, Math.ceil((q.data?.count ?? 0) / PAGE))
  return (
    <div>
      <PageHeader title="Istoric modificări" description="Jurnal de audit permanent – nu poate fi modificat sau șters. Accesibil doar administratorilor."
        actions={<ExportMenu build={() => ({
          title: 'Istoric modificări (audit)', period: `${from} – ${to}`, filename: `Audit_${from}_${to}`,
          columns: [{ key: 'occurred_at', header: 'Data și ora', type: 'datetime' }, { key: 'user', header: 'Utilizator', width: 24 }, { key: 'module', header: 'Modul' }, { key: 'action', header: 'Acțiune' }, { key: 'product_name', header: 'Produs', width: 24 }, { key: 'old', header: 'Valoare anterioară', width: 30 }, { key: 'new', header: 'Valoare nouă', width: 30 }, { key: 'reason', header: 'Motiv', width: 24 }, { key: 'record_id', header: 'Record ID', width: 36 }],
          rows: (q.data?.rows ?? []).map((r) => ({ ...r, user: r.user_name || r.user_email || 'Sistem', action: ACTIONS[r.action] ?? r.action, old: fmtVal(r.old_values), new: fmtVal(r.new_values) })),
        })} />} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><Label className="text-xs">De la</Label><DateInput value={from} onChange={(e) => { setFrom(e.target.value); setPage(0) }} className="w-40" /></div>
        <div className="grid gap-1"><Label className="text-xs">Până la</Label><DateInput value={to} onChange={(e) => { setTo(e.target.value); setPage(0) }} className="w-40" /></div>
        <div className="grid gap-1"><Label className="text-xs">Modul</Label>
          <Select value={module} onValueChange={(v) => { setModule(v); setPage(0) }}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Toate</SelectItem>{MODULES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select></div>
        <div className="grid gap-1"><Label className="text-xs">Acțiune</Label>
          <Select value={action} onValueChange={(v) => { setAction(v); setPage(0) }}><SelectTrigger className="w-52"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Toate</SelectItem>{Object.entries(ACTIONS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
        <div className="relative min-w-[220px] flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={text} onChange={(e) => { setText(e.target.value); setPage(0) }} placeholder="Produs, utilizator, motiv sau Record ID…" className="pl-8" /></div>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : !q.data?.rows.length ? <EmptyState title="Nicio înregistrare" /> : (
        <div className="overflow-auto rounded-xl border bg-card">
          <table className="sheet-table w-full min-w-[900px] border-separate border-spacing-0 text-sm">
            <thead><tr className="text-xs uppercase text-muted-foreground"><th className="w-6" /><th className="px-2 py-2 text-left">Data și ora</th><th className="px-2 py-2 text-left">Utilizator</th><th className="px-2 py-2 text-left">Modul</th><th className="px-2 py-2 text-left">Acțiune</th><th className="px-2 py-2 text-left">Produs</th><th className="px-2 py-2 text-left">Motiv</th></tr></thead>
            <tbody>
              {q.data.rows.map((r) => {
                const isOpen = open.has(r.id)
                const keys = [...new Set([...Object.keys(r.old_values ?? {}), ...Object.keys(r.new_values ?? {})])]
                return (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer hover:bg-muted/40" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })}>
                      <td className="px-1">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatDateTime(r.occurred_at)}</td>
                      <td className="px-2 py-1.5">{r.user_name || r.user_email || <span className="text-muted-foreground">Sistem</span>}</td>
                      <td className="px-2 py-1.5">{r.module}</td>
                      <td className="px-2 py-1.5 font-medium">{ACTIONS[r.action] ?? r.action}</td>
                      <td className="px-2 py-1.5">{r.product_name}</td>
                      <td className="px-2 py-1.5 text-xs text-muted-foreground">{r.reason}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-muted/30">
                        <td />
                        <td colSpan={6} className="px-2 py-2 text-xs">
                          <p className="mb-1 text-muted-foreground">Record ID: <span className="font-mono">{r.record_id}</span> · Tabel: {r.table_name}</p>
                          {keys.length ? (
                            <table className="w-full max-w-3xl">
                              <thead><tr className="text-muted-foreground"><th className="text-left">Câmp</th><th className="text-left">Valoare anterioară</th><th className="text-left">Valoare nouă</th></tr></thead>
                              <tbody>{keys.map((k) => <tr key={k}><td className="pr-3 font-mono">{k}</td><td className="pr-3 text-destructive">{fmtVal(r.old_values?.[k])}</td><td className="text-success">{fmtVal(r.new_values?.[k])}</td></tr>)}</tbody>
                            </table>
                          ) : <p className="text-muted-foreground">Fără detalii suplimentare.</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-2 flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">{q.data?.count ?? 0} înregistrări</span>
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Înapoi</Button>
        <span>Pagina {page + 1} din {pages}</span>
        <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Înainte</Button>
      </div>
    </div>
  )
}
