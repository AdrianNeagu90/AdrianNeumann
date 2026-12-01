import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toRomanianError } from '@/lib/errors'
import { SESSION_STATUS_LABELS, SHIFT_STATUS_LABELS, type SessionStatus, type ShiftStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card/50 px-6 py-14 text-center">
      <div className="mb-3 rounded-full bg-muted p-3 text-muted-foreground">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <h3 className="font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Loading({ label = 'Se încarcă…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-5 w-5 animate-spin" /> {label}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-danger-bg px-6 py-10 text-center">
      <AlertTriangle className="h-6 w-6 text-destructive" />
      <p className="text-sm">{toRomanianError(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Reîncearcă
        </Button>
      )}
    </div>
  )
}

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const v = status === 'finalizat' ? 'success' : status === 'redeschis' ? 'warning' : 'secondary'
  return <Badge variant={v}>{SESSION_STATUS_LABELS[status]}</Badge>
}

export function ShiftStatusBadge({ status }: { status: ShiftStatus }) {
  const v = status === 'inchisa' ? 'success' : status === 'redeschisa' ? 'warning' : status === 'in_desfasurare' ? 'default' : 'secondary'
  return <Badge variant={v}>{SHIFT_STATUS_LABELS[status]}</Badge>
}

export function StatCard({ label, value, hint, icon, tone, testId }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'danger' | 'warning' | 'success'; testId?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm" data-testid={testId}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {icon && <span className={cn('text-muted-foreground', tone === 'danger' && 'text-destructive', tone === 'warning' && 'text-warning', tone === 'success' && 'text-success')}>{icon}</span>}
      </div>
      <p className={cn('mt-2 text-2xl font-semibold tabular-nums', tone === 'danger' && 'text-destructive', tone === 'warning' && 'text-warning')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
