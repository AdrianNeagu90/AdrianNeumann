import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { getSyncState, hasUnconfirmedChanges, useSyncState } from '@/lib/syncStatus'

/** Avertizează la închiderea paginii / navigare dacă există modificări neconfirmate de server. */
export function useUnsavedWarning(extraDirty = false) {
  const s = useSyncState()
  const dirty = extraDirty || s.saving > 0 || s.debouncing > 0 || (s.queued > 0 && !s.online)
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (extraDirty || hasUnconfirmedChanges(getSyncState())) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [extraDirty])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname && (extraDirty || s.saving > 0 || s.debouncing > 0))
  return blocker
}
