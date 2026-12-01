import type { UnitMeasure } from './types'

export const UNITS: UnitMeasure[] = ['BUC', 'STICLA', 'ML', 'L', 'KG', 'G', 'PORTIE']

export const UNIT_LABELS: Record<UnitMeasure, string> = {
  BUC: 'Bucată',
  STICLA: 'Sticlă',
  ML: 'ML',
  L: 'Litru',
  KG: 'KG',
  G: 'Gram',
  PORTIE: 'Porție',
}

export const UNIT_SHORT: Record<UnitMeasure, string> = {
  BUC: 'buc',
  STICLA: 'sticlă',
  ML: 'ml',
  L: 'l',
  KG: 'kg',
  G: 'g',
  PORTIE: 'porție',
}

const BASE: Partial<Record<UnitMeasure, { dim: 'mass' | 'volume'; factor: number }>> = {
  G: { dim: 'mass', factor: 1 },
  KG: { dim: 'mass', factor: 1000 },
  ML: { dim: 'volume', factor: 1 },
  L: { dim: 'volume', factor: 1000 },
}

/** Conversie între unități compatibile (G↔KG, ML↔L). Întoarce null dacă nu sunt compatibile. */
export function convertQuantity(qty: number, from: UnitMeasure, to: UnitMeasure): number | null {
  if (from === to) return qty
  const a = BASE[from]
  const b = BASE[to]
  if (!a || !b || a.dim !== b.dim) return null
  return (qty * a.factor) / b.factor
}

/** Câte unități de stoc conține o unitate de achiziție (ex.: KG → G = 1000). Null dacă nu se poate deduce. */
export function packageFactor(stockUnit: UnitMeasure, purchaseUnit: UnitMeasure | null | undefined): number | null {
  if (!purchaseUnit) return null
  return convertQuantity(1, purchaseUnit, stockUnit)
}

export function isPortionUnit(u: UnitMeasure): boolean {
  return u === 'ML' || u === 'G' || u === 'L'
}
