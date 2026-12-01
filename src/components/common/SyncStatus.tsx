import { Cloud, CloudOff, Loader2, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useSyncState } from '@/lib/syncStatus'
import { flushQueue } from '@/lib/sync'
import { formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Indicator vizibil de conexiune și sincronizare. „Salvat” apare doar după confirmarea bazei de date. */
export function SyncStatus({ compact = false, className }: { compact?: boolean; className?: string }) {
  const s = useSyncState()
  let icon = <CheckCircle2 className="h-4 w-4 text-success" />
  let text = s.lastSavedAt ? `Salvat ${formatTime(new Date(s.lastSavedAt))}` : 'Sincronizat'
  let tone = 'text-muted-foreground'
  if (!s.online) {
    icon = <CloudOff className="h-4 w-4 text-warning" />
    text = s.queued > 0 ? `Offline – ${s.queued} modificări locale` : 'Offline'
    tone = 'text-warning'
  } else if (s.conflicts > 0) {
    icon = <AlertTriangle className="h-4 w-4 text-destructive" />
    text = `${s.conflicts} conflicte de rezolvat`
    tone = 'text-destructive'
  } else if (s.saving > 0 || s.debouncing > 0) {
    icon = <Loader2 className="h-4 w-4 animate-spin text-primary" />
    text = 'Se salvează…'
  } else if (s.queued > 0) {
    icon = <RefreshCw className="h-4 w-4 animate-spin text-warning" />
    text = `Se sincronizează ${s.queued}…`
  } else if (s.lastError) {
    icon = <AlertTriangle className="h-4 w-4 text-destructive" />
    text = 'Eroare la salvare'
    tone = 'text-destructive'
  }
  return (
    <button
      type="button"
      onClick={() => void flushQueue()}
      title={s.lastError ?? 'Starea sincronizării cu serverul (apăsați pentru reîncercare)'}
      className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium hover:bg-muted', tone, className)}
      data-testid="sync-status"
      aria-live="polite"
    >
      {icon}
      {!compact && <span>{text}</span>}
      {s.online && s.realtime === 'connected' && !compact && <Cloud className="ml-1 h-3.5 w-3.5 text-success" aria-label="Timp real conectat" />}
    </button>
  )
}
