import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, XCircle } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { downloadTemplate, parseWorkbook, sha256, TEMPLATES, validateProductRows, validateQuantityRows, type ImportKind, type ValidatedRow } from '@/lib/excelImport'
import { useCategories, useProducts } from '@/lib/queries'
import { rpc } from '@/lib/sync'
import { toRomanianError } from '@/lib/errors'

type Target = { module: 'bar_general' | 'bar_ture' | 'bucatarie'; sessionId: string; label: string }

/**
 * Import Excel în pași: încărcare → previzualizare + validare → confirmare → import tranzacțional → rezumat.
 * Nimic nu este salvat înainte de confirmare; un rând invalid oprește întregul import.
 */
export function ImportWizard({ open, onOpenChange, kind, target, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; kind: ImportKind; target?: Target; onDone?: () => void }) {
  const t = TEMPLATES[kind]
  const products = useProducts()
  const categories = useCategories()
  const qc = useQueryClient()
  const [file, setFile] = useState<{ name: string; buf: ArrayBuffer; hash: string } | null>(null)
  const [parsed, setParsed] = useState<Awaited<ReturnType<typeof parseWorkbook>> | null>(null)
  const [mode, setMode] = useState<'skip' | 'update'>('skip')
  const [qtyMode, setQtyMode] = useState<'set' | 'add'>(kind === 'intrari' ? 'add' : 'set')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicateFile, setDuplicateFile] = useState<string | null>(null)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)

  const validated: ValidatedRow[] = useMemo(() => {
    if (!parsed || !products.data || !categories.data) return []
    return kind === 'produse' ? validateProductRows(parsed.rows, products.data, categories.data, mode) : validateQuantityRows(parsed.rows, kind, products.data)
  }, [parsed, products.data, categories.data, mode, kind])

  const errors = validated.filter((r) => r.status === 'eroare')
  const counts = {
    nou: validated.filter((r) => r.status === 'nou').length,
    existent: validated.filter((r) => r.status === 'existent').length,
    actualizare: validated.filter((r) => r.status === 'actualizare').length,
  }

  const reset = () => {
    setFile(null)
    setParsed(null)
    setError(null)
    setResult(null)
    setDuplicateFile(null)
  }

  async function onFile(f: File) {
    reset()
    if (!/\.xlsx$/i.test(f.name)) return setError('Selectați un fișier Excel .xlsx (puteți folosi șablonul).')
    if (f.size > 10 * 1024 * 1024) return setError('Fișierul depășește 10 MB.')
    setBusy(true)
    try {
      const buf = await f.arrayBuffer()
      const hash = await sha256(buf)
      const p = await parseWorkbook(buf, kind)
      if (p.missingRequired.length) setError(`Lipsesc coloanele obligatorii: ${p.missingRequired.join(', ')}`)
      if (!p.rows.length) setError('Fișierul nu conține rânduri de date.')
      setFile({ name: f.name, buf, hash })
      setParsed(p)
    } catch (e) {
      setError(toRomanianError(e))
    } finally {
      setBusy(false)
    }
  }

  async function runImport(force = false) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const rows = validated.map((r) => r.payload)
      let res: Record<string, unknown>
      if (kind === 'produse') {
        res = await rpc('import_products', { p_rows: rows, p_file_name: file.name, p_file_hash: file.hash, p_mode: mode, p_force: force })
      } else {
        if (!target) throw new Error('Selectați inventarul / tura în care se importă.')
        res = await rpc('import_inventory_quantities', {
          p_module: target.module, p_session_id: target.sessionId, p_rows: rows, p_mode: qtyMode,
          p_file_name: file.name, p_file_hash: file.hash, p_force: force, p_import_type: `${kind}_${target.module}`,
        })
      }
      setResult(res)
      setDuplicateFile(null)
      toast.success('Import finalizat și confirmat de server.')
      await qc.invalidateQueries()
      onDone?.()
    } catch (e) {
      const err = e as { code?: string; message?: string }
      if (err.code === 'NBDUP') setDuplicateFile(err.message ?? 'Fișierul a fost deja importat.')
      else setError(toRomanianError(e))
    } finally {
      setBusy(false)
    }
  }

  const categoryName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? ''

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { if (!o) reset(); onOpenChange(o) } }}>
      <DialogContent wide className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>Import Excel – {t.title}</DialogTitle>
          <DialogDescription>
            {t.description} {target && <>Destinație: <strong>{target.label}</strong>.</>}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="rounded-lg border bg-success-bg p-4 text-sm" data-testid="import-summary">
            <p className="flex items-center gap-2 font-semibold text-success"><CheckCircle2 className="h-5 w-5" /> Rezumat import</p>
            <ul className="mt-2 space-y-1">
              {kind === 'produse' ? (
                <>
                  <li>Produse adăugate: <strong>{String(result.inserted)}</strong></li>
                  <li>Produse actualizate: <strong>{String(result.updated)}</strong></li>
                  <li>Produse ignorate (existente): <strong>{String(result.skipped)}</strong></li>
                  <li>Categorii noi: <strong>{String(result.categories_created)}</strong>; furnizori noi: <strong>{String(result.suppliers_created)}</strong></li>
                </>
              ) : (
                <>
                  <li>Linii actualizate: <strong>{String(result.updated)}</strong></li>
                  <li>Linii adăugate în inventar: <strong>{String(result.added)}</strong></li>
                </>
              )}
            </ul>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-primary/50 bg-accent/40 px-4 py-2 text-sm font-medium hover:bg-accent">
                <Upload className="h-4 w-4" /> {file ? file.name : 'Alegeți fișierul .xlsx'}
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} data-testid="import-file" />
              </label>
              <Button variant="ghost" size="sm" onClick={() => void downloadTemplate(kind, products.data ?? [], categoryName)}>
                <Download /> Descarcă șablonul
              </Button>
              {kind === 'produse' && (
                <div className="ml-auto flex items-center gap-2">
                  <Label className="text-xs">Produse existente</Label>
                  <Select value={mode} onValueChange={(v) => setMode(v as 'skip' | 'update')}>
                    <SelectTrigger className="h-8 w-52"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="skip">Ignoră (nu suprascrie)</SelectItem>
                      <SelectItem value="update">Actualizează explicit</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {kind !== 'produse' && kind !== 'stoc_initial' && (
                <div className="ml-auto flex items-center gap-2">
                  <Label className="text-xs">Valori</Label>
                  <Select value={qtyMode} onValueChange={(v) => setQtyMode(v as 'set' | 'add')}>
                    <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="set">Înlocuiește valorile existente</SelectItem>
                      <SelectItem value="add">Adaugă la valorile existente</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {busy && !parsed && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Se citește fișierul…</p>}
            {error && <p className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive" role="alert"><XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}</p>}
            {duplicateFile && (
              <div className="rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-sm">
                <p className="flex items-center gap-2 font-medium text-warning"><AlertTriangle className="h-4 w-4" /> Import duplicat</p>
                <p className="mt-1">{duplicateFile}</p>
                <Button size="sm" variant="outline" className="mt-2" onClick={() => void runImport(true)} disabled={busy}>Importă din nou oricum</Button>
              </div>
            )}

            {parsed && validated.length > 0 && (
              <>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant="secondary">{validated.length} rânduri</Badge>
                  {counts.nou > 0 && <Badge variant="success">{counts.nou} noi</Badge>}
                  {counts.actualizare > 0 && <Badge>{counts.actualizare} de actualizat</Badge>}
                  {counts.existent > 0 && <Badge variant="warning">{counts.existent} existente (ignorate)</Badge>}
                  {errors.length > 0 && <Badge variant="danger">{errors.length} cu erori</Badge>}
                </div>
                <div className="max-h-[45vh] overflow-auto rounded-md border">
                  <table className="sheet-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="px-2 py-1 text-left">Rând</th>
                        <th className="px-2 py-1 text-left">Status</th>
                        {TEMPLATES[kind].columns.map((c) => <th key={c.key} className="px-2 py-1 text-left">{c.header}</th>)}
                        <th className="px-2 py-1 text-left">Mesaje</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validated.map((r) => (
                        <tr key={r.rowNumber} className={r.status === 'eroare' ? 'bg-danger-bg' : ''}>
                          <td className="px-2 py-1">{r.rowNumber}</td>
                          <td className="px-2 py-1">
                            <Badge variant={r.status === 'eroare' ? 'danger' : r.status === 'nou' ? 'success' : r.status === 'existent' ? 'warning' : 'default'}>
                              {r.status === 'eroare' ? 'Eroare' : r.status === 'nou' ? 'Nou' : r.status === 'existent' ? 'Există' : 'Actualizare'}
                            </Badge>
                          </td>
                          {TEMPLATES[kind].columns.map((c) => <td key={c.key} className="px-2 py-1">{r.values[c.key]}</td>)}
                          <td className="px-2 py-1">
                            {r.errors.map((e) => <p key={e} className="text-destructive">{e}</p>)}
                            {r.warnings.map((w) => <p key={w} className="text-warning">{w}</p>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
        <DialogFooter>
          {result ? (
            <Button onClick={() => { reset(); onOpenChange(false) }}>Închide</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Anulează</Button>
              <Button onClick={() => void runImport(false)} disabled={busy || !parsed || !validated.length || errors.length > 0 || !!error} data-testid="import-confirm">
                {busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}
                Confirmă importul ({validated.length - errors.length - counts.existent} rânduri)
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
