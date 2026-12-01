import { useCallback, useEffect, useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'
import { onFlush, saveRowVersioned, type EditableTable } from '@/lib/sync'
import { ConflictError, toRomanianError } from '@/lib/errors'
import { setSyncState } from '@/lib/syncStatus'
import { listQueued } from '@/lib/offlineQueue'

type Row = { id: string; version: number }

/**
 * Salvare automată a ciornelor, pe rând, cu:
 *  – debounce (mai multe taste ⇒ o singură salvare),
 *  – serializare per rând (versiunea confirmată e folosită pentru următoarea salvare),
 *  – detectarea conflictelor de versiune,
 *  – coadă offline când conexiunea lipsește.
 */
export function useRowAutosave<T extends Row>(opts: { table: EditableTable; queryKey: QueryKey; scope?: string; debounceMs?: number }) {
  const { table, queryKey, scope, debounceMs = 700 } = opts
  const qc = useQueryClient()
  const pending = useRef(new Map<string, Record<string, unknown>>())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const chains = useRef(new Map<string, Promise<void>>())
  const keyRef = useRef(queryKey)
  keyRef.current = queryKey

  const replaceRow = useCallback(
    (row: T) => {
      qc.setQueryData<T[]>(keyRef.current, (rows) => {
        if (!rows) return rows
        const extra = pending.current.get(row.id)
        return rows.map((r) => (r.id === row.id ? ({ ...row, ...(extra ?? {}) } as T) : r))
      })
    },
    [qc],
  )

  const fire = useCallback(
    (id: string) => {
      const t = timers.current.get(id)
      if (t) {
        clearTimeout(t)
        timers.current.delete(id)
      }
      const patch = pending.current.get(id)
      if (!patch) return chains.current.get(id) ?? Promise.resolve()
      pending.current.delete(id)
      setSyncState((s) => ({ debouncing: Math.max(0, s.debouncing - 1) }))
      const prev = chains.current.get(id) ?? Promise.resolve()
      const next = prev.then(async () => {
        const rows = qc.getQueryData<T[]>(keyRef.current)
        const current = rows?.find((r) => r.id === id)
        if (!current) return
        try {
          const res = await saveRowVersioned<T>(table, id, patch, current.version, { scope })
          if (res.status === 'saved') replaceRow(res.row)
        } catch (e) {
          if (e instanceof ConflictError) {
            const cur = (e as ConflictError & { current?: T }).current
            if (cur) replaceRow(cur)
            toast.warning(e.message)
          } else {
            toast.error(`Salvarea a eșuat: ${toRomanianError(e)}`)
            void qc.invalidateQueries({ queryKey: keyRef.current })
          }
        }
      })
      chains.current.set(id, next)
      return next
    },
    [qc, replaceRow, scope, table],
  )

  const schedule = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      qc.setQueryData<T[]>(keyRef.current, (rows) => rows?.map((r) => (r.id === id ? ({ ...r, ...patch } as T) : r)))
      if (!pending.current.has(id)) setSyncState((s) => ({ debouncing: s.debouncing + 1 }))
      pending.current.set(id, { ...(pending.current.get(id) ?? {}), ...patch })
      const t = timers.current.get(id)
      if (t) clearTimeout(t)
      timers.current.set(id, setTimeout(() => void fire(id), debounceMs))
    },
    [debounceMs, fire, qc],
  )

  /** Trimite imediat toate modificările în așteptare (ex. înainte de închiderea turei). */
  const flushNow = useCallback(async () => {
    const ids = [...new Set([...pending.current.keys(), ...chains.current.keys()])]
    await Promise.all(ids.map((id) => fire(id)))
    await Promise.all([...chains.current.values()])
  }, [fire])

  // Rânduri confirmate după reconectare (coada offline).
  useEffect(
    () =>
      onFlush((r) => {
        if (r.table === table && r.row) replaceRow(r.row as T)
      }),
    [replaceRow, table],
  )

  // La demontare: trimitem imediat ce a rămas (nu pierdem modificări).
  useEffect(() => {
    const p = pending.current
    return () => {
      for (const id of [...p.keys()]) void fire(id)
    }
  }, [fire])

  return { schedule, flushNow }
}

/** Suprapune peste datele serverului modificările locale încă neconfirmate (păstrate offline). */
export async function overlayQueued<T extends Row>(table: string, rows: T[]): Promise<T[]> {
  const queued = (await listQueued()).filter((q) => q.table === table && !q.conflict)
  if (!queued.length) return rows
  const map = new Map(queued.map((q) => [q.id, q.patch]))
  return rows.map((r) => (map.has(r.id) ? ({ ...r, ...map.get(r.id) } as T) : r))
}
