import { describe, expect, it } from 'vitest'
import { can, homePathFor } from './permissions'

describe('Permisiuni pe roluri (interfață)', () => {
  it('administrator: acces complet', () => {
    for (const p of ['users.manage', 'backup.manage', 'audit.view', 'bar_shifts.reopen', 'products.edit'] as const) expect(can('administrator', p)).toBe(true)
  })
  it('barman: doar tura curentă', () => {
    expect(can('barman', 'bar_shifts.work')).toBe(true)
    for (const p of ['bar_shifts.history', 'audit.view', 'kitchen.view', 'products.edit', 'financials.view', 'bar_general.view'] as const) expect(can('barman', p)).toBe(false)
  })
  it('personal bucătărie: fără bar și fără rapoarte financiare', () => {
    expect(can('bucatarie', 'kitchen.edit')).toBe(true)
    for (const p of ['bar_shifts.work', 'financials.view', 'reports.view', 'products.edit', 'kitchen.reopen'] as const) expect(can('bucatarie', p)).toBe(false)
  })
  it('manager: vizualizare și export, fără administrare', () => {
    expect(can('manager', 'reports.export')).toBe(true)
    expect(can('manager', 'financials.view')).toBe(true)
    for (const p of ['users.manage', 'backup.manage', 'bar_general.edit', 'kitchen.edit', 'audit.view'] as const) expect(can('manager', p)).toBe(false)
  })
  it('fără rol: fără acces', () => {
    expect(can(null, 'dashboard.view')).toBe(false)
    expect(homePathFor(null)).toBe('/fara-rol')
    expect(homePathFor('barman')).toBe('/bar/ture')
  })
})
