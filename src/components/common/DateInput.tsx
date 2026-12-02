import { forwardRef } from 'react'
import { Input } from '@/components/ui/input'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Câmp de dată afișat în format românesc DD.MM.YYYY, indiferent de limba browserului.
 * Textul nativ (ex. 01/01/2026 în browsere setate pe engleză) este ascuns cât timp câmpul
 * nu este editat; la focus se afișează editorul nativ, iar selectorul de calendar rămâne disponibil.
 */
export const DateInput = forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(function DateInput({ className, value, ...props }, ref) {
  const hasValue = value !== undefined && value !== null && value !== ''
  return (
    <div className="relative">
      <Input
        ref={ref}
        type="date"
        value={value}
        className={cn('peer', hasValue && 'text-transparent focus:text-foreground', className)}
        {...props}
      />
      {hasValue && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm tabular-nums peer-focus:hidden">
          {formatDate(String(value))}
        </span>
      )}
    </div>
  )
})
