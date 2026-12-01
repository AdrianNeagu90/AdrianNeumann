import type { AppRole } from './types'

// Oglinda în interfață a permisiunilor aplicate în baza de date (RLS + funcții RPC).
// Interfața doar ascunde ce nu este permis; baza de date impune regulile.
export type Permission =
  | 'dashboard.view'
  | 'bar_general.view'
  | 'bar_general.edit'
  | 'bar_shifts.work'
  | 'bar_shifts.history'
  | 'bar_shifts.reopen'
  | 'kitchen.view'
  | 'kitchen.edit'
  | 'kitchen.alternate_dates'
  | 'kitchen.reopen'
  | 'products.view'
  | 'products.edit'
  | 'financials.view'
  | 'reports.view'
  | 'reports.export'
  | 'audit.view'
  | 'users.manage'
  | 'settings.manage'
  | 'backup.manage'
  | 'import.run'

const MATRIX: Record<AppRole, Permission[]> = {
  administrator: [
    'dashboard.view', 'bar_general.view', 'bar_general.edit', 'bar_shifts.work', 'bar_shifts.history', 'bar_shifts.reopen',
    'kitchen.view', 'kitchen.edit', 'kitchen.alternate_dates', 'kitchen.reopen', 'products.view', 'products.edit',
    'financials.view', 'reports.view', 'reports.export', 'audit.view', 'users.manage', 'settings.manage', 'backup.manage', 'import.run',
  ],
  manager: [
    'dashboard.view', 'bar_general.view', 'bar_shifts.history', 'kitchen.view', 'products.view', 'financials.view',
    'reports.view', 'reports.export',
  ],
  barman: ['bar_shifts.work'],
  bucatarie: ['kitchen.view', 'kitchen.edit'],
}

export function can(role: AppRole | null | undefined, permission: Permission): boolean {
  if (!role) return false
  return MATRIX[role].includes(permission)
}

export function homePathFor(role: AppRole | null | undefined): string {
  switch (role) {
    case 'barman':
      return '/bar/ture'
    case 'bucatarie':
      return '/bucatarie'
    case 'administrator':
    case 'manager':
      return '/'
    default:
      return '/fara-rol'
  }
}
