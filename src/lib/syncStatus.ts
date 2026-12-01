import { useSyncExternalStore } from 'react'

// Starea globală de sincronizare afișată în interfață.
export interface SyncState {
  online: boolean
  saving: number // salvări în curs către server
  debouncing: number // modificări locale care așteaptă trimiterea
  queued: number // modificări păstrate offline (IndexedDB)
  conflicts: number
  lastSavedAt: number | null
  lastError: string | null
  realtime: 'connecting' | 'connected' | 'disconnected'
}

let state: SyncState = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  saving: 0,
  debouncing: 0,
  queued: 0,
  conflicts: 0,
  lastSavedAt: null,
  lastError: null,
  realtime: 'connecting',
}
const listeners = new Set<() => void>()

export function getSyncState() {
  return state
}

export function setSyncState(patch: Partial<SyncState> | ((s: SyncState) => Partial<SyncState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}

export function subscribeSync(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSync, getSyncState, getSyncState)
}

export function hasUnconfirmedChanges(s: SyncState = state) {
  return s.saving > 0 || s.debouncing > 0 || s.queued > 0
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setSyncState({ online: true }))
  window.addEventListener('offline', () => setSyncState({ online: false }))
}
