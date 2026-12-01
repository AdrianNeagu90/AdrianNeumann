import { beforeEach, describe, expect, it, vi } from 'vitest'
import { enqueueChange, listQueued, markConflict, rebaseConflict, removeQueued } from './offlineQueue'
import { getSyncState } from './syncStatus'

describe('Coada offline (persistență locală a ciornelor)', () => {
  beforeEach(async () => {
    for (const q of await listQueued()) await removeQueued(q.key)
  })
  it('îmbină modificările aceluiași rând păstrând versiunea de bază', async () => {
    await enqueueChange({ table: 'bar_shift_items', id: 'a', patch: { intrari: 5 }, baseVersion: 3 })
    await enqueueChange({ table: 'bar_shift_items', id: 'a', patch: { stoc_final: 2 }, baseVersion: 4 })
    const all = await listQueued()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ patch: { intrari: 5, stoc_final: 2 }, baseVersion: 3 })
    expect(getSyncState().queued).toBe(1)
  })
  it('conflictele sunt păstrate până la decizia utilizatorului', async () => {
    await enqueueChange({ table: 'bar_shift_items', id: 'b', patch: { protocol: 1 }, baseVersion: 1 })
    await markConflict('bar_shift_items:b', { version: 7, product_name: 'Gin' })
    expect(getSyncState().conflicts).toBe(1)
    await rebaseConflict('bar_shift_items:b')
    const [c] = await listQueued()
    expect(c.baseVersion).toBe(7)
    expect(c.conflict).toBeNull()
  })
  it('modificările supraviețuiesc reîncărcării modulului (IndexedDB)', async () => {
    await enqueueChange({ table: 'kitchen_inventory_items', id: 'c', patch: { stoc_faptic: 9 }, baseVersion: 2 })
    vi.resetModules()
    const fresh = await import('./offlineQueue')
    const all = await fresh.listQueued()
    expect(all.find((x) => x.id === 'c')?.patch).toEqual({ stoc_faptic: 9 })
  })
})
