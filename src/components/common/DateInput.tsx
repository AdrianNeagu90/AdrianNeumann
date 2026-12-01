import { forwardRef } from 'react'
import { Input } from '@/components/ui/input'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Câmp de dată cu afișarea suplimentară în format românesc DD.MM.YYYY (independent de limba browserului). */
export const DateInput = forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(function DateInput({ className, value, ...props }, ref) {
  return (
    <div className="relative">
      <Input ref={ref} type="date" value={value} className={cn('pr-24', className)} {...props} />
      {value ? <span className="pointer-events-none absolute right-9 top-1/2 -translate-y-1/2 text-[11px] font-medium text-muted-foreground">{formatDate(String(value))}</span> : null}
    </div>
  )
})
