import { createStore, get, set, del, entries } from 'idb-keyval'
import { setSyncState } from './syncStatus'

// Coada de modificări offline (IndexedDB). NU este o bază de date: păstrează doar
// modificările locale încă neconfirmate de server, până la reconectare.
export interface QueuedChange {
  key: string // `${table}:${id}`
  table: string
  id: string
  patch: Record<string, unknown>
  baseVersion: number
  queuedAt: number
  scope?: string // ex. shift_id / session_id, pentru afișare
  conflict?: { serverRow: Record<string, unknown>; detectedAt: number } | null
}

let store: ReturnType<typeof createStore> | null = null
function db() {
  if (!store) store = createStore('nord-bistro-offline', 'changes')
  return store
}

let memoryFallback: Map<string, QueuedChange> | null = null

async function safe<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  try {
    return await fn()
  } catch {
    if (!memoryFallback) memoryFallback = new Map()
    return fallback()
  }
}

export async function listQueued(): Promise<QueuedChange[]> {
  return safe(
    async () => (await entries<string, QueuedChange>(db())).map(([, v]) => v).sort((a, b) => a.queuedAt - b.queuedAt),
    () => [...(memoryFallback?.values() ?? [])],
  )
}

export async function refreshQueueCount() {
  const all = await listQueued()
  setSyncState({ queued: all.filter((c) => !c.conflict).length, conflicts: all.filter((c) => c.conflict).length })
  return all
}

/** Adaugă/îmbină o modificare pentru un rând (valorile cele mai noi câștigă, versiunea de bază rămâne cea inițială). */
export async function enqueueChange(c: Omit<QueuedChange, 'key' | 'queuedAt'>) {
  const key = `${c.table}:${c.id}`
  await safe(
    async () => {
      const existing = await get<QueuedChange>(key, db())
      const merged: QueuedChange = existing
        ? { ...existing, patch: { ...existing.patch, ...c.patch } }
        : { ...c, key, queuedAt: Date.now(), conflict: null }
      await set(key, merged, db())
    },
    () => {
      const existing = memoryFallback!.get(key)
      memoryFallback!.set(key, existing ? { ...existing, patch: { ...existing.patch, ...c.patch } } : { ...c, key, queuedAt: Date.now(), conflict: null })
    },
  )
  await refreshQueueCount()
}

export async function getQueued(table: string, id: string) {
  return safe(() => get<QueuedChange>(`${table}:${id}`, db()), () => memoryFallback?.get(`${table}:${id}`))
}

export async function removeQueued(key: string) {
  await safe(() => del(key, db()), () => void memoryFallback?.delete(key))
  await refreshQueueCount()
}

export async function markConflict(key: string, serverRow: Record<string, unknown>) {
  await safe(
    async () => {
      const existing = await get<QueuedChange>(key, db())
      if (existing) await set(key, { ...existing, conflict: { serverRow, detectedAt: Date.now() } }, db())
    },
    () => {
      const e = memoryFallback?.get(key)
      if (e) memoryFallback!.set(key, { ...e, conflict: { serverRow, detectedAt: Date.now() } })
    },
  )
  await refreshQueueCount()
}

/** Re-bazează o modificare aflată în conflict pe versiunea curentă a serverului („păstrează valorile mele”). */
export async function rebaseConflict(key: string) {
  await safe(
    async () => {
      const e = await get<QueuedChange>(key, db())
      if (e?.conflict) await set(key, { ...e, baseVersion: Number(e.conflict.serverRow.version), conflict: null }, db())
    },
    () => {
      const e = memoryFallback?.get(key)
      if (e?.conflict) memoryFallback!.set(key, { ...e, baseVersion: Number(e.conflict.serverRow.version), conflict: null })
    },
  )
  await refreshQueueCount()
}
