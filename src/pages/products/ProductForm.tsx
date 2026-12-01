import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NumberInput } from '@/components/common/NumberInput'
import { supabase } from '@/lib/supabase'
import { qk, settingValue, useCategories, useProducts, useSettings, useSuppliers } from '@/lib/queries'
import { capitalizeFirst, formatMoney, formatNumber, normalizeName } from '@/lib/format'
import { DEPARTMENT_LABELS, type Department, type Product, type UnitMeasure } from '@/lib/types'
import { UNIT_LABELS, UNITS, packageFactor, UNIT_SHORT } from '@/lib/units'
import { unitCost } from '@/lib/calc'
import { toRomanianError } from '@/lib/errors'

type Draft = Omit<Product, 'id' | 'created_at' | 'updated_at' | 'version' | 'active' | 'archived_at'> & { id?: string; version?: number }

const EMPTY: Draft = {
  code: '', name: '', category_id: '', department: 'bar', unit: 'BUC', purchase_unit: null, supplier_id: null,
  purchase_price: null, package_qty: 1, sale_price: null, portion_qty: 1, min_stock: null, notes: null,
}

export function ProductForm({ open, onOpenChange, product }: { open: boolean; onOpenChange: (o: boolean) => void; product?: Product | null }) {
  const qc = useQueryClient()
  const categories = useCategories()
  const products = useProducts()
  const suppliers = useSuppliers()
  const settings = useSettings()
  const defaultPortion = Number(settingValue(settings.data, 'default_portion_ml', 50))
  const [d, setD] = useState<Draft>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setD(product ? { ...product } : EMPTY)
      setError(null)
    }
  }, [open, product])

  const scope = d.department === 'bucatarie' ? 'bucatarie' : 'bar'
  const cats = (categories.data ?? []).filter((c) => !c.archived && (d.department === 'ambele' || c.scope === scope))
  const duplicate = useMemo(() => {
    const n = normalizeName(d.name)
    return (products.data ?? []).find((p) => p.id !== d.id && (normalizeName(p.name) === n || (d.code && p.code.toUpperCase() === d.code.trim().toUpperCase())))
  }, [d.name, d.code, d.id, products.data])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const cost = unitCost(d.purchase_price, d.package_qty)

  async function save() {
    setError(null)
    if (!d.name.trim()) return setError('Denumirea este obligatorie.')
    if (!d.category_id) return setError('Selectați categoria.')
    if (duplicate) return setError(`Există deja produsul „${duplicate.name}” (${duplicate.code}).`)
    if (!(d.package_qty > 0) || !(d.portion_qty > 0)) return setError('Volumul ambalajului și cantitatea porției trebuie să fie mai mari decât zero.')
    setBusy(true)
    const payload = {
      code: d.code.trim(), name: capitalizeFirst(d.name), category_id: d.category_id, department: d.department, unit: d.unit,
      purchase_unit: d.purchase_unit, supplier_id: d.supplier_id, purchase_price: d.purchase_price, package_qty: d.package_qty,
      sale_price: d.sale_price, portion_qty: d.portion_qty, min_stock: d.min_stock, notes: d.notes?.trim() || null,
    }
    try {
      if (d.id) {
        const { data, error } = await supabase.from('products').update(payload).eq('id', d.id).eq('version', d.version!).select().maybeSingle()
        if (error) throw error
        if (!data) throw new Error('Produsul a fost modificat între timp de alt utilizator. Închideți și redeschideți formularul.')
        toast.success('Produsul a fost actualizat.')
      } else {
        const { error } = await supabase.from('products').insert(payload)
        if (error) throw error
        toast.success('Produsul a fost adăugat.')
      }
      await qc.invalidateQueries({ queryKey: qk.products })
      onOpenChange(false)
    } catch (e) {
      setError(toRomanianError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>{d.id ? 'Editare produs' : 'Produs nou'}</DialogTitle>
          <DialogDescription>Prețul de achiziție este pentru un ambalaj; prețul de vânzare este pentru o porție. Valoarea stocului se calculează la cost.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Denumire produs *" className="sm:col-span-2">
            <Input value={d.name} onChange={(e) => set('name', e.target.value)} autoFocus data-testid="product-name" />
            {duplicate && <p className="text-xs text-destructive">Duplicat: {duplicate.name} ({duplicate.code})</p>}
          </Field>
          <Field label="Cod produs">
            <Input value={d.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="automat dacă este gol" />
          </Field>
          <Field label="Departament *">
            <Select value={d.department} onValueChange={(v) => setD((x) => ({ ...x, department: v as Department, category_id: '' }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(['bar', 'bucatarie', 'ambele'] as Department[]).map((k) => <SelectItem key={k} value={k}>{DEPARTMENT_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Categorie *">
            <Select value={d.category_id || undefined} onValueChange={(v) => set('category_id', v)}>
              <SelectTrigger data-testid="product-category"><SelectValue placeholder="Selectați…" /></SelectTrigger>
              <SelectContent>{cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{d.department === 'ambele' ? ` (${c.scope === 'bar' ? 'Bar' : 'Bucătărie'})` : ''}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Furnizor">
            <Select value={d.supplier_id ?? 'none'} onValueChange={(v) => set('supplier_id', v === 'none' ? null : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— fără furnizor —</SelectItem>
                {(suppliers.data ?? []).filter((s) => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="U.M. stoc *">
            <Select
              value={d.unit}
              onValueChange={(v) => {
                const unit = v as UnitMeasure
                setD((x) => ({
                  ...x,
                  unit,
                  portion_qty: unit === 'ML' && x.department !== 'bucatarie' && x.portion_qty === 1 ? defaultPortion : x.portion_qty,
                  package_qty: packageFactor(unit, x.purchase_unit) ?? x.package_qty,
                }))
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{UNITS.map((u) => <SelectItem key={u} value={u}>{UNIT_LABELS[u]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="U.M. achiziție">
            <Select value={d.purchase_unit ?? 'none'} onValueChange={(v) => {
              const pu = v === 'none' ? null : (v as UnitMeasure)
              setD((x) => ({ ...x, purchase_unit: pu, package_qty: packageFactor(x.unit, pu) ?? x.package_qty }))
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— aceeași ca stocul —</SelectItem>
                {UNITS.map((u) => <SelectItem key={u} value={u}>{UNIT_LABELS[u]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label={`Volum ambalaj (${UNIT_SHORT[d.unit]}) *`} hint="ex. sticlă 700 ML; KG numărat în grame = 1000">
            <NumberInput value={d.package_qty} onValueChange={(v) => set('package_qty', v ?? 0)} />
          </Field>
          <Field label="Preț achiziție (lei / ambalaj)">
            <NumberInput value={d.purchase_price} onValueChange={(v) => set('purchase_price', v)} maxDecimals={4} data-testid="product-purchase" />
          </Field>
          <Field label={`Cantitate porție (${UNIT_SHORT[d.unit]}) *`} hint={d.unit === 'ML' ? `implicit ${defaultPortion} ML` : undefined}>
            <NumberInput value={d.portion_qty} onValueChange={(v) => set('portion_qty', v ?? 0)} />
          </Field>
          <Field label="Preț vânzare (lei / porție)">
            <NumberInput value={d.sale_price} onValueChange={(v) => set('sale_price', v)} maxDecimals={4} data-testid="product-sale" />
          </Field>
          <Field label={`Stoc minim (${UNIT_SHORT[d.unit]})`}>
            <NumberInput value={d.min_stock} onValueChange={(v) => set('min_stock', v)} />
          </Field>
          <Field label="Observații" className="sm:col-span-2 lg:col-span-3">
            <Textarea value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value)} rows={2} />
          </Field>
        </div>
        <div className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Cost per {UNIT_SHORT[d.unit]}: <strong>{cost === null ? '—' : `${formatNumber(cost, 4)} lei`}</strong>
          {d.sale_price !== null && <> · Preț per {formatNumber(d.portion_qty)} {UNIT_SHORT[d.unit]}: <strong>{formatMoney(d.sale_price)}</strong></>}
        </div>
        {error && <p className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Anulează</Button>
          <Button onClick={() => void save()} disabled={busy} data-testid="product-save">{busy && <Loader2 className="animate-spin" />} Salvează</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children, hint, className }: { label: string; children: React.ReactNode; hint?: string; className?: string }) {
  return (
    <div className={`grid content-start gap-1.5 ${className ?? ''}`}>
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}
