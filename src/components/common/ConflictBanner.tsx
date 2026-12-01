import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { listQueued, rebaseConflict, removeQueued, type QueuedChange } from '@/lib/offlineQueue'
import { flushQueue } from '@/lib/sync'
import { useSyncState } from '@/lib/syncStatus'

const TABLE_LABEL: Record<string, string> = {
  bar_shift_items: 'Tură bar',
  bar_inventory_items: 'Stoc general bar',
  kitchen_inventory_items: 'Inventar bucătărie',
}

/** Conflicte apărute la sincronizarea modificărilor offline: utilizatorul decide explicit. */
export function ConflictBanner() {
  const { conflicts } = useSyncState()
  const [items, setItems] = useState<QueuedChange[]>([])
  const qc = useQueryClient()
  useEffect(() => {
    void listQueued().then((all) => setItems(all.filter((c) => c.conflict)))
  }, [conflicts])
  if (!items.length) return null
  return (
    <div className="border-b border-destructive/30 bg-danger-bg px-4 py-3 text-sm">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-2">
        <p className="flex items-center gap-2 font-medium text-destructive">
          <AlertTriangle className="h-4 w-4" /> Modificări offline în conflict cu datele de pe server
        </p>
        {items.map((c) => (
          <div key={c.key} className="flex flex-wrap items-center gap-2">
            <span className="text-foreground">
              {TABLE_LABEL[c.table] ?? c.table}: {String((c.conflict?.serverRow as Record<string, unknown>)?.product_name ?? c.id)} – valorile locale:{' '}
              {Object.entries(c.patch).map(([k, v]) => `${k}=${v ?? 'gol'}`).join(', ')}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await rebaseConflict(c.key)
                const r = await flushQueue()
                if (r.sent) toast.success('Valorile locale au fost salvate pe server.')
                void qc.invalidateQueries()
              }}
            >
              Păstrează valorile mele
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await removeQueued(c.key)
                void qc.invalidateQueries()
                toast.info('Au fost păstrate valorile de pe server.')
              }}
            >
              Păstrează valorile serverului
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
