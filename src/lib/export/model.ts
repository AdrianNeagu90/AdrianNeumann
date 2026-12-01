// Modelul comun al rapoartelor exportabile (XLSX și PDF).
export type ColumnType = 'text' | 'number' | 'qty' | 'money' | 'percent' | 'date' | 'datetime'

export interface ReportColumn {
  key: string
  header: string
  type?: ColumnType
  /** Se însumează în subtotaluri și total general. */
  total?: boolean
  width?: number
}

export interface ReportDoc {
  title: string
  period?: string
  subtitle?: string
  columns: ReportColumn[]
  rows: Record<string, unknown>[]
  /** Cheia după care se grupează (ex. categoria) – generează subtotaluri. */
  groupBy?: string
  filename: string
  summary?: { label: string; value: string }[]
  landscape?: boolean
}

export function groupRows(doc: ReportDoc): { group: string | null; rows: Record<string, unknown>[] }[] {
  if (!doc.groupBy) return [{ group: null, rows: doc.rows }]
  const map = new Map<string, Record<string, unknown>[]>()
  for (const r of doc.rows) {
    const g = String(r[doc.groupBy] ?? 'Fără categorie')
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push(r)
  }
  return [...map.entries()].map(([group, rows]) => ({ group, rows }))
}

export function totalsFor(columns: ReportColumn[], rows: Record<string, unknown>[]): Record<string, number> {
  const t: Record<string, number> = {}
  for (const c of columns) {
    if (!c.total) continue
    let s = 0
    for (const r of rows) {
      const v = Number(r[c.key])
      if (Number.isFinite(v)) s += v
    }
    t[c.key] = Math.round(s * 1000) / 1000
  }
  return t
}

export function safeFilename(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
