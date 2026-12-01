import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Pencil, Plus, Search, Upload } from 'lucide-react'
import { PageHeader, EmptyState, Loading, ErrorState } from '@/components/common/Page'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ExportMenu } from '@/components/common/ExportMenu'
import { ImportWizard } from '@/components/common/ImportWizard'
import { ConfirmDialog } from '@/components/common/Dialogs'
import { ProductForm } from './ProductForm'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { qk, useCategories, useProducts, useSuppliers } from '@/lib/queries'
import { supabase } from '@/lib/supabase'
import { collator, formatDateTime, formatMoney, formatNumber, normalizeName } from '@/lib/format'
import { DEPARTMENT_LABELS, type Category, type CategoryScope, type Product, type Supplier } from '@/lib/types'
import { UNIT_LABELS } from '@/lib/units'
import { toRomanianError } from '@/lib/errors'

export default function ProductsPage() {
  const { can } = useAuth()
  useRealtime([{ table: 'products' }, { table: 'categories' }, { table: 'suppliers' }], [qk.products, qk.categories, qk.suppliers])
  return (
    <div>
      <PageHeader title="Nomenclator produse" description="Catalog central comun pentru bar și bucătărie. Soldurile de stoc rămân separate pe module." />
      <Tabs defaultValue="produse">
        <TabsList>
          <TabsTrigger value="produse">Produse</TabsTrigger>
          <TabsTrigger value="categorii">Categorii</TabsTrigger>
          {can('financials.view') && <TabsTrigger value="furnizori">Furnizori</TabsTrigger>}
          {can('financials.view') && <TabsTrigger value="preturi">Istoric prețuri</TabsTrigger>}
        </TabsList>
        <TabsContent value="produse"><ProductsTab /></TabsContent>
        <TabsContent value="categorii"><CategoriesTab /></TabsContent>
        {can('financials.view') && <TabsContent value="furnizori"><SuppliersTab /></TabsContent>}
        {can('financials.view') && <TabsContent value="preturi"><PriceHistoryTab /></TabsContent>}
      </Tabs>
    </div>
  )
}

function ProductsTab() {
  const { can } = useAuth()
  const editable = can('products.edit')
  const fin = can('financials.view')
  const products = useProducts()
  const categories = useCategories()
  const suppliers = useSuppliers(fin)
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [dept, setDept] = useState<'all' | 'bar' | 'bucatarie'>('all')
  const [cat, setCat] = useState('all')
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active')
  const [sort, setSort] = useState<{ key: 'name' | 'code' | 'category' | 'updated_at'; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [edit, setEdit] = useState<Product | null | undefined>(undefined)
  const [importOpen, setImportOpen] = useState(false)
  const [archive, setArchive] = useState<Product | null>(null)

  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? '—'
  const supName = (id: string | null) => (id ? suppliers.data?.find((s) => s.id === id)?.name ?? '' : '')

  const rows = useMemo(() => {
    const nq = normalizeName(q)
    const list = (products.data ?? []).filter((p) => {
      if (status === 'active' && p.archived_at) return false
      if (status === 'archived' && !p.archived_at) return false
      if (dept !== 'all' && p.department !== dept && p.department !== 'ambele') return false
      if (cat !== 'all' && p.category_id !== cat) return false
      if (nq && !normalizeName(p.name).includes(nq) && !p.code.toLowerCase().includes(nq)) return false
      return true
    })
    return list.sort((a, b) => {
      const v =
        sort.key === 'name' ? collator.compare(a.name, b.name)
          : sort.key === 'code' ? collator.compare(a.code, b.code)
            : sort.key === 'category' ? collator.compare(catName(a.category_id), catName(b.category_id))
              : a.updated_at.localeCompare(b.updated_at)
      return v * sort.dir
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products.data, q, dept, cat, status, sort, categories.data])

  const toggleSort = (key: typeof sort.key) => setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : 1 }))
  const SortH = ({ k, children, className }: { k: typeof sort.key; children: React.ReactNode; className?: string }) => (
    <TableHead className={className}>
      <button className="inline-flex items-center gap-1 uppercase" onClick={() => toggleSort(k)}>
        {children} {sort.key === k && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </TableHead>
  )

  if (products.isLoading) return <Loading />
  if (products.error) return <ErrorState error={products.error} onRetry={() => void products.refetch()} />

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută după denumire sau cod…" className="pl-8" />
        </div>
        <Select value={dept} onValueChange={(v) => { setDept(v as typeof dept); setCat('all') }}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toate departamentele</SelectItem>
            <SelectItem value="bar">Bar</SelectItem>
            <SelectItem value="bucatarie">Bucătărie</SelectItem>
          </SelectContent>
        </Select>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toate categoriile</SelectItem>
            {(categories.data ?? []).filter((c) => dept === 'all' || c.scope === dept).map((c) => <SelectItem key={c.id} value={c.id}>{c.name} · {c.scope === 'bar' ? 'Bar' : 'Bucătărie'}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="archived">Arhivate</SelectItem>
            <SelectItem value="all">Toate</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto flex gap-2">
          <ExportMenu
            build={() => ({
              title: 'Nomenclator produse',
              filename: 'Nomenclator_produse',
              groupBy: 'category',
              columns: [
                { key: 'code', header: 'Cod', width: 12 },
                { key: 'name', header: 'Denumire produs', width: 34 },
                { key: 'department', header: 'Departament', width: 12 },
                { key: 'unit', header: 'U.M.', width: 8 },
                ...(fin
                  ? [
                      { key: 'supplier', header: 'Furnizor' },
                      { key: 'purchase_price', header: 'Preț achiziție', type: 'money' as const },
                      { key: 'package_qty', header: 'Volum ambalaj', type: 'qty' as const },
                      { key: 'sale_price', header: 'Preț vânzare', type: 'money' as const },
                      { key: 'portion_qty', header: 'Cant. porție', type: 'qty' as const },
                    ]
                  : []),
                { key: 'min_stock', header: 'Stoc minim', type: 'qty' as const },
                { key: 'status', header: 'Status' },
              ],
              rows: rows.map((p) => ({
                ...p, category: catName(p.category_id), department: DEPARTMENT_LABELS[p.department], unit: UNIT_LABELS[p.unit],
                supplier: supName(p.supplier_id), status: p.archived_at ? 'Arhivat' : 'Activ',
              })),
            })}
          />
          {can('import.run') && <Button variant="outline" onClick={() => setImportOpen(true)}><Upload /> Import Excel</Button>}
          {editable && <Button onClick={() => setEdit(null)} data-testid="add-product"><Plus /> Produs nou</Button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{rows.length} produse</p>
      {rows.length === 0 ? (
        <EmptyState title="Niciun produs găsit" description="Modificați filtrele sau adăugați un produs nou." />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table wrapperClassName="max-h-[70vh]">
            <TableHeader>
              <TableRow>
                <SortH k="code">Cod</SortH>
                <SortH k="name">Denumire produs</SortH>
                <SortH k="category">Categorie</SortH>
                <TableHead>Dep.</TableHead>
                <TableHead>U.M.</TableHead>
                {fin && <TableHead>Furnizor</TableHead>}
                {fin && <TableHead className="text-right">Preț achiziție</TableHead>}
                <TableHead className="text-right">Ambalaj</TableHead>
                {fin && <TableHead className="text-right">Preț vânzare</TableHead>}
                <TableHead className="text-right">Porție</TableHead>
                <TableHead className="text-right">Stoc minim</TableHead>
                <TableHead>Status</TableHead>
                <SortH k="updated_at">Ultima modificare</SortH>
                {editable && <TableHead className="text-right">Acțiuni</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} className={p.archived_at ? 'opacity-60' : ''}>
                  <TableCell className="font-mono text-xs">{p.code}</TableCell>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell>{catName(p.category_id)}</TableCell>
                  <TableCell>{DEPARTMENT_LABELS[p.department]}</TableCell>
                  <TableCell>{UNIT_LABELS[p.unit]}</TableCell>
                  {fin && <TableCell className="text-muted-foreground">{supName(p.supplier_id)}</TableCell>}
                  {fin && <TableCell className="num">{formatMoney(p.purchase_price)}</TableCell>}
                  <TableCell className="num">{formatNumber(p.package_qty)}</TableCell>
                  {fin && <TableCell className="num">{formatMoney(p.sale_price)}</TableCell>}
                  <TableCell className="num">{formatNumber(p.portion_qty)}</TableCell>
                  <TableCell className="num">{formatNumber(p.min_stock)}</TableCell>
                  <TableCell>{p.archived_at ? <Badge variant="secondary">Arhivat</Badge> : <Badge variant="success">Activ</Badge>}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(p.updated_at)}</TableCell>
                  {editable && (
                    <TableCell className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" onClick={() => setEdit(p)} aria-label="Editează"><Pencil /></Button>
                      <Button size="icon" variant="ghost" onClick={() => setArchive(p)} aria-label={p.archived_at ? 'Reactivează' : 'Arhivează'}>
                        {p.archived_at ? <ArchiveRestore /> : <Archive />}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ProductForm open={edit !== undefined} onOpenChange={(o) => !o && setEdit(undefined)} product={edit} />
      <ImportWizard open={importOpen} onOpenChange={setImportOpen} kind="produse" />
      <ConfirmDialog
        open={!!archive}
        onOpenChange={(o) => !o && setArchive(null)}
        title={archive?.archived_at ? 'Reactivare produs' : 'Arhivare produs'}
        description={
          archive?.archived_at
            ? `Produsul „${archive?.name}” va fi din nou disponibil în inventarele noi.`
            : `Produsul „${archive?.name}” nu va mai apărea în inventarele noi. Datele istorice sunt păstrate integral.`
        }
        confirmLabel={archive?.archived_at ? 'Reactivează' : 'Arhivează'}
        onConfirm={async () => {
          if (!archive) return
          const patch = archive.archived_at ? { archived_at: null, active: true } : { archived_at: new Date().toISOString(), active: false }
          const { error } = await supabase.from('products').update(patch).eq('id', archive.id).eq('version', archive.version)
          if (error) return void toast.error(toRomanianError(error))
          toast.success(archive.archived_at ? 'Produs reactivat.' : 'Produs arhivat.')
          setArchive(null)
          await qc.invalidateQueries({ queryKey: qk.products })
        }}
      />
    </div>
  )
}

function CategoriesTab() {
  const { can } = useAuth()
  const editable = can('products.edit')
  const categories = useCategories()
  const qc = useQueryClient()
  const [newName, setNewName] = useState<Record<CategoryScope, string>>({ bar: '', bucatarie: '' })
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)

  const refresh = () => qc.invalidateQueries({ queryKey: qk.categories })
  const update = async (c: Category, patch: Partial<Category>) => {
    const { error } = await supabase.from('categories').update(patch).eq('id', c.id).eq('version', c.version)
    if (error) toast.error(toRomanianError(error))
    await refresh()
  }
  const move = async (list: Category[], idx: number, dir: -1 | 1) => {
    const a = list[idx]
    const b = list[idx + dir]
    if (!a || !b) return
    const reordered = [...list]
    reordered[idx] = b
    reordered[idx + dir] = a
    for (let i = 0; i < reordered.length; i++) {
      if (reordered[i].sort_order !== i) {
        const { error } = await supabase.from('categories').update({ sort_order: i }).eq('id', reordered[i].id)
        if (error) return void toast.error(toRomanianError(error))
      }
    }
    await refresh()
  }

  if (categories.isLoading) return <Loading />
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(['bar', 'bucatarie'] as CategoryScope[]).map((scope) => {
        const list = (categories.data ?? []).filter((c) => c.scope === scope).sort((a, b) => a.sort_order - b.sort_order || collator.compare(a.name, b.name))
        return (
          <div key={scope} className="rounded-xl border bg-card p-4">
            <h3 className="mb-3 font-semibold">Categorii {scope === 'bar' ? 'Bar' : 'Bucătărie'}</h3>
            <ul className="divide-y">
              {list.map((c, i) => (
                <li key={c.id} className="flex items-center gap-2 py-1.5">
                  {editing?.id === c.id ? (
                    <Input
                      autoFocus
                      value={editing.name}
                      onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter' && editing.name.trim()) {
                          await update(c, { name: editing.name.trim() })
                          setEditing(null)
                        }
                        if (e.key === 'Escape') setEditing(null)
                      }}
                      className="h-8"
                    />
                  ) : (
                    <span className={`flex-1 text-sm ${c.archived ? 'text-muted-foreground line-through' : ''}`}>{c.name}</span>
                  )}
                  {editable && (
                    <div className="flex shrink-0">
                      <Button size="icon" variant="ghost" onClick={() => void move(list, i, -1)} disabled={i === 0} aria-label="Mută sus"><ArrowUp /></Button>
                      <Button size="icon" variant="ghost" onClick={() => void move(list, i, 1)} disabled={i === list.length - 1} aria-label="Mută jos"><ArrowDown /></Button>
                      <Button size="icon" variant="ghost" onClick={() => setEditing({ id: c.id, name: c.name })} aria-label="Redenumește"><Pencil /></Button>
                      <Button size="icon" variant="ghost" onClick={() => void update(c, { archived: !c.archived })} aria-label={c.archived ? 'Reactivează' : 'Arhivează'}>
                        {c.archived ? <ArchiveRestore /> : <Archive />}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {editable && (
              <form
                className="mt-3 flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const name = newName[scope].trim()
                  if (!name) return
                  const { error } = await supabase.from('categories').insert({ name, scope, sort_order: list.length })
                  if (error) return void toast.error(toRomanianError(error))
                  setNewName((s) => ({ ...s, [scope]: '' }))
                  toast.success('Categorie adăugată.')
                  await refresh()
                }}
              >
                <Input value={newName[scope]} onChange={(e) => setNewName((s) => ({ ...s, [scope]: e.target.value }))} placeholder="Categorie nouă…" />
                <Button type="submit" variant="outline"><Plus /> Adaugă</Button>
              </form>
            )}
          </div>
        )
      })}
    </div>
  )
}

function SuppliersTab() {
  const { can } = useAuth()
  const editable = can('products.edit')
  const suppliers = useSuppliers()
  const qc = useQueryClient()
  const [d, setD] = useState<Partial<Supplier> | null>(null)
  const save = async () => {
    if (!d?.name?.trim()) return toast.error('Denumirea furnizorului este obligatorie.')
    const payload = { name: d.name.trim(), contact: d.contact || null, phone: d.phone || null, email: d.email || null, notes: d.notes || null, active: d.active ?? true }
    const res = d.id ? await supabase.from('suppliers').update(payload).eq('id', d.id) : await supabase.from('suppliers').insert(payload)
    if (res.error) return toast.error(toRomanianError(res.error))
    toast.success('Furnizor salvat.')
    setD(null)
    await qc.invalidateQueries({ queryKey: qk.suppliers })
  }
  return (
    <div className="space-y-3">
      {editable && <Button onClick={() => setD({ active: true })}><Plus /> Furnizor nou</Button>}
      {d && (
        <div className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-5">
          <Input placeholder="Denumire *" value={d.name ?? ''} onChange={(e) => setD({ ...d, name: e.target.value })} />
          <Input placeholder="Persoană contact" value={d.contact ?? ''} onChange={(e) => setD({ ...d, contact: e.target.value })} />
          <Input placeholder="Telefon" value={d.phone ?? ''} onChange={(e) => setD({ ...d, phone: e.target.value })} />
          <Input placeholder="E-mail" value={d.email ?? ''} onChange={(e) => setD({ ...d, email: e.target.value })} />
          <div className="flex gap-2"><Button onClick={() => void save()}>Salvează</Button><Button variant="ghost" onClick={() => setD(null)}>Anulează</Button></div>
        </div>
      )}
      {!suppliers.data?.length ? (
        <EmptyState title="Niciun furnizor" description="Furnizorii pot fi adăugați manual sau automat la importul nomenclatorului." />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Denumire</TableHead><TableHead>Contact</TableHead><TableHead>Telefon</TableHead><TableHead>E-mail</TableHead><TableHead>Status</TableHead>{editable && <TableHead />}</TableRow></TableHeader>
            <TableBody>
              {suppliers.data.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell>{s.contact}</TableCell>
                  <TableCell>{s.phone}</TableCell>
                  <TableCell>{s.email}</TableCell>
                  <TableCell>{s.active ? <Badge variant="success">Activ</Badge> : <Badge variant="secondary">Inactiv</Badge>}</TableCell>
                  {editable && <TableCell className="text-right"><Button size="icon" variant="ghost" onClick={() => setD(s)} aria-label="Editează"><Pencil /></Button></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function PriceHistoryTab() {
  const products = useProducts()
  const [productId, setProductId] = useState('all')
  const history = useQuery({
    queryKey: ['price_history', productId],
    queryFn: async () => {
      let q = supabase.from('price_history').select('*').order('valid_from', { ascending: false }).limit(500)
      if (productId !== 'all') q = q.eq('product_id', productId)
      const { data, error } = await q
      if (error) throw error
      return data as { id: string; product_id: string; purchase_price: number | null; sale_price: number | null; package_qty: number | null; portion_qty: number | null; old_purchase_price: number | null; old_sale_price: number | null; valid_from: string }[]
    },
  })
  const name = (id: string) => products.data?.find((p) => p.id === id)?.name ?? '—'
  return (
    <div className="space-y-3">
      <Select value={productId} onValueChange={setProductId}>
        <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Toate produsele (ultimele 500)</SelectItem>
          {(products.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {history.isLoading ? <Loading /> : (
        <div className="rounded-xl border bg-card">
          <Table wrapperClassName="max-h-[65vh]">
            <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Produs</TableHead><TableHead className="text-right">Preț achiziție anterior</TableHead><TableHead className="text-right">Preț achiziție nou</TableHead><TableHead className="text-right">Preț vânzare anterior</TableHead><TableHead className="text-right">Preț vânzare nou</TableHead><TableHead className="text-right">Ambalaj</TableHead><TableHead className="text-right">Porție</TableHead></TableRow></TableHeader>
            <TableBody>
              {(history.data ?? []).map((h) => (
                <TableRow key={h.id}>
                  <TableCell className="whitespace-nowrap">{formatDateTime(h.valid_from)}</TableCell>
                  <TableCell>{name(h.product_id)}</TableCell>
                  <TableCell className="num text-muted-foreground">{formatMoney(h.old_purchase_price)}</TableCell>
                  <TableCell className="num">{formatMoney(h.purchase_price)}</TableCell>
                  <TableCell className="num text-muted-foreground">{formatMoney(h.old_sale_price)}</TableCell>
                  <TableCell className="num">{formatMoney(h.sale_price)}</TableCell>
                  <TableCell className="num">{formatNumber(h.package_qty)}</TableCell>
                  <TableCell className="num">{formatNumber(h.portion_qty)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
