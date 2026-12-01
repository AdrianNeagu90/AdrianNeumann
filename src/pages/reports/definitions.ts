import { supabase } from '@/lib/supabase'
import { rpc } from '@/lib/sync'
import { fetchAll } from '@/lib/queries'
import { collator, formatDate, formatMoney } from '@/lib/format'
import type { ReportDoc } from '@/lib/export/model'
import { UNIT_LABELS } from '@/lib/units'
import type { AppSetting, Product, UnitMeasure } from '@/lib/types'

export interface ReportFilters {
  from: string
  to: string
  category: string | null
  productId: string | null
  barman: string | null
  department: 'all' | 'bar' | 'bucatarie'
}

export type FilterKey = 'period' | 'category' | 'product' | 'barman' | 'department'

export interface ReportDef {
  id: string
  title: string
  description: string
  filters: FilterKey[]
  build: (f: ReportFilters, ctx: { products: Product[]; settings: AppSetting[] }) => Promise<ReportDoc>
}

interface SalesLine {
  source: string; ref_id: string; sale_date: string; start_date: string; end_date: string; barman_name: string | null
  product_id: string; product_name: string; category_name: string | null; unit: UnitMeasure
  stoc_initial: number; intrari: number; protocol: number; iesiri_fara_vanzare: number; stoc_final: number | null
  cantitate_vanduta: number | null; valoare_vanduta: number | null; valoare_protocol: number | null; sale_price: number | null
}

const period = (f: ReportFilters) => `${formatDate(f.from)} – ${formatDate(f.to)}`
const salesSource = (settings: AppSetting[]) => String(settings.find((s) => s.key === 'bar_sales_source')?.value ?? 'bar_ture')
const SRC: Record<string, string> = { bar_ture: 'ture închise', bar_general: 'inventare generale bar finalizate' }
const cat = (c: string | null) => c ?? 'Fără categorie'

async function salesLines(f: ReportFilters, source: string | null): Promise<SalesLine[]> {
  return fetchAll<SalesLine>((a, b) => {
    let q = supabase.from('v_bar_sales_lines').select('*').gte('sale_date', f.from).lte('sale_date', f.to)
    if (source) q = q.eq('source', source)
    if (f.productId) q = q.eq('product_id', f.productId)
    if (f.category) q = q.eq('category_name', f.category)
    if (f.barman) q = q.eq('barman_name', f.barman)
    return q.order('sale_date').range(a, b)
  })
}

function aggregate(lines: SalesLine[]) {
  const m = new Map<string, { product_name: string; category_name: string; unit: string; cantitate: number; valoare: number; protocol: number; valoare_protocol: number; intrari: number }>()
  for (const l of lines) {
    const k = l.product_id
    const x = m.get(k) ?? { product_name: l.product_name, category_name: cat(l.category_name), unit: UNIT_LABELS[l.unit], cantitate: 0, valoare: 0, protocol: 0, valoare_protocol: 0, intrari: 0 }
    x.cantitate += Number(l.cantitate_vanduta ?? 0)
    x.valoare += Number(l.valoare_vanduta ?? 0)
    x.protocol += Number(l.protocol ?? 0)
    x.valoare_protocol += Number(l.valoare_protocol ?? 0)
    x.intrari += Number(l.intrari ?? 0)
    m.set(k, x)
  }
  return [...m.values()].sort((a, b) => collator.compare(a.category_name, b.category_name) || collator.compare(a.product_name, b.product_name))
}

export const REPORTS: ReportDef[] = [
  {
    id: 'bar_general',
    title: 'Inventar general bar',
    description: 'Ultimul inventar general bar din perioada selectată, cu subtotaluri pe categorii.',
    filters: ['period', 'category', 'product'],
    async build(f) {
      const { data: s, error } = await supabase.from('bar_inventory_sessions').select('*').gte('inventory_date', f.from).lte('inventory_date', f.to).order('inventory_date', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      if (!s) throw new Error('Nu există niciun inventar general bar în perioada selectată.')
      let q = supabase.from('bar_inventory_items').select('*').eq('session_id', s.id)
      if (f.productId) q = q.eq('product_id', f.productId)
      if (f.category) q = q.eq('category_name', f.category)
      const { data, error: e2 } = await q
      if (e2) throw e2
      return {
        title: 'Inventar general bar', period: formatDate(s.inventory_date), subtitle: `Status: ${s.status}`, filename: `Inventar_general_bar_${s.inventory_date}`, groupBy: 'category_name',
        columns: [
          { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.', width: 8 },
          { key: 'stoc_initial', header: 'Stoc inițial', type: 'qty' }, { key: 'intrari', header: 'Intrări', type: 'qty' }, { key: 'iesiri', header: 'Ieșiri', type: 'qty' },
          { key: 'protocol', header: 'Protocol', type: 'qty' }, { key: 'stoc_final', header: 'Stoc final', type: 'qty' }, { key: 'sale_price', header: 'Preț unitar', type: 'money' },
          { key: 'valoare_vanduta', header: 'Valoare vândută', type: 'money', total: true }, { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money', total: true },
        ],
        rows: (data ?? []).map((i) => ({ ...i, unit: UNIT_LABELS[i.unit as UnitMeasure], category_name: cat(i.category_name) })).sort((a, b) => collator.compare(a.category_name, b.category_name) || collator.compare(a.product_name, b.product_name)),
      }
    },
  },
  {
    id: 'ture',
    title: 'Inventar pe ture',
    description: 'Lista turelor din perioadă, cu vânzări, protocol și semnalări.',
    filters: ['period', 'barman'],
    async build(f) {
      let q = supabase.from('bar_shifts').select('*, bar_shift_items(valoare_vanduta, valoare_protocol, intrari, cantitate_vanduta)').gte('start_date', f.from).lte('start_date', f.to).order('start_date')
      if (f.barman) q = q.eq('barman_name', f.barman)
      const { data, error } = await q
      if (error) throw error
      const rows = (data ?? []).map((s) => {
        const it = s.bar_shift_items as { valoare_vanduta: number | null; valoare_protocol: number | null; intrari: number; cantitate_vanduta: number | null }[]
        return {
          perioada: `${formatDate(s.start_date)} – ${formatDate(s.end_date)}`, barman_name: s.barman_name, status: s.status,
          vanzari: it.reduce((a, i) => a + Number(i.valoare_vanduta ?? 0), 0), protocol: it.reduce((a, i) => a + Number(i.valoare_protocol ?? 0), 0),
          intrari: it.filter((i) => Number(i.intrari) > 0).length, diferente: it.filter((i) => Number(i.cantitate_vanduta) < 0).length, observatii: s.notes ?? '',
        }
      })
      return {
        title: 'Inventar pe ture', period: period(f), filename: `Ture_${f.from}_${f.to}`,
        columns: [
          { key: 'perioada', header: 'Perioadă tură', width: 24 }, { key: 'barman_name', header: 'Barman', width: 20 }, { key: 'status', header: 'Status' },
          { key: 'vanzari', header: 'Total vânzări', type: 'money', total: true }, { key: 'protocol', header: 'Valoare protocol', type: 'money', total: true },
          { key: 'intrari', header: 'Produse cu intrări', type: 'number', total: true }, { key: 'diferente', header: 'Diferențe negative', type: 'number', total: true }, { key: 'observatii', header: 'Observații', width: 30 },
        ],
        rows,
      }
    },
  },
  {
    id: 'barman',
    title: 'Raport individual barman',
    description: 'Vânzările și protocolul unui barman în perioadă, agregate pe produse.',
    filters: ['period', 'barman', 'category', 'product'],
    async build(f) {
      if (!f.barman) throw new Error('Selectați barmanul.')
      const lines = await salesLines(f, 'bar_ture')
      const shifts = new Set(lines.map((l) => l.ref_id))
      const rows = aggregate(lines)
      return {
        title: `Raport barman – ${f.barman}`, period: period(f), filename: `Raport_barman_${f.barman}_${f.from}`, groupBy: 'category_name',
        summary: [{ label: 'Ture închise', value: String(shifts.size) }, { label: 'Total vânzări', value: formatMoney(rows.reduce((a, r) => a + r.valoare, 0)) }],
        columns: [
          { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' }, { key: 'intrari', header: 'Intrări', type: 'qty' },
          { key: 'cantitate', header: 'Cantitate vândută', type: 'qty' }, { key: 'valoare', header: 'Valoare vândută', type: 'money', total: true },
          { key: 'protocol', header: 'Protocol', type: 'qty' }, { key: 'valoare_protocol', header: 'Valoare protocol', type: 'money', total: true },
        ],
        rows,
      }
    },
  },
  {
    id: 'vanzari_lunare',
    title: 'Raport lunar vânzări bar',
    description: 'Vânzări pe produse și categorii, din sursa autoritară configurată.',
    filters: ['period', 'category', 'product', 'barman'],
    async build(f, { settings }) {
      const src = salesSource(settings)
      const rows = aggregate(await salesLines(f, src))
      return {
        title: 'Raport vânzări bar', period: period(f), subtitle: `Sursă: ${SRC[src]}`, filename: `Vanzari_bar_${f.from}_${f.to}`, groupBy: 'category_name',
        columns: [
          { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' },
          { key: 'cantitate', header: 'Cantitate vândută', type: 'qty', total: true }, { key: 'valoare', header: 'Valoare vândută', type: 'money', total: true },
          { key: 'valoare_protocol', header: 'Valoare protocol', type: 'money', total: true },
        ],
        rows,
      }
    },
  },
  {
    id: 'top',
    title: 'Top produse vândute',
    description: 'Primele 20 de produse după valoarea vânzărilor.',
    filters: ['period', 'category', 'barman'],
    async build(f, { settings }) {
      const src = salesSource(settings)
      const rows = aggregate(await salesLines(f, src)).sort((a, b) => b.valoare - a.valoare).slice(0, 20).map((r, i) => ({ ...r, loc: i + 1 }))
      return {
        title: 'Top produse vândute', period: period(f), subtitle: `Sursă: ${SRC[src]}`, filename: `Top_produse_${f.from}_${f.to}`,
        columns: [{ key: 'loc', header: 'Loc', type: 'number', width: 6 }, { key: 'product_name', header: 'Produs', width: 30 }, { key: 'category_name', header: 'Categorie', width: 22 }, { key: 'unit', header: 'U.M.' }, { key: 'cantitate', header: 'Cantitate', type: 'qty' }, { key: 'valoare', header: 'Valoare vândută', type: 'money', total: true }],
        rows,
      }
    },
  },
  {
    id: 'protocol',
    title: 'Raport protocol',
    description: 'Toate consumurile de protocol (fără venit), la cost de achiziție.',
    filters: ['period', 'category', 'product', 'barman'],
    async build(f, { settings }) {
      const src = salesSource(settings)
      const lines = (await salesLines(f, src)).filter((l) => Number(l.protocol) > 0)
      return {
        title: 'Raport protocol', period: period(f), subtitle: `Sursă: ${SRC[src]}`, filename: `Protocol_${f.from}_${f.to}`, groupBy: 'category_name',
        columns: [{ key: 'sale_date', header: 'Data', type: 'date' }, { key: 'barman_name', header: 'Barman' }, { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' }, { key: 'protocol', header: 'Cantitate protocol', type: 'qty' }, { key: 'valoare_protocol', header: 'Valoare protocol', type: 'money', total: true }],
        rows: lines.map((l) => ({ ...l, unit: UNIT_LABELS[l.unit], category_name: cat(l.category_name) })).sort((a, b) => collator.compare(a.category_name, b.category_name)),
      }
    },
  },
  {
    id: 'diferente',
    title: 'Raport diferențe de stoc',
    description: 'Vânzări negative pe ture, stocuri finale negative și corecții ale stocului de început.',
    filters: ['period', 'barman', 'category'],
    async build(f) {
      let sq = supabase.from('bar_shift_items').select('*, bar_shifts!inner(start_date, end_date, barman_name, status)').gte('bar_shifts.start_date', f.from).lte('bar_shifts.start_date', f.to)
      if (f.barman) sq = sq.eq('bar_shifts.barman_name', f.barman)
      if (f.category) sq = sq.eq('category_name', f.category)
      const { data: si, error } = await sq
      if (error) throw error
      let bq = supabase.from('bar_inventory_items').select('*, bar_inventory_sessions!inner(inventory_date)').gte('bar_inventory_sessions.inventory_date', f.from).lte('bar_inventory_sessions.inventory_date', f.to).lt('stoc_final', 0)
      if (f.category) bq = bq.eq('category_name', f.category)
      const { data: bi, error: e2 } = await bq
      if (e2) throw e2
      const rows: Record<string, unknown>[] = []
      for (const i of si ?? []) {
        const s = i.bar_shifts as { start_date: string; end_date: string; barman_name: string }
        if (Number(i.cantitate_vanduta) < 0) rows.push({ tip: 'Vânzare negativă (tură)', data: s.end_date, barman: s.barman_name, product_name: i.product_name, category_name: cat(i.category_name), unit: UNIT_LABELS[i.unit as UnitMeasure], diferenta: i.cantitate_vanduta })
        if (Number(i.stoc_initial) !== Number(i.stoc_initial_original)) rows.push({ tip: 'Corecție stoc început', data: s.start_date, barman: s.barman_name, product_name: i.product_name, category_name: cat(i.category_name), unit: UNIT_LABELS[i.unit as UnitMeasure], diferenta: Number(i.stoc_initial) - Number(i.stoc_initial_original) })
      }
      for (const i of bi ?? []) rows.push({ tip: 'Stoc final negativ (general)', data: (i.bar_inventory_sessions as { inventory_date: string }).inventory_date, barman: '', product_name: i.product_name, category_name: cat(i.category_name), unit: UNIT_LABELS[i.unit as UnitMeasure], diferenta: i.stoc_final })
      return {
        title: 'Raport diferențe de stoc', period: period(f), filename: `Diferente_stoc_${f.from}_${f.to}`, groupBy: 'category_name',
        columns: [{ key: 'data', header: 'Data', type: 'date' }, { key: 'tip', header: 'Tip', width: 26 }, { key: 'barman', header: 'Barman' }, { key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' }, { key: 'diferenta', header: 'Diferență', type: 'qty' }],
        rows: rows.sort((a, b) => collator.compare(String(a.category_name), String(b.category_name))),
      }
    },
  },
  {
    id: 'stoc_minim',
    title: 'Produse sub stoc minim',
    description: 'Din sursa autoritară a stocului bar și din ultimul inventar de bucătărie.',
    filters: ['department'],
    async build(f) {
      const s = await rpc<{ low_stock: { items: { product_name: string; unit: UnitMeasure; qty: number; min_stock: number; dept: string }[] } }>('dashboard_summary')
      const rows = s.low_stock.items.filter((i) => f.department === 'all' || i.dept === f.department).map((i) => ({ ...i, dept: i.dept === 'bar' ? 'Bar' : 'Bucătărie', unit: UNIT_LABELS[i.unit], lipsa: Number(i.min_stock) - Number(i.qty) }))
      return {
        title: 'Produse sub stoc minim', period: formatDate(new Date().toISOString()), filename: 'Produse_sub_stoc_minim', groupBy: 'dept',
        columns: [{ key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' }, { key: 'qty', header: 'Stoc actual', type: 'qty' }, { key: 'min_stock', header: 'Stoc minim', type: 'qty' }, { key: 'lipsa', header: 'Necesar până la minim', type: 'qty' }],
        rows,
      }
    },
  },
  {
    id: 'bucatarie',
    title: 'Inventar lunar bucătărie',
    description: 'Ultimul inventar de bucătărie din perioadă, cu subtotaluri pe categorii.',
    filters: ['period', 'category', 'product'],
    async build(f) {
      const { data: s, error } = await supabase.from('kitchen_inventory_sessions').select('*').gte('inventory_date', f.from).lte('inventory_date', f.to).order('inventory_date', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      if (!s) throw new Error('Nu există niciun inventar de bucătărie în perioada selectată.')
      let q = supabase.from('kitchen_inventory_items').select('*').eq('session_id', s.id)
      if (f.productId) q = q.eq('product_id', f.productId)
      if (f.category) q = q.eq('category_name', f.category)
      const { data, error: e2 } = await q
      if (e2) throw e2
      return {
        title: 'Inventar lunar bucătărie', period: formatDate(s.inventory_date), subtitle: `Status: ${s.status}`, filename: `Inventar_bucatarie_${s.inventory_date}`, groupBy: 'category_name',
        columns: [{ key: 'product_name', header: 'Produs', width: 30 }, { key: 'unit', header: 'U.M.' }, { key: 'stoc_faptic', header: 'Stoc faptic', type: 'qty' }, { key: 'purchase_price', header: 'Preț achiziție / ambalaj', type: 'money' }, { key: 'package_qty', header: 'Ambalaj', type: 'qty' }, { key: 'valoare_stoc', header: 'Valoare stoc', type: 'money', total: true }, { key: 'notes', header: 'Observații' }],
        rows: (data ?? []).map((i) => ({ ...i, unit: UNIT_LABELS[i.unit as UnitMeasure], category_name: cat(i.category_name) })).sort((a, b) => collator.compare(a.category_name, b.category_name) || collator.compare(a.product_name, b.product_name)),
      }
    },
  },
  {
    id: 'comparatie_bucatarie',
    title: 'Comparație inventare bucătărie',
    description: 'Ultimele două inventare finalizate din perioadă, pe produse.',
    filters: ['period', 'category'],
    async build(f) {
      const { data: ss, error } = await supabase.from('kitchen_inventory_sessions').select('id, inventory_date').eq('status', 'finalizat').gte('inventory_date', f.from).lte('inventory_date', f.to).order('inventory_date', { ascending: false }).limit(2)
      if (error) throw error
      if (!ss || ss.length < 2) throw new Error('Sunt necesare cel puțin două inventare finalizate în perioada selectată.')
      const rows = await rpc<Record<string, unknown>[]>('kitchen_comparison', { p_current: ss[0].id, p_previous: ss[1].id })
      return {
        title: 'Comparație inventare bucătărie', period: `${formatDate(ss[0].inventory_date)} față de ${formatDate(ss[1].inventory_date)}`, filename: `Comparatie_bucatarie_${ss[0].inventory_date}`, groupBy: 'category_name',
        columns: [{ key: 'product_name', header: 'Produs', width: 30 }, { key: 'qty_previous', header: 'Cantitate anterioară', type: 'qty' }, { key: 'qty_current', header: 'Cantitate curentă', type: 'qty' }, { key: 'value_previous', header: 'Valoare anterioară', type: 'money', total: true }, { key: 'value_current', header: 'Valoare curentă', type: 'money', total: true }, { key: 'value_diff', header: 'Diferență', type: 'money', total: true }, { key: 'pct_change', header: 'Variație %', type: 'percent' }],
        rows: rows.filter((r) => !f.category || r.category_name === f.category).map((r) => ({ ...r, category_name: cat(r.category_name as string | null) })),
      }
    },
  },
  {
    id: 'valoare_restaurant',
    title: 'Valoare totală stoc restaurant',
    description: 'Bar (o singură sursă autoritară, fără dublă numărare) + bucătărie, pe categorii.',
    filters: [],
    async build() {
      const s = await rpc<{ bar_stock_ref: { source: string; id: string; label: string; date: string } | null; kitchen_stock_ref: { id: string; label: string; date: string } | null }>('dashboard_summary')
      const rows: Record<string, unknown>[] = []
      if (s.bar_stock_ref) {
        const isShift = s.bar_stock_ref.source === 'bar_ture'
        const { data, error } = isShift
          ? await supabase.from('bar_shift_items').select('category_name, valoare_stoc_final').eq('shift_id', s.bar_stock_ref.id)
          : await supabase.from('bar_inventory_items').select('category_name, valoare_stoc').eq('session_id', s.bar_stock_ref.id)
        if (error) throw error
        const m = new Map<string, number>()
        for (const r of (data ?? []) as Record<string, unknown>[]) m.set(cat(r.category_name as string | null), (m.get(cat(r.category_name as string | null)) ?? 0) + Number(r.valoare_stoc_final ?? r.valoare_stoc ?? 0))
        for (const [c, v] of m) rows.push({ dept: `Bar – ${s.bar_stock_ref.label} (${formatDate(s.bar_stock_ref.date)})`, category: c, value: v })
      }
      if (s.kitchen_stock_ref) {
        const { data, error } = await supabase.from('kitchen_inventory_items').select('category_name, valoare_stoc').eq('session_id', s.kitchen_stock_ref.id)
        if (error) throw error
        const m = new Map<string, number>()
        for (const r of data ?? []) m.set(cat(r.category_name), (m.get(cat(r.category_name)) ?? 0) + Number(r.valoare_stoc ?? 0))
        for (const [c, v] of m) rows.push({ dept: `Bucătărie – ${s.kitchen_stock_ref.label} (${formatDate(s.kitchen_stock_ref.date)})`, category: c, value: v })
      }
      return {
        title: 'Valoare totală stoc restaurant', period: formatDate(new Date().toISOString()), filename: 'Valoare_stoc_restaurant', groupBy: 'dept',
        columns: [{ key: 'category', header: 'Categorie', width: 34 }, { key: 'value', header: 'Valoare stoc (cost)', type: 'money', total: true }],
        rows,
      }
    },
  },
  {
    id: 'preturi',
    title: 'Istoric modificări prețuri',
    description: 'Toate modificările prețurilor de achiziție și vânzare din perioadă.',
    filters: ['period', 'product', 'department'],
    async build(f, { products }) {
      let q = supabase.from('price_history').select('*').gte('valid_from', `${f.from}T00:00:00`).lte('valid_from', `${f.to}T23:59:59`).order('valid_from')
      if (f.productId) q = q.eq('product_id', f.productId)
      const { data, error } = await q
      if (error) throw error
      const byId = new Map(products.map((p) => [p.id, p]))
      const rows = (data ?? [])
        .filter((h) => f.department === 'all' || [f.department, 'ambele'].includes(byId.get(h.product_id)?.department ?? ''))
        .map((h) => ({ ...h, product_name: byId.get(h.product_id)?.name ?? '—', code: byId.get(h.product_id)?.code ?? '' }))
      return {
        title: 'Istoric modificări prețuri', period: period(f), filename: `Istoric_preturi_${f.from}_${f.to}`,
        columns: [{ key: 'valid_from', header: 'Data', type: 'datetime' }, { key: 'code', header: 'Cod' }, { key: 'product_name', header: 'Produs', width: 30 }, { key: 'old_purchase_price', header: 'Preț achiziție vechi', type: 'money' }, { key: 'purchase_price', header: 'Preț achiziție nou', type: 'money' }, { key: 'old_sale_price', header: 'Preț vânzare vechi', type: 'money' }, { key: 'sale_price', header: 'Preț vânzare nou', type: 'money' }, { key: 'package_qty', header: 'Ambalaj', type: 'qty' }, { key: 'portion_qty', header: 'Porție', type: 'qty' }],
        rows,
      }
    },
  },
]
