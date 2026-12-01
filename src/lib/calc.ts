// Calcule de inventar (oglindesc coloanele generate din PostgreSQL).
// Valorile finale afișate provin întotdeauna din baza de date; aceste funcții servesc
// pentru previzualizarea instantanee în timpul editării și pentru teste.

export type Num = number | string | null | undefined

export function toNum(v: Num): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'string' ? Number(v) : v
  return Number.isFinite(n) ? n : null
}

/** Rotunjire la 2 zecimale, identică cu round(numeric, 2) din PostgreSQL (jumătate departe de zero). */
export function round2(n: number): number {
  const s = Math.sign(n)
  return (s * Math.round(Math.abs(n) * 100 + 1e-9)) / 100
}

export function round3(n: number): number {
  const s = Math.sign(n)
  return (s * Math.round(Math.abs(n) * 1000 + 1e-9)) / 1000
}

/** Cost per unitate de stoc = Preț achiziție ambalaj / Cantitate ambalaj. */
export function unitCost(purchasePrice: Num, packageQty: Num): number | null {
  const p = toNum(purchasePrice)
  const q = toNum(packageQty) ?? 1
  if (p === null || q <= 0) return null
  return p / q
}

/** Valoare vândută = (Cantitate vândută / Cantitate porție) × Preț porție. */
export function salesValue(qtySold: Num, portionQty: Num, salePrice: Num): number | null {
  const q = toNum(qtySold)
  const portion = toNum(portionQty) ?? 1
  const price = toNum(salePrice)
  if (q === null || price === null || portion <= 0) return null
  return round2((q / portion) * price)
}

export function stockValue(qty: Num, purchasePrice: Num, packageQty: Num): number | null {
  const q = toNum(qty)
  const c = unitCost(purchasePrice, packageQty)
  if (q === null || c === null) return null
  return round2(q * c)
}

export interface BarGeneralInput {
  stoc_initial: Num
  intrari: Num
  iesiri: Num
  protocol: Num
  purchase_price: Num
  package_qty: Num
  sale_price: Num
  portion_qty: Num
}

/** Stoc final = Stoc inițial + Intrări − Ieșiri − Protocol. Protocolul NU generează venit. */
export function calcBarGeneral(i: BarGeneralInput) {
  const si = toNum(i.stoc_initial) ?? 0
  const intr = toNum(i.intrari) ?? 0
  const ies = toNum(i.iesiri) ?? 0
  const prot = toNum(i.protocol) ?? 0
  const stoc_final = round3(si + intr - ies - prot)
  return {
    stoc_final,
    valoare_vanduta: salesValue(ies, i.portion_qty, i.sale_price),
    valoare_stoc: stockValue(stoc_final, i.purchase_price, i.package_qty),
    valoare_protocol: stockValue(prot, i.purchase_price, i.package_qty),
  }
}

export interface ShiftInput {
  stoc_initial: Num
  intrari: Num
  iesiri_fara_vanzare: Num
  protocol: Num
  stoc_final: Num
  purchase_price: Num
  package_qty: Num
  sale_price: Num
  portion_qty: Num
}

/**
 * Cantitate vândută = Stoc început + Intrări − Stoc final − Protocol − Ieșiri fără vânzare.
 * Stocul final este cel fizic numărat; protocolul se scade O SINGURĂ DATĂ.
 * Stoc final necompletat (null) ⇒ vânzarea nu se poate calcula (null), nu zero.
 */
export function calcShift(i: ShiftInput) {
  const sf = toNum(i.stoc_final)
  const prot = toNum(i.protocol) ?? 0
  const cantitate_vanduta =
    sf === null ? null : round3((toNum(i.stoc_initial) ?? 0) + (toNum(i.intrari) ?? 0) - sf - prot - (toNum(i.iesiri_fara_vanzare) ?? 0))
  return {
    cantitate_vanduta,
    valoare_vanduta: cantitate_vanduta === null ? null : salesValue(cantitate_vanduta, i.portion_qty, i.sale_price),
    valoare_protocol: stockValue(prot, i.purchase_price, i.package_qty),
    valoare_stoc_final: sf === null ? null : stockValue(sf, i.purchase_price, i.package_qty),
    discrepancy: cantitate_vanduta !== null && cantitate_vanduta < 0,
  }
}

/** Valoare stoc bucătărie = Stoc faptic × (Preț achiziție / Cantitate ambalaj). */
export function calcKitchen(stocFaptic: Num, purchasePrice: Num, packageQty: Num) {
  return { valoare_stoc: toNum(stocFaptic) === null ? null : stockValue(stocFaptic, purchasePrice, packageQty) }
}

export function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return round2(((current - previous) / previous) * 100)
}

export function sumBy<T>(rows: T[], f: (r: T) => Num): number {
  let s = 0
  for (const r of rows) s += toNum(f(r)) ?? 0
  return round2(s)
}
