import type { Worksheet } from 'exceljs'
import { formatDateTime } from '../format'
import { downloadBlob, groupRows, safeFilename, totalsFor, type ReportColumn, type ReportDoc } from './model'

const GREEN = 'FF2F5D46'
const LIGHT = 'FFEFEBE3'

function numFmt(c: ReportColumn) {
  switch (c.type) {
    case 'money':
      return '#,##0.00 "lei"'
    case 'qty':
      return '#,##0.###'
    case 'number':
      return '#,##0.##'
    case 'percent':
      return '0.0"%"'
    default:
      return undefined
  }
}

function cellValue(c: ReportColumn, v: unknown) {
  if (v === null || v === undefined || v === '') return null
  if (c.type === 'money' || c.type === 'qty' || c.type === 'number' || c.type === 'percent') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  if (c.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-')
    return `${d}.${m}.${y}`
  }
  if (c.type === 'datetime') return formatDateTime(String(v))
  return String(v)
}

/** Construiește foaia de calcul cu antet Nord Bistro, subtotaluri pe categorii și total general. */
export function fillSheet(ws: Worksheet, doc: ReportDoc) {
  const cols = doc.columns
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width ?? (c.type === 'text' || !c.type ? 28 : 14) }))
  const brand = ws.addRow(['Nord Bistro'])
  brand.font = { bold: true, size: 16, color: { argb: GREEN } }
  ws.addRow([doc.title]).font = { bold: true, size: 13 }
  if (doc.period) ws.addRow([`Perioadă: ${doc.period}`])
  if (doc.subtitle) ws.addRow([doc.subtitle])
  ws.addRow([`Generat la: ${formatDateTime(new Date())}`]).font = { italic: true, color: { argb: 'FF6B716C' } }
  for (const s of doc.summary ?? []) ws.addRow([`${s.label}: ${s.value}`])
  ws.addRow([])
  const header = ws.addRow(cols.map((c) => c.header))
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }
    cell.alignment = { vertical: 'middle', wrapText: true }
  })
  ws.views = [{ state: 'frozen', ySplit: header.number }]
  const hasTotals = cols.some((c) => c.total)
  const label = (text: string) => {
    const r: (string | number | null)[] = cols.map(() => null)
    const idx = cols.findIndex((c) => !c.total && (c.type === 'text' || !c.type))
    r[Math.max(0, idx)] = text
    return r
  }
  for (const g of groupRows(doc)) {
    if (g.group !== null) {
      const gr = ws.addRow(label(g.group))
      gr.font = { bold: true }
      gr.eachCell({ includeEmpty: true }, (cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } }))
    }
    for (const r of g.rows) {
      const row = ws.addRow(cols.map((c) => cellValue(c, r[c.key])))
      cols.forEach((c, i) => {
        const f = numFmt(c)
        if (f) row.getCell(i + 1).numFmt = f
      })
    }
    if (g.group !== null && hasTotals) {
      const t = totalsFor(cols, g.rows)
      const vals = label(`Subtotal ${g.group}`)
      cols.forEach((c, i) => c.total && (vals[i] = t[c.key]))
      const sr = ws.addRow(vals)
      sr.font = { bold: true, italic: true }
      cols.forEach((c, i) => {
        const f = numFmt(c)
        if (f) sr.getCell(i + 1).numFmt = f
      })
    }
  }
  if (hasTotals) {
    const t = totalsFor(cols, doc.rows)
    const vals = label('TOTAL GENERAL')
    cols.forEach((c, i) => c.total && (vals[i] = t[c.key]))
    const tr = ws.addRow(vals)
    tr.font = { bold: true }
    tr.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: { style: 'medium', color: { argb: GREEN } } }
    })
    cols.forEach((c, i) => {
      const f = numFmt(c)
      if (f) tr.getCell(i + 1).numFmt = f
    })
  }
  ws.pageSetup = { orientation: doc.landscape === false ? 'portrait' : 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 }
}

export async function buildWorkbook(docs: ReportDoc[]) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Nord Bistro – Gestiune Stocuri'
  wb.created = new Date()
  const used = new Set<string>()
  for (const d of docs) {
    let name = d.title.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31).trim() || 'Raport'
    let i = 2
    while (used.has(name)) name = `${name.slice(0, 28)} ${i++}`
    used.add(name)
    fillSheet(wb.addWorksheet(name), d)
  }
  return wb
}

export async function exportXlsx(doc: ReportDoc | ReportDoc[], filename?: string) {
  const docs = Array.isArray(doc) ? doc : [doc]
  const wb = await buildWorkbook(docs)
  const buf = await wb.xlsx.writeBuffer()
  downloadBlob(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    safeFilename(`${filename ?? docs[0].filename}.xlsx`),
  )
}
