import { normalizeName, parseDecimal } from './format'
import type { Category, Product, UnitMeasure } from './types'
import { downloadBlob } from './export/model'

export type ImportKind = 'produse' | 'inventar_bar' | 'inventar_bucatarie' | 'intrari' | 'stoc_initial'

export interface TemplateColumn {
  key: string
  header: string
  aliases: string[]
  required?: boolean
  numeric?: boolean
  width?: number
  note?: string
}

const C = {
  code: { key: 'code', header: 'Cod produs', aliases: ['cod', 'cod produs', 'code'], width: 14 },
  name: { key: 'name', header: 'Denumire produs', aliases: ['denumire', 'denumire produs', 'produs', 'nume produs', 'nume'], required: true, width: 34 },
} satisfies Record<string, TemplateColumn>

export const TEMPLATES: Record<ImportKind, { title: string; description: string; columns: TemplateColumn[] }> = {
  produse: {
    title: 'Nomenclator produse',
    description: 'Lista de produse (bar și bucătărie). Produsele existente nu sunt suprascrise decât dacă alegeți explicit „Actualizează”.',
    columns: [
      C.code,
      C.name,
      { key: 'category', header: 'Categorie', aliases: ['categorie', 'categoria'], required: true, width: 26 },
      { key: 'department', header: 'Departament', aliases: ['departament', 'dept'], required: true, width: 14, note: 'Bar / Bucătărie / Ambele' },
      { key: 'unit', header: 'U.M.', aliases: ['um', 'u.m.', 'unitate', 'unitate de masura', 'u.m'], required: true, width: 10, note: 'Bucată, Sticlă, ML, Litru, KG, Gram, Porție' },
      { key: 'purchase_unit', header: 'U.M. achiziție', aliases: ['um achizitie', 'u.m. achizitie', 'unitate achizitie'], width: 14 },
      { key: 'supplier', header: 'Furnizor', aliases: ['furnizor'], width: 22 },
      { key: 'purchase_price', header: 'Preț achiziție', aliases: ['pret achizitie', 'pret de achizitie', 'cost'], numeric: true, width: 14, note: 'per ambalaj' },
      { key: 'package_qty', header: 'Volum ambalaj', aliases: ['volum ambalaj', 'cantitate ambalaj', 'ambalaj'], numeric: true, width: 14, note: 'în U.M. produsului (ex. 700 ML)' },
      { key: 'sale_price', header: 'Preț vânzare', aliases: ['pret vanzare', 'pret de vanzare', 'pret portie'], numeric: true, width: 14, note: 'per porție' },
      { key: 'portion_qty', header: 'Cantitate porție', aliases: ['cantitate portie', 'portie'], numeric: true, width: 14, note: 'ex. 50 ML' },
      { key: 'min_stock', header: 'Stoc minim', aliases: ['stoc minim', 'minim'], numeric: true, width: 12 },
    ],
  },
  inventar_bar: {
    title: 'Inventar Bar',
    description: 'Cantități pentru un inventar general de bar (stoc inițial, intrări, ieșiri, protocol).',
    columns: [
      C.code,
      C.name,
      { key: 'stoc_initial', header: 'Stoc inițial', aliases: ['stoc initial'], numeric: true },
      { key: 'intrari', header: 'Intrări', aliases: ['intrari'], numeric: true },
      { key: 'iesiri', header: 'Ieșiri', aliases: ['iesiri'], numeric: true },
      { key: 'protocol', header: 'Protocol', aliases: ['protocol'], numeric: true },
    ],
  },
  inventar_bucatarie: {
    title: 'Inventar Bucătărie',
    description: 'Stocuri faptice pentru inventarul lunar de bucătărie. Prețul unitar este opțional.',
    columns: [
      C.code,
      C.name,
      { key: 'stoc_faptic', header: 'Stoc faptic', aliases: ['stoc faptic', 'cantitate', 'stoc'], numeric: true },
      { key: 'purchase_price', header: 'Preț unitar', aliases: ['pret unitar', 'pret achizitie', 'pret'], numeric: true },
    ],
  },
  intrari: {
    title: 'Intrări stoc',
    description: 'Cantități intrate (recepții). Se adaugă la intrările existente din inventarul / tura selectată.',
    columns: [C.code, C.name, { key: 'intrari', header: 'Cantitate intrare', aliases: ['cantitate intrare', 'intrari', 'cantitate'], numeric: true, required: true }],
  },
  stoc_initial: {
    title: 'Stoc inițial',
    description: 'Stocul inițial pentru un inventar general de bar.',
    columns: [C.code, C.name, { key: 'stoc_initial', header: 'Stoc inițial', aliases: ['stoc initial', 'stoc'], numeric: true, required: true }],
  },
}

export interface ParsedSheet {
  headers: string[]
  mapping: Record<string, number>
  rows: { rowNumber: number; values: Record<string, string> }[]
  missingRequired: string[]
}

export function mapHeaders(headers: string[], cols: TemplateColumn[]) {
  const mapping: Record<string, number> = {}
  headers.forEach((h, i) => {
    const n = normalizeName(h).replace(/[()*]/g, '').trim()
    const col = cols.find((c) => c.aliases.some((a) => normalizeName(a) === n) || normalizeName(c.header) === n)
    if (col && mapping[col.key] === undefined) mapping[col.key] = i
  })
  return mapping
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') {
    const o = v as { result?: unknown; text?: string; richText?: { text: string }[] }
    if (o.result !== undefined) return cellText(o.result)
    if (o.richText) return o.richText.map((t) => t.text).join('')
    if (o.text !== undefined) return String(o.text)
    if (v instanceof Date) return v.toISOString().slice(0, 10)
  }
  return String(v).trim()
}

/** Citește prima foaie a unui fișier XLSX și identifică automat rândul de antet. */
export async function parseWorkbook(file: ArrayBuffer, kind: ImportKind): Promise<ParsedSheet> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(file)
  const ws = wb.worksheets.find((w) => w.state !== 'hidden' && w.name !== 'Instrucțiuni') ?? wb.worksheets[0]
  if (!ws) throw new Error('Fișierul nu conține nicio foaie de calcul.')
  const cols = TEMPLATES[kind].columns
  let headerRow = -1
  let headers: string[] = []
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (headerRow !== -1 || n > 20) return
    const vals = (row.values as unknown[]).slice(1).map(cellText)
    const m = mapHeaders(vals, cols)
    if (m.name !== undefined || m.code !== undefined) {
      headerRow = n
      headers = vals
    }
  })
  if (headerRow === -1) throw new Error('Nu a fost găsit rândul de antet (coloana „Denumire produs” sau „Cod produs”). Folosiți șablonul descărcat din aplicație.')
  const mapping = mapHeaders(headers, cols)
  const missingRequired = cols.filter((c) => c.required && mapping[c.key] === undefined && !(c.key === 'name' && mapping.code !== undefined)).map((c) => c.header)
  const rows: ParsedSheet['rows'] = []
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n <= headerRow) return
    const vals = (row.values as unknown[]).slice(1).map(cellText)
    if (vals.every((v) => v === '')) return
    const values: Record<string, string> = {}
    for (const [k, idx] of Object.entries(mapping)) values[k] = vals[idx] ?? ''
    rows.push({ rowNumber: n, values })
  })
  return { headers, mapping, rows, missingRequired }
}

export type RowStatus = 'nou' | 'existent' | 'actualizare' | 'eroare'

export interface ValidatedRow {
  rowNumber: number
  values: Record<string, string>
  status: RowStatus
  errors: string[]
  warnings: string[]
  productName?: string
  payload: Record<string, string | number | null>
}

const UNIT_ALIASES: Record<string, UnitMeasure> = {
  buc: 'BUC', 'buc.': 'BUC', bucata: 'BUC', bucati: 'BUC', bc: 'BUC',
  sticla: 'STICLA', sticle: 'STICLA', st: 'STICLA',
  ml: 'ML', mililitri: 'ML', mililitru: 'ML',
  l: 'L', litru: 'L', litri: 'L', lt: 'L',
  kg: 'KG', kilogram: 'KG', kilograme: 'KG',
  g: 'G', gr: 'G', gram: 'G', grame: 'G',
  portie: 'PORTIE', portii: 'PORTIE',
}

export function parseUnit(s: string): UnitMeasure | null {
  return UNIT_ALIASES[normalizeName(s)] ?? null
}

export function parseDepartment(s: string): 'bar' | 'bucatarie' | 'ambele' | null {
  const n = normalizeName(s)
  if (n === 'bar') return 'bar'
  if (n === 'bucatarie') return 'bucatarie'
  if (['ambele', 'bar si bucatarie', 'bar/bucatarie'].includes(n)) return 'ambele'
  return null
}

function numField(v: string, label: string, errors: string[], opts: { positive?: boolean } = {}): number | null {
  const n = parseDecimal(v)
  if (n === null) return null
  if (Number.isNaN(n)) {
    errors.push(`${label}: valoare numerică invalidă „${v}”`)
    return null
  }
  if (n < 0) errors.push(`${label}: valoarea nu poate fi negativă`)
  if (opts.positive && n === 0) errors.push(`${label}: trebuie să fie mai mare decât zero`)
  return n
}

/** Validarea nomenclatorului înainte de import (rezultatul este afișat în previzualizare). */
export function validateProductRows(rows: ParsedSheet['rows'], products: Product[], categories: Category[], mode: 'skip' | 'update'): ValidatedRow[] {
  const byName = new Map(products.map((p) => [normalizeName(p.name), p]))
  const byCode = new Map(products.map((p) => [p.code.toUpperCase(), p]))
  const seenNames = new Map<string, number>()
  const seenCodes = new Map<string, number>()
  return rows.map(({ rowNumber, values }) => {
    const errors: string[] = []
    const warnings: string[] = []
    const name = values.name?.trim() ?? ''
    const code = values.code?.trim().toUpperCase() ?? ''
    if (!name) errors.push('Denumirea produsului este obligatorie')
    const nn = normalizeName(name)
    if (nn && seenNames.has(nn)) errors.push(`Duplicat în fișier (rândul ${seenNames.get(nn)})`)
    if (code && seenCodes.has(code)) errors.push(`Cod duplicat în fișier (rândul ${seenCodes.get(code)})`)
    if (nn) seenNames.set(nn, rowNumber)
    if (code) seenCodes.set(code, rowNumber)
    const dept = parseDepartment(values.department ?? '')
    if (!dept) errors.push(`Departament invalid „${values.department ?? ''}” (Bar / Bucătărie / Ambele)`)
    const unit = parseUnit(values.unit ?? '')
    if (!unit) errors.push(`U.M. invalidă „${values.unit ?? ''}”`)
    if (values.purchase_unit && !parseUnit(values.purchase_unit)) errors.push(`U.M. achiziție invalidă „${values.purchase_unit}”`)
    if (!values.category?.trim()) errors.push('Categoria este obligatorie')
    else if (dept) {
      const scope = dept === 'bucatarie' ? 'bucatarie' : 'bar'
      const exists = categories.some((c) => normalizeName(c.name) === normalizeName(values.category) && (c.scope === scope || dept === 'ambele'))
      if (!exists) warnings.push(`Categoria „${values.category}” nu există și va fi creată`)
    }
    numField(values.purchase_price ?? '', 'Preț achiziție', errors)
    numField(values.sale_price ?? '', 'Preț vânzare', errors)
    numField(values.package_qty ?? '', 'Volum ambalaj', errors, { positive: true })
    numField(values.portion_qty ?? '', 'Cantitate porție', errors, { positive: true })
    numField(values.min_stock ?? '', 'Stoc minim', errors)
    const existing = (code && byCode.get(code)) || byName.get(nn)
    let status: RowStatus = errors.length ? 'eroare' : existing ? (mode === 'update' ? 'actualizare' : 'existent') : 'nou'
    if (existing && !errors.length && mode === 'skip') warnings.push('Produsul există deja – va fi ignorat (nu se suprascrie)')
    if (existing && code && existing.code.toUpperCase() !== code && byName.get(nn)) warnings.push(`Produsul există cu alt cod (${existing.code})`)
    if (errors.length) status = 'eroare'
    return { rowNumber, values, status, errors, warnings, productName: name, payload: { ...values, code: code || null } }
  })
}

/** Validarea cantităților (inventar bar / bucătărie / intrări / stoc inițial). */
export function validateQuantityRows(rows: ParsedSheet['rows'], kind: ImportKind, products: Product[]): ValidatedRow[] {
  const cols = TEMPLATES[kind].columns.filter((c) => c.numeric)
  const byName = new Map(products.map((p) => [normalizeName(p.name), p]))
  const byCode = new Map(products.map((p) => [p.code.toUpperCase(), p]))
  const seen = new Map<string, number>()
  return rows.map(({ rowNumber, values }) => {
    const errors: string[] = []
    const warnings: string[] = []
    const code = values.code?.trim().toUpperCase() ?? ''
    const p = (code && byCode.get(code)) || byName.get(normalizeName(values.name))
    if (!p) errors.push(`Produsul „${values.name || values.code}” nu există în nomenclator`)
    else {
      if (seen.has(p.id)) errors.push(`Produs duplicat în fișier (rândul ${seen.get(p.id)})`)
      seen.set(p.id, rowNumber)
      if (p.archived_at) warnings.push('Produsul este arhivat')
    }
    const payload: Record<string, string | number | null> = { code: p?.code ?? (code || null), name: p?.name ?? values.name }
    let any = false
    for (const c of cols) {
      const raw = values[c.key] ?? ''
      const n = numField(raw, c.header, errors)
      if (c.required && n === null && !errors.length) errors.push(`${c.header}: valoare lipsă`)
      if (n !== null) {
        payload[c.key] = n
        any = true
      }
    }
    if (!any && !errors.length) warnings.push('Nicio cantitate completată – rândul nu modifică nimic')
    return { rowNumber, values, status: errors.length ? 'eroare' : 'actualizare', errors, warnings, productName: p?.name ?? values.name, payload }
  })
}

export async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Descarcă șablonul Excel (cu foaie de instrucțiuni; pentru inventare, pre-completat cu produsele active). */
export async function downloadTemplate(kind: ImportKind, products: Product[] = [], categoryName?: (id: string) => string) {
  const ExcelJS = (await import('exceljs')).default
  const t = TEMPLATES[kind]
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(t.title.slice(0, 31))
  ws.columns = t.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16 }))
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  ws.getRow(1).eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5D46' } }))
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  const dept = kind === 'inventar_bucatarie' ? ['bucatarie', 'ambele'] : kind === 'produse' ? null : ['bar', 'ambele']
  if (kind === 'produse') {
    for (const p of products.filter((x) => !x.archived_at)) {
      ws.addRow({
        code: p.code, name: p.name, category: categoryName?.(p.category_id) ?? '', department: p.department === 'bucatarie' ? 'Bucătărie' : p.department === 'bar' ? 'Bar' : 'Ambele',
        unit: p.unit, purchase_unit: p.purchase_unit ?? '', purchase_price: p.purchase_price, package_qty: p.package_qty, sale_price: p.sale_price, portion_qty: p.portion_qty, min_stock: p.min_stock,
      })
    }
  } else if (dept) {
    for (const p of products.filter((x) => !x.archived_at && x.active && dept.includes(x.department))) ws.addRow({ code: p.code, name: p.name })
  }
  const info = wb.addWorksheet('Instrucțiuni')
  info.columns = [{ width: 28 }, { width: 90 }]
  info.addRow(['Nord Bistro – șablon import', t.title]).font = { bold: true }
  info.addRow(['Descriere', t.description])
  info.addRow(['Zecimale', 'Folosiți virgula ca separator zecimal (ex. 12,5). Lăsați celula goală dacă valoarea nu se modifică; 0 înseamnă stoc zero.'])
  info.addRow(['Identificare produs', 'Produsele sunt identificate după Cod produs, apoi după Denumire (fără diferențe de majuscule/diacritice).'])
  for (const c of t.columns) info.addRow([c.header, `${c.required ? 'Obligatoriu. ' : ''}${c.note ?? ''}`])
  const buf = await wb.xlsx.writeBuffer()
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Sablon_${t.title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_')}.xlsx`)
}
