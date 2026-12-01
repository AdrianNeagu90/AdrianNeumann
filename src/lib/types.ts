export type AppRole = 'administrator' | 'barman' | 'bucatarie' | 'manager'
export type Department = 'bar' | 'bucatarie' | 'ambele'
export type CategoryScope = 'bar' | 'bucatarie'
export type UnitMeasure = 'BUC' | 'STICLA' | 'ML' | 'L' | 'KG' | 'G' | 'PORTIE'
export type SessionStatus = 'ciorna' | 'finalizat' | 'redeschis'
export type ShiftStatus = 'deschisa' | 'in_desfasurare' | 'inchisa' | 'redeschisa'

export interface Profile {
  id: string
  full_name: string
  email: string | null
  active: boolean
  created_at: string
  updated_at: string
}

export interface Category {
  id: string
  name: string
  scope: CategoryScope
  sort_order: number
  archived: boolean
  version: number
}

export interface Supplier {
  id: string
  name: string
  contact: string | null
  phone: string | null
  email: string | null
  notes: string | null
  active: boolean
  version: number
}

export interface Product {
  id: string
  code: string
  name: string
  category_id: string
  department: Department
  unit: UnitMeasure
  purchase_unit: UnitMeasure | null
  supplier_id: string | null
  purchase_price: number | null
  package_qty: number
  sale_price: number | null
  portion_qty: number
  min_stock: number | null
  active: boolean
  archived_at: string | null
  notes: string | null
  version: number
  created_at: string
  updated_at: string
}

interface ItemBase {
  id: string
  product_id: string
  product_name: string
  category_name: string | null
  unit: UnitMeasure
  purchase_price: number | null
  package_qty: number
  notes: string | null
  version: number
  updated_at: string
}

export interface BarSession {
  id: string
  inventory_date: string
  status: SessionStatus
  notes: string | null
  previous_session_id: string | null
  needs_reconciliation: boolean
  finalized_at: string | null
  reopened_at: string | null
  reopen_reason: string | null
  version: number
  created_at: string
}

export interface BarItem extends ItemBase {
  session_id: string
  stoc_initial: number
  intrari: number
  iesiri: number
  protocol: number
  stoc_final: number
  sale_price: number | null
  portion_qty: number
  min_stock: number | null
  valoare_vanduta: number | null
  valoare_stoc: number | null
  valoare_protocol: number | null
}

export interface Shift {
  id: string
  barman_id: string | null
  barman_name: string
  start_date: string
  end_date: string
  opened_at: string
  status: ShiftStatus
  notes: string | null
  previous_shift_id: string | null
  needs_reconciliation: boolean
  closed_at: string | null
  reopened_at: string | null
  reopen_reason: string | null
  version: number
}

export interface ShiftItem extends ItemBase {
  shift_id: string
  stoc_initial: number
  stoc_initial_original: number
  intrari: number
  iesiri_fara_vanzare: number
  protocol: number
  stoc_final: number | null
  cantitate_vanduta: number | null
  sale_price: number | null
  portion_qty: number
  valoare_vanduta: number | null
  valoare_protocol: number | null
  valoare_stoc_final: number | null
}

export interface KitchenSession {
  id: string
  inventory_date: string
  status: SessionStatus
  notes: string | null
  previous_session_id: string | null
  finalized_at: string | null
  reopened_at: string | null
  reopen_reason: string | null
  version: number
  created_at: string
}

export interface KitchenItem extends ItemBase {
  session_id: string
  stoc_faptic: number | null
  valoare_stoc: number | null
}

export interface AuditLog {
  id: string
  occurred_at: string
  user_id: string | null
  user_email: string | null
  user_name: string | null
  module: string
  action: string
  table_name: string | null
  record_id: string | null
  product_id: string | null
  product_name: string | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  reason: string | null
}

export interface AppSetting {
  id: string
  key: string
  value: unknown
  description: string | null
  version: number
}

export const ROLE_LABELS: Record<AppRole, string> = {
  administrator: 'Administrator',
  barman: 'Barman',
  bucatarie: 'Personal bucătărie',
  manager: 'Manager',
}

export const DEPARTMENT_LABELS: Record<Department, string> = {
  bar: 'Bar',
  bucatarie: 'Bucătărie',
  ambele: 'Ambele',
}

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  ciorna: 'Ciornă',
  finalizat: 'Finalizat',
  redeschis: 'Redeschis',
}

export const SHIFT_STATUS_LABELS: Record<ShiftStatus, string> = {
  deschisa: 'Deschisă',
  in_desfasurare: 'În desfășurare',
  inchisa: 'Închisă',
  redeschisa: 'Redeschisă de administrator',
}
