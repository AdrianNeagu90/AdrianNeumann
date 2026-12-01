import { useEffect, useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { setSyncState } from '@/lib/syncStatus'

let channelSeq = 0

/** Abonare Realtime: orice modificare din alt dispozitiv reîmprospătează datele afișate. */
export function useRealtime(subs: { table: string; filter?: string }[], keys: QueryKey[], enabled = true) {
  const qc = useQueryClient()
  const keysRef = useRef(keys)
  keysRef.current = keys
  const sig = JSON.stringify(subs)

  useEffect(() => {
    if (!enabled) return
    const name = `rt-${++channelSeq}`
    let timer: ReturnType<typeof setTimeout> | null = null
    const invalidate = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        keysRef.current.forEach((k) => void qc.invalidateQueries({ queryKey: k }))
      }, 400)
    }
    let ch = supabase.channel(name)
    for (const s of JSON.parse(sig) as { table: string; filter?: string }[]) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: s.table, ...(s.filter ? { filter: s.filter } : {}) }, invalidate)
    }
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') setSyncState({ realtime: 'connected' })
      else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setSyncState({ realtime: 'disconnected' })
    })
    return () => {
      if (timer) clearTimeout(timer)
      void supabase.removeChannel(ch)
    }
  }, [enabled, qc, sig])
}
