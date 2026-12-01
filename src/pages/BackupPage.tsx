import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CloudUpload, Download, FileJson, FileSpreadsheet, Loader2, ShieldCheck, Upload } from 'lucide-react'
import { PageHeader } from '@/components/common/Page'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TypedConfirmDialog } from '@/components/common/Dialogs'
import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { formatDateTime, formatNumber, todayRO } from '@/lib/format'
import { downloadBlob } from '@/lib/export/model'
import { toRomanianError } from '@/lib/errors'
import { UNIT_LABELS } from '@/lib/units'
import type { UnitMeasure } from '@/lib/types'

const TABLE_LABELS: Record<string, string> = {
  app_settings: 'Setări', stock_locations: 'Locații de stoc', categories: 'Categorii', suppliers: 'Furnizori', products: 'Produse', price_history: 'Istoric prețuri',
  bar_inventory_sessions: 'Inventare bar', bar_inventory_items: 'Linii inventar bar', bar_shifts: 'Ture', bar_shift_items: 'Linii ture',
  kitchen_inventory_sessions: 'Inventare bucătărie', kitchen_inventory_items: 'Linii bucătărie', stock_movements: 'Mișcări de stoc', import_history: 'Istoric importuri',
}

function downloadJson(data: unknown, name: string) {
  downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name)
}

export default function BackupPage() {
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [pending, setPending] = useState<{ data: unknown; name: string; check: { valid: boolean; errors: string[]; counts: Record<string, number>; current_counts: Record<string, number>; created_at: string } } | null>(null)
  const stored = useQuery({
    queryKey: ['backups'],
    queryFn: async () => {
      const { data, error } = await supabase.from('backups').select('id, kind, label, size_bytes, created_at').order('created_at', { ascending: false }).limit(30)
      if (error) throw error
      return data as { id: string; kind: string; label: string | null; size_bytes: number; created_at: string }[]
    },
  })

  const exportJson = async (store: boolean) => {
    setBusy(store ? 'store' : 'json')
    try {
      const data = await rpc('create_backup', { p_store: store, p_label: store ? 'Copie manuală' : null })
      downloadJson(data, `NordBistro_backup_${todayRO()}.json`)
      toast.success(store ? 'Backup creat, stocat pe server și descărcat.' : 'Backup JSON descărcat.')
      if (store) await qc.invalidateQueries({ queryKey: ['backups'] })
    } catch (e) { toast.error(toRomanianError(e)) } finally { setBusy(null) }
  }

  const exportExcel = async () => {
    setBusy('xlsx')
    try {
      const data = await rpc<{ tables: Record<string, Record<string, unknown>[]> }>('create_backup', { p_store: false })
      const t = data.tables
      const { buildWorkbook } = await import('@/lib/export/xlsx')
      const catName = new Map(t.categories.map((c) => [c.id, c.name]))
      const prodName = new Map(t.products.map((p) => [p.id, p.name]))
      const shiftById = new Map(t.bar_shifts.map((s) => [s.id, s]))
      const barById = new Map(t.bar_inventory_sessions.map((s) => [s.id, s]))
      const kitById = new Map(t.kitchen_inventory_sessions.map((s) => [s.id, s]))
      const u = (x: unknown) => UNIT_LABELS[x as UnitMeasure] ?? x
      const wb = await buildWorkbook([
        { title: 'Produse', filename: '', columns: [{ key: 'code', header: 'Cod' }, { key: 'name', header: 'Denumire' }, { key: 'cat', header: 'Categorie' }, { key: 'department', header: 'Departament' }, { key: 'u', header: 'U.M.' }, { key: 'purchase_price', header: 'Preț achiziție', type: 'money' }, { key: 'package_qty', header: 'Ambalaj', type: 'qty' }, { key: 'sale_price', header: 'Preț vânzare', type: 'money' }, { key: 'portion_qty', header: 'Porție', type: 'qty' }, { key: 'min_stock', header: 'Stoc minim', type: 'qty' }, { key: 'archived_at', header: 'Arhivat la', type: 'datetime' }],
          rows: t.products.map((p) => ({ ...p, cat: catName.get(p.category_id), u: u(p.unit) })) },
        { title: 'Inventare bar', filename: '', columns: [{ key: 'data', header: 'Data', type: 'date' }, { key: 'status', header: 'Status' }, { key: 'product_name', header: 'Produs' }, { key: 'u', header: 'U.M.' }, { key: 'stoc_initial', header: 'Stoc inițial', type: 'qty' }, { key: 'intrari', header: 'Intrări', type: 'qty' }, { key: 'iesiri', header: 'Ieșiri', type: 'qty' }, { key: 'protocol', header: 'Protocol', type: 'qty' }, { key: 'stoc_final', header: 'Stoc final', type: 'qty' }, { key: 'valoare_vanduta', header: 'Valoare vândută', type: 'money' }, { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money' }],
          rows: t.bar_inventory_items.map((i) => ({ ...i, data: barById.get(i.session_id)?.inventory_date, status: barById.get(i.session_id)?.status, u: u(i.unit) })) },
        { title: 'Ture bar', filename: '', columns: [{ key: 'start', header: 'Început', type: 'date' }, { key: 'end', header: 'Sfârșit', type: 'date' }, { key: 'barman', header: 'Barman' }, { key: 'product_name', header: 'Produs' }, { key: 'u', header: 'U.M.' }, { key: 'stoc_initial', header: 'Stoc început', type: 'qty' }, { key: 'intrari', header: 'Intrări', type: 'qty' }, { key: 'iesiri_fara_vanzare', header: 'Ieșiri fără vânzare', type: 'qty' }, { key: 'protocol', header: 'Protocol', type: 'qty' }, { key: 'stoc_final', header: 'Stoc final', type: 'qty' }, { key: 'cantitate_vanduta', header: 'Cant. vândută', type: 'qty' }, { key: 'valoare_vanduta', header: 'Valoare vândută', type: 'money' }],
          rows: t.bar_shift_items.map((i) => { const s = shiftById.get(i.shift_id); return { ...i, start: s?.start_date, end: s?.end_date, barman: s?.barman_name, u: u(i.unit) } }) },
        { title: 'Inventare bucătărie', filename: '', columns: [{ key: 'data', header: 'Data', type: 'date' }, { key: 'status', header: 'Status' }, { key: 'product_name', header: 'Produs' }, { key: 'u', header: 'U.M.' }, { key: 'stoc_faptic', header: 'Stoc faptic', type: 'qty' }, { key: 'purchase_price', header: 'Preț', type: 'money' }, { key: 'package_qty', header: 'Ambalaj', type: 'qty' }, { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money' }],
          rows: t.kitchen_inventory_items.map((i) => ({ ...i, data: kitById.get(i.session_id)?.inventory_date, status: kitById.get(i.session_id)?.status, u: u(i.unit) })) },
        { title: 'Istoric prețuri', filename: '', columns: [{ key: 'valid_from', header: 'Data', type: 'datetime' }, { key: 'p', header: 'Produs' }, { key: 'purchase_price', header: 'Preț achiziție', type: 'money' }, { key: 'sale_price', header: 'Preț vânzare', type: 'money' }],
          rows: t.price_history.map((h) => ({ ...h, p: prodName.get(h.product_id) })) },
      ])
      const buf = await wb.xlsx.writeBuffer()
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `NordBistro_date_inventar_${todayRO()}.xlsx`)
      toast.success('Exportul Excel a fost generat.')
    } catch (e) { toast.error(toRomanianError(e)) } finally { setBusy(null) }
  }

  const onFile = async (f: File) => {
    setBusy('validate')
    try {
      const text = await f.text()
      let data: unknown
      try { data = JSON.parse(text) } catch { throw new Error('Fișierul nu este un JSON valid.') }
      const check = await rpc<NonNullable<typeof pending>['check']>('validate_backup', { p_data: data })
      setPending({ data, name: f.name, check })
      if (!check.valid) toast.error('Fișierul nu este o copie de siguranță compatibilă.')
    } catch (e) { toast.error(toRomanianError(e)) } finally { setBusy(null) }
  }

  return (
    <div className="max-w-5xl">
      <PageHeader title="Backup și restaurare" description="Exporturile conțin toate datele aplicației. Restaurarea creează automat o copie a datelor curente înainte de înlocuire." />
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileJson className="h-4 w-4" /> Export JSON complet</CardTitle><CardDescription>Toate tabelele, inclusiv jurnalul de audit (doar pentru arhivare).</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button onClick={() => void exportJson(false)} disabled={!!busy} data-testid="backup-json">{busy === 'json' ? <Loader2 className="animate-spin" /> : <Download />} Descarcă backup</Button>
            <Button variant="outline" onClick={() => void exportJson(true)} disabled={!!busy}>{busy === 'store' ? <Loader2 className="animate-spin" /> : <CloudUpload />} Descarcă și stochează pe server</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> Export Excel</CardTitle><CardDescription>Produse, inventare bar, ture, bucătărie și istoric prețuri.</CardDescription></CardHeader>
          <CardContent><Button variant="outline" onClick={() => void exportExcel()} disabled={!!busy}>{busy === 'xlsx' ? <Loader2 className="animate-spin" /> : <Download />} Descarcă Excel</Button></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Upload className="h-4 w-4" /> Restaurare</CardTitle><CardDescription>Importați un fișier JSON creat de această aplicație.</CardDescription></CardHeader>
          <CardContent>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-primary/50 bg-accent/40 px-4 py-2 text-sm font-medium hover:bg-accent">
              {busy === 'validate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Alegeți fișierul
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} data-testid="restore-file" />
            </label>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle>Copii stocate pe server</CardTitle><CardDescription>Inclusiv copiile create automat înainte de fiecare restaurare.</CardDescription></CardHeader>
        <CardContent>
          {!stored.data?.length ? <p className="text-sm text-muted-foreground">Nicio copie stocată.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Tip</TableHead><TableHead className="text-right">Dimensiune</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {stored.data.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>{formatDateTime(b.created_at)}</TableCell>
                    <TableCell>{b.kind === 'pre_restaurare' ? 'Automat înainte de restaurare' : b.label ?? 'Manual'}</TableCell>
                    <TableCell className="num">{formatNumber((b.size_bytes ?? 0) / 1024, 0)} KB</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="ghost" onClick={async () => {
                      try { downloadJson(await rpc('get_stored_backup', { p_id: b.id }), `NordBistro_backup_${b.created_at.slice(0, 10)}_${b.kind}.json`) } catch (e) { toast.error(toRomanianError(e)) }
                    }}><Download /> Descarcă</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Procedură recomandată de backup extern (gratuit)</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>Nu presupuneți că planul Supabase include copii de siguranță automate (planul gratuit nu oferă restaurare la un moment dat). Recomandăm:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li><strong>Zilnic / după fiecare inventar:</strong> „Descarcă backup” și salvați fișierul JSON într-un folder sincronizat (Google Drive, OneDrive, Dropbox – planurile gratuite sunt suficiente).</li>
            <li><strong>Săptămânal:</strong> păstrați și exportul Excel, lizibil fără aplicație.</li>
            <li><strong>Lunar:</strong> o copie offline pe un stick USB sau hard disk extern.</li>
            <li><strong>Opțional, automat:</strong> rulați <code>pg_dump</code> cu șirul de conexiune Supabase (vezi README, secțiunea „Backup”) dintr-un GitHub Action programat – gratuit pentru depozite private în limita minutelor incluse.</li>
            <li>Testați periodic restaurarea pe un proiect Supabase de test.</li>
          </ol>
        </CardContent>
      </Card>

      {pending && (
        <TypedConfirmDialog
          open
          onOpenChange={(o) => !o && setPending(null)}
          title="Previzualizare restaurare"
          word="RESTAURARE"
          confirmLabel="Înlocuiește datele"
          description={pending.check.valid
            ? <>Fișier: <strong>{pending.name}</strong> · creat la {formatDateTime(pending.check.created_at)}. Datele curente vor fi ÎNLOCUITE. Înainte de restaurare se descarcă și se stochează automat o copie a datelor curente. Utilizatorii și jurnalul de audit nu sunt modificați.</>
            : <span className="text-destructive">{pending.check.errors.join(' ')}</span>}
          onConfirm={async () => {
            if (!pending.check.valid) return void toast.error('Fișier invalid.')
            try {
              const before = await rpc('create_backup', { p_store: false })
              downloadJson(before, `NordBistro_inainte_de_restaurare_${todayRO()}.json`)
              await rpc('restore_backup', { p_data: pending.data, p_confirmation: 'RESTAURARE' })
              toast.success('Restaurarea a fost finalizată. Datele au fost reîncărcate.')
              setPending(null)
              await qc.invalidateQueries()
            } catch (e) { toast.error(toRomanianError(e)) }
          }}
        >
          {pending.check.valid && (
            <div className="max-h-64 overflow-auto rounded-md border">
              <Table>
                <TableHeader><TableRow><TableHead>Tabel</TableHead><TableHead className="text-right">Înregistrări acum</TableHead><TableHead className="text-right">În backup</TableHead></TableRow></TableHeader>
                <TableBody>
                  {Object.keys(pending.check.counts).map((k) => (
                    <TableRow key={k}><TableCell>{TABLE_LABELS[k] ?? k}</TableCell><TableCell className="num">{pending.check.current_counts[k]}</TableCell><TableCell className="num">{pending.check.counts[k]}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TypedConfirmDialog>
      )}
    </div>
  )
}
