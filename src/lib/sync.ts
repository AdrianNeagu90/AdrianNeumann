import { supabase } from './supabase'
import { ConflictError, isNetworkError, toRomanianError } from './errors'
import { enqueueChange, listQueued, markConflict, refreshQueueCount, removeQueued } from './offlineQueue'
import { getSyncState, setSyncState } from './syncStatus'

export type EditableTable = 'bar_inventory_items' | 'bar_shift_items' | 'kitchen_inventory_items' | 'bar_shifts' | 'bar_inventory_sessions' | 'kitchen_inventory_sessions'

export type SaveResult<T> = { status: 'saved'; row: T } | { status: 'queued' }

/**
 * Salvează un rând cu verificarea versiunii (control optimist al concurenței).
 * – succes: întoarce rândul confirmat de baza de date (inclusiv valorile calculate de server);
 * – rândul a fost modificat între timp: aruncă ConflictError cu rândul curent;
 * – fără conexiune: modificarea este pusă în coada offline și reîncercată automat.
 */
export async function saveRowVersioned<T extends { version: number }>(
  table: EditableTable,
  id: string,
  patch: Record<string, unknown>,
  expectedVersion: number,
  opts: { allowQueue?: boolean; scope?: string } = {},
): Promise<SaveResult<T>> {
  const allowQueue = opts.allowQueue ?? true
  if (!getSyncState().online && allowQueue) {
    await enqueueChange({ table, id, patch, baseVersion: expectedVersion, scope: opts.scope })
    return { status: 'queued' }
  }
  setSyncState((s) => ({ saving: s.saving + 1 }))
  try {
    const { data, error } = await supabase.from(table).update(patch).eq('id', id).eq('version', expectedVersion).select().maybeSingle()
    if (error) throw error
    if (!data) {
      const { data: current, error: e2 } = await supabase.from(table).select().eq('id', id).maybeSingle()
      if (e2) throw e2
      if (!current) throw new Error('Înregistrarea nu mai poate fi modificată (blocată sau fără acces).')
      const err = new ConflictError()
      ;(err as ConflictError & { current?: unknown }).current = current
      throw err
    }
    setSyncState({ lastSavedAt: Date.now(), lastError: null })
    return { status: 'saved', row: data as T }
  } catch (e) {
    if (isNetworkError(e) && allowQueue) {
      setSyncState({ online: navigator.onLine })
      await enqueueChange({ table, id, patch, baseVersion: expectedVersion, scope: opts.scope })
      return { status: 'queued' }
    }
    setSyncState({ lastError: toRomanianError(e) })
    throw e
  } finally {
    setSyncState((s) => ({ saving: Math.max(0, s.saving - 1) }))
  }
}

let flushing = false
type FlushListener = (r: { table: string; row?: Record<string, unknown>; conflict?: boolean }) => void
const flushListeners = new Set<FlushListener>()
export function onFlush(l: FlushListener) {
  flushListeners.add(l)
  return () => {
    flushListeners.delete(l)
  }
}

/** Trimite modificările din coada offline. Mesajul de succes apare doar după confirmarea serverului. */
export async function flushQueue(): Promise<{ sent: number; conflicts: number; failed: number }> {
  if (flushing) return { sent: 0, conflicts: 0, failed: 0 }
  flushing = true
  let sent = 0
  let conflicts = 0
  let failed = 0
  try {
    const all = await listQueued()
    for (const c of all) {
      if (c.conflict) continue
      try {
        const r = await saveRowVersioned(c.table as EditableTable, c.id, c.patch, c.baseVersion, { allowQueue: false })
        if (r.status === 'saved') {
          await removeQueued(c.key)
          sent++
          flushListeners.forEach((l) => l({ table: c.table, row: r.row as Record<string, unknown> }))
        }
      } catch (e) {
        if (e instanceof ConflictError) {
          await markConflict(c.key, (e as ConflictError & { current: Record<string, unknown> }).current)
          conflicts++
          flushListeners.forEach((l) => l({ table: c.table, conflict: true }))
        } else if (isNetworkError(e)) {
          failed++
          break
        } else {
          // Eroare definitivă (ex. tură închisă între timp): modificarea rămâne marcată ca conflict pentru decizie manuală.
          const { data } = await supabase.from(c.table).select().eq('id', c.id).maybeSingle()
          await markConflict(c.key, (data as Record<string, unknown>) ?? { version: c.baseVersion, error: toRomanianError(e) })
          conflicts++
        }
      }
    }
  } finally {
    flushing = false
    await refreshQueueCount()
  }
  return { sent, conflicts, failed }
}

let started = false
export function startQueueWorker() {
  if (started || typeof window === 'undefined') return
  started = true
  void refreshQueueCount()
  const tryFlush = () => {
    if (navigator.onLine) void flushQueue()
  }
  window.addEventListener('online', tryFlush)
  // Reîncercare periodică (ex. conexiune instabilă fără eveniment „online”).
  window.setInterval(() => {
    if (getSyncState().queued > 0) tryFlush()
  }, 15000)
  tryFlush()
}

/** Apel RPC care NU este pus în coadă: operațiunile critice (închidere tură, finalizare) necesită serverul. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!getSyncState().online) {
    throw new Error('Operațiunea necesită conexiune la server. Reîncercați când conexiunea este restabilită.')
  }
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}
