import type { jsPDF as JsPDF } from 'jspdf'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '../format'
import { downloadBlob, groupRows, safeFilename, totalsFor, type ReportColumn, type ReportDoc } from './model'

let fontCache: { regular: string; bold: string } | null = null

async function loadFont(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Fontul pentru PDF nu a putut fi încărcat.')
  const buf = new Uint8Array(await res.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Font TTF cu diacritice românești (ă, â, î, ș, ț) – fonturile standard PDF nu le conțin. */
async function registerFonts(doc: JsPDF) {
  if (!fontCache) {
    const [regular, bold] = await Promise.all([loadFont('/fonts/LiberationSans-Regular.ttf'), loadFont('/fonts/LiberationSans-Bold.ttf')])
    fontCache = { regular, bold }
  }
  doc.addFileToVFS('LiberationSans-Regular.ttf', fontCache.regular)
  doc.addFont('LiberationSans-Regular.ttf', 'Liberation', 'normal')
  doc.addFileToVFS('LiberationSans-Bold.ttf', fontCache.bold)
  doc.addFont('LiberationSans-Bold.ttf', 'Liberation', 'bold')
  doc.setFont('Liberation', 'normal')
}

export function formatCell(c: ReportColumn, v: unknown): string {
  if (v === null || v === undefined || v === '') return ''
  switch (c.type) {
    case 'money':
      return formatMoney(Number(v))
    case 'qty':
      return formatNumber(Number(v), 3)
    case 'number':
      return formatNumber(Number(v), 2)
    case 'percent':
      return formatPercent(Number(v))
    case 'date':
      return formatDate(String(v))
    case 'datetime':
      return formatDateTime(String(v))
    default:
      return String(v)
  }
}

export async function buildPdf(rep: ReportDoc): Promise<JsPDF> {
  const { jsPDF } = await import('jspdf')
  const autoTable = (await import('jspdf-autotable')).default
  const doc = new jsPDF({ orientation: rep.landscape === false ? 'portrait' : 'landscape', unit: 'mm', format: 'a4' })
  await registerFonts(doc)
  const pageW = doc.internal.pageSize.getWidth()
  doc.setFont('Liberation', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(47, 93, 70)
  doc.text('Nord Bistro', 14, 15)
  doc.setTextColor(29, 35, 32)
  doc.setFontSize(13)
  doc.text(rep.title, 14, 22)
  doc.setFont('Liberation', 'normal')
  doc.setFontSize(9)
  let y = 28
  if (rep.period) {
    doc.text(`Perioadă: ${rep.period}`, 14, y)
    y += 5
  }
  if (rep.subtitle) {
    doc.text(rep.subtitle, 14, y)
    y += 5
  }
  doc.setTextColor(107, 113, 108)
  doc.text(`Generat la: ${formatDateTime(new Date())}`, 14, y)
  doc.setTextColor(29, 35, 32)
  y += 5
  for (const s of rep.summary ?? []) {
    doc.text(`${s.label}: ${s.value}`, 14, y)
    y += 5
  }

  const cols = rep.columns
  const hasTotals = cols.some((c) => c.total)
  const labelIdx = Math.max(0, cols.findIndex((c) => !c.total && (c.type === 'text' || !c.type)))
  type Cell = string | { content: string; colSpan?: number; styles?: Record<string, unknown> }
  const body: Cell[][] = []
  const isNum = (c: ReportColumn) => !!c.type && c.type !== 'text' && c.type !== 'date' && c.type !== 'datetime'
  const lineRow = (text: string, totals: Record<string, number> | null, style: Record<string, unknown>) =>
    cols.map((c, i) => ({
      content: i === labelIdx ? text : totals && c.total ? formatCell(c, totals[c.key]) : '',
      styles: { ...style, halign: (i !== labelIdx && isNum(c) ? 'right' : 'left') as 'right' | 'left' },
    }))

  for (const g of groupRows(rep)) {
    if (g.group !== null) body.push(lineRow(g.group, null, { fontStyle: 'bold', fillColor: [239, 235, 227] }))
    for (const r of g.rows) body.push(cols.map((c) => formatCell(c, r[c.key])))
    if (g.group !== null && hasTotals) body.push(lineRow(`Subtotal ${g.group}`, totalsFor(cols, g.rows), { fontStyle: 'bold', textColor: [60, 60, 60] }))
  }
  const foot = hasTotals ? [lineRow('TOTAL GENERAL', totalsFor(cols, rep.rows), { fontStyle: 'bold' })] : undefined

  autoTable(doc, {
    startY: y + 2,
    head: [cols.map((c) => c.header)],
    body,
    foot,
    showFoot: 'lastPage',
    styles: { font: 'Liberation', fontSize: 8, cellPadding: 1.5, overflow: 'linebreak' },
    headStyles: { font: 'Liberation', fontStyle: 'bold', fillColor: [47, 93, 70], textColor: 255 },
    footStyles: { font: 'Liberation', fontStyle: 'bold', fillColor: [229, 238, 232], textColor: [29, 35, 32] },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: isNum(c) ? 'right' : 'left' }])),
    margin: { left: 14, right: 14, bottom: 14 },
    didDrawPage: () => {
      const pageCount = doc.getNumberOfPages()
      const cur = doc.getCurrentPageInfo().pageNumber
      doc.setFont('Liberation', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(107, 113, 108)
      doc.text(`Nord Bistro – ${rep.title}`, 14, doc.internal.pageSize.getHeight() - 7)
      doc.text(`Pagina ${cur} din ${pageCount}`, pageW - 14, doc.internal.pageSize.getHeight() - 7, { align: 'right' })
    },
  })
  // Corectăm „din N” după ce se cunoaște numărul total de pagini.
  const total = doc.getNumberOfPages()
  for (let p = 1; p <= total; p++) {
    doc.setPage(p)
    doc.setFillColor(255, 255, 255)
    doc.rect(pageW - 60, doc.internal.pageSize.getHeight() - 11, 46, 6, 'F')
    doc.setFont('Liberation', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(107, 113, 108)
    doc.text(`Pagina ${p} din ${total}`, pageW - 14, doc.internal.pageSize.getHeight() - 7, { align: 'right' })
  }
  return doc
}

export async function exportPdf(rep: ReportDoc) {
  const doc = await buildPdf(rep)
  downloadBlob(doc.output('blob'), safeFilename(`${rep.filename}.pdf`))
}
