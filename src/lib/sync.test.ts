import { beforeEach, describe, expect, it, vi } from 'vitest'

// Simulăm clientul Supabase pentru a verifica logica de versiune / coadă offline.
const state: { updateResult: unknown; selectResult: unknown; throwNetwork: boolean } = { updateResult: null, selectResult: null, throwNetwork: false }
vi.mock('./supabase', () => {
  const chain = (final: () => unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['update', 'eq', 'select']) c[m] = () => c
    c.maybeSingle = async () => {
      if (state.throwNetwork) throw new TypeError('Failed to fetch')
      return final()
    }
    return c
  }
  return {
    supabase: {
      from: () => ({
        update: () => chain(() => ({ data: state.updateResult, error: null })),
        select: () => chain(() => ({ data: state.selectResult, error: null })),
      }),
      rpc: vi.fn(),
    },
  }
})

import { saveRowVersioned, rpc } from './sync'
import { ConflictError } from './errors'
import { listQueued, removeQueued } from './offlineQueue'
import { setSyncState } from './syncStatus'

describe('Salvare cu verificarea versiunii', () => {
  beforeEach(async () => {
    state.updateResult = null
    state.selectResult = null
    state.throwNetwork = false
    setSyncState({ online: true })
    for (const q of await listQueued()) await removeQueued(q.key)
  })
  it('întoarce rândul confirmat de server', async () => {
    state.updateResult = { id: '1', version: 3, intrari: 5 }
    const r = await saveRowVersioned('bar_shift_items', '1', { intrari: 5 }, 2)
    expect(r).toEqual({ status: 'saved', row: { id: '1', version: 3, intrari: 5 } })
  })
  it('versiune depășită ⇒ ConflictError cu rândul curent (nu suprascrie)', async () => {
    state.updateResult = null
    state.selectResult = { id: '1', version: 9 }
    await expect(saveRowVersioned('bar_shift_items', '1', { intrari: 5 }, 2)).rejects.toBeInstanceOf(ConflictError)
  })
  it('fără conexiune ⇒ modificarea intră în coada offline (nu se pierde)', async () => {
    state.throwNetwork = true
    const r = await saveRowVersioned('bar_shift_items', '1', { stoc_final: 4 }, 2)
    expect(r.status).toBe('queued')
    expect((await listQueued())[0]).toMatchObject({ id: '1', patch: { stoc_final: 4 }, baseVersion: 2 })
  })
  it('offline ⇒ operațiunile critice (închidere / finalizare) sunt refuzate', async () => {
    setSyncState({ online: false })
    await expect(rpc('close_shift', { p_shift_id: 'x' })).rejects.toThrow(/necesită conexiune/)
  })
})
