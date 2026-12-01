import type { ReportDoc } from '@/lib/export/model'
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import type { Shift, ShiftItem } from '@/lib/types'
import { UNIT_LABELS } from '@/lib/units'
import { calcShift, sumBy } from '@/lib/calc'
import { SHIFT_STATUS_LABELS } from '@/lib/types'

export function shiftTotals(items: ShiftItem[]) {
  const rows = items.map((i) => ({ ...i, ...calcShift(i) }))
  return {
    rows,
    sales: sumBy(rows, (r) => r.valoare_vanduta),
    protocolValue: sumBy(rows, (r) => r.valoare_protocol),
    protocolLines: rows.filter((r) => Number(r.protocol) > 0).length,
    entriesLines: rows.filter((r) => Number(r.intrari) > 0).length,
    discrepancies: rows.filter((r) => r.discrepancy),
    missing: rows.filter((r) => r.stoc_final === null),
    completed: rows.filter((r) => r.stoc_final !== null).length,
    soldProducts: rows.filter((r) => (r.cantitate_vanduta ?? 0) > 0).length,
  }
}

/** Raport de tură: nume barman, perioadă, vânzări, protocol, intrări, diferențe, produse vândute, observații. */
export function buildShiftReport(shift: Shift, items: ShiftItem[], onlyMoved = true): ReportDoc {
  const t = shiftTotals(items)
  const rows = t.rows
    .filter((r) => !onlyMoved || Number(r.intrari) > 0 || Number(r.protocol) > 0 || Number(r.iesiri_fara_vanzare) > 0 || (r.cantitate_vanduta ?? 0) !== 0)
    .map((r) => ({
      ...r,
      category_name: r.category_name ?? 'Fără categorie',
      unit_label: UNIT_LABELS[r.unit],
      flag: r.discrepancy ? 'Diferență negativă' : '',
    }))
  return {
    title: 'Raport tură bar',
    period: `${formatDate(shift.start_date)} – ${formatDate(shift.end_date)}`,
    subtitle: `Barman: ${shift.barman_name} · Deschisă: ${formatDateTime(shift.opened_at)} · Status: ${SHIFT_STATUS_LABELS[shift.status]}`,
    filename: `Raport_tura_${shift.barman_name}_${shift.start_date}`,
    groupBy: 'category_name',
    summary: [
      { label: 'Nume barman', value: shift.barman_name },
      { label: 'Total vânzări calculate', value: formatMoney(t.sales) },
      { label: 'Total protocol (produse)', value: String(t.protocolLines) },
      { label: 'Valoare protocol (cost)', value: formatMoney(t.protocolValue) },
      { label: 'Total intrări (produse cu intrări)', value: String(t.entriesLines) },
      { label: 'Diferențe de stoc (vânzări negative)', value: t.discrepancies.length ? t.discrepancies.map((d) => `${d.product_name} (${formatNumber(d.cantitate_vanduta)})`).join(', ') : 'Niciuna' },
      { label: 'Produse vândute', value: String(t.soldProducts) },
      { label: 'Observații', value: shift.notes ?? '—' },
    ],
    columns: [
      { key: 'product_name', header: 'Produs', width: 30 },
      { key: 'unit_label', header: 'U.M.', width: 8 },
      { key: 'stoc_initial', header: 'Stoc început', type: 'qty' },
      { key: 'intrari', header: 'Intrări', type: 'qty', total: true },
      { key: 'iesiri_fara_vanzare', header: 'Ieșiri fără vânzare', type: 'qty' },
      { key: 'protocol', header: 'Protocol', type: 'qty' },
      { key: 'stoc_final', header: 'Stoc final', type: 'qty' },
      { key: 'cantitate_vanduta', header: 'Cant. vândută', type: 'qty' },
      { key: 'sale_price', header: 'Preț', type: 'money' },
      { key: 'valoare_vanduta', header: 'Valoare vândută', type: 'money', total: true },
      { key: 'valoare_protocol', header: 'Valoare protocol', type: 'money', total: true },
      { key: 'notes', header: 'Observații', width: 20 },
      { key: 'flag', header: 'Semnalare', width: 16 },
    ],
    rows,
  }
}
