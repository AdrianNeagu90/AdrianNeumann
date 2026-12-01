import { Fragment } from 'react'
import { groupRows, totalsFor, type ReportDoc } from '@/lib/export/model'
import { formatCell } from '@/lib/export/pdf'

/** Previzualizare pe ecran a unui raport (aceeași structură ca exporturile XLSX/PDF). */
export function ReportPreview({ doc }: { doc: ReportDoc }) {
  const cols = doc.columns
  const hasTotals = cols.some((c) => c.total)
  const numeric = (t?: string) => t && t !== 'text' && t !== 'date' && t !== 'datetime'
  const labelIdx = Math.max(0, cols.findIndex((c) => !c.total && (c.type === 'text' || !c.type)))
  const totalRow = (rows: Record<string, unknown>[], label: string, cls: string) => {
    const t = totalsFor(cols, rows)
    return (
      <tr className={cls}>
        {cols.map((c, i) => <td key={c.key} className={`px-2 py-1.5 ${numeric(c.type) ? 'num' : ''}`}>{i === labelIdx ? label : c.total ? formatCell(c, t[c.key]) : ''}</td>)}
      </tr>
    )
  }
  return (
    <div className="space-y-3">
      <div>
        <p className="font-serif text-sm font-semibold text-primary">Nord Bistro</p>
        <h2 className="text-xl font-semibold">{doc.title}</h2>
        {doc.period && <p className="text-sm text-muted-foreground">Perioadă: {doc.period}</p>}
        {doc.subtitle && <p className="text-sm text-muted-foreground">{doc.subtitle}</p>}
        {doc.summary && (
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {doc.summary.map((s) => <div key={s.label} className="flex gap-2"><dt className="text-muted-foreground">{s.label}:</dt><dd className="font-medium">{s.value}</dd></div>)}
          </dl>
        )}
      </div>
      {doc.rows.length === 0 ? <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Nu există date pentru filtrele selectate.</p> : (
        <div className="max-h-[65vh] overflow-auto rounded-xl border bg-card">
          <table className="sheet-table w-full border-separate border-spacing-0 text-sm" data-testid="report-table">
            <thead><tr>{cols.map((c) => <th key={c.key} className={`px-2 py-2 text-xs uppercase text-muted-foreground ${numeric(c.type) ? 'text-right' : 'text-left'}`}>{c.header}</th>)}</tr></thead>
            <tbody>
              {groupRows(doc).map((g) => (
                <Fragment key={g.group ?? 'all'}>
                  {g.group !== null && <tr className="bg-secondary/70"><td colSpan={cols.length} className="px-2 py-1.5 text-xs font-semibold uppercase">{g.group}</td></tr>}
                  {g.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-muted/40">
                      {cols.map((c) => <td key={c.key} className={`px-2 py-1 ${numeric(c.type) ? 'num' : ''}`}>{formatCell(c, r[c.key])}</td>)}
                    </tr>
                  ))}
                  {g.group !== null && hasTotals && totalRow(g.rows, `Subtotal ${g.group}`, 'font-medium italic text-muted-foreground')}
                </Fragment>
              ))}
            </tbody>
            {hasTotals && <tfoot className="sticky bottom-0 bg-muted font-semibold">{totalRow(doc.rows, 'TOTAL GENERAL', '')}</tfoot>}
          </table>
        </div>
      )}
    </div>
  )
}
