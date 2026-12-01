// Setări regionale România: RON, Europe/Bucharest, DD.MM.YYYY, virgulă zecimală.
export const TIME_ZONE = 'Europe/Bucharest'
export const LOCALE = 'ro-RO'

const nfCache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number) {
  const key = `${min}-${max}`
  let f = nfCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: true })
    nfCache.set(key, f)
  }
  return f
}

export function formatNumber(value: number | string | null | undefined, maxDecimals = 3, minDecimals = 0): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return '—'
  return nf(minDecimals, maxDecimals).format(n)
}

export function formatMoney(value: number | string | null | undefined, withCurrency = true): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return '—'
  const s = nf(2, 2).format(n)
  return withCurrency ? `${s} lei` : s
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${nf(1, 1).format(value)}%`
}

/** Interpretează un număr introdus de utilizator (acceptă „1.234,5”, „1234,5”, „1234.5”). */
export function parseDecimal(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN
  let s = input.trim().replace(/\s| /g, '')
  if (s === '') return null
  const hasComma = s.includes(',')
  const hasDot = s.includes('.')
  if (hasComma && hasDot) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (hasComma) {
    if ((s.match(/,/g) ?? []).length > 1) return NaN
    s = s.replace(',', '.')
  } else if (hasDot && (s.match(/\./g) ?? []).length > 1) {
    s = s.replace(/\./g, '')
  }
  if (!/^[-+]?\d*\.?\d+$|^[-+]?\d+\.$/.test(s)) return NaN
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

/** Data de azi în fusul orar Europe/Bucharest, format ISO (YYYY-MM-DD). */
export function todayRO(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function firstOfMonth(iso: string = todayRO()): string {
  return `${iso.slice(0, 7)}-01`
}

export function lastOfMonth(iso: string = todayRO()): string {
  const [y, m] = iso.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 0))
  return d.toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function daysBetweenInclusive(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1
}

/** DD.MM.YYYY. Datele calendaristice (fără oră) nu sunt deplasate de fusul orar. */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-')
    return `${d}.${m}.${y}`
  }
  const dt = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(dt.getTime())) return '—'
  return new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' }).format(dt)
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const dt = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(dt.getTime())) return '—'
  const date = formatDate(dt)
  const time = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(dt)
  return `${date} ${time}`
}

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const dt = typeof value === 'string' ? new Date(value) : value
  return new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(dt)
}

export const MONTHS_RO = ['Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie', 'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie']

export function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTHS_RO[m - 1]} ${y}`
}

/** Sortare alfabetică românească (ă, â, î, ș, ț). */
export const collator = new Intl.Collator(LOCALE, { sensitivity: 'base', numeric: true })

export function normalizeName(s: string | null | undefined): string {
  return (s ?? '')
    .trim()
    .toLowerCase()
    .replace(/ș|ş/g, 's')
    .replace(/ț|ţ/g, 't')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
}

export function capitalizeFirst(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ')
  return t ? t[0].toLocaleUpperCase(LOCALE) + t.slice(1) : t
}
