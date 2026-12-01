import { forwardRef, useEffect, useRef, useState } from 'react'
import { parseDecimal, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: number | null | undefined
  onValueChange: (v: number | null) => void
  allowNegative?: boolean
  maxDecimals?: number
  large?: boolean
  invalidMessage?: string
}

/**
 * Câmp numeric românesc: acceptă virgulă zecimală, distinge „gol” (null) de zero,
 * deschide tastatura numerică pe mobil (inputMode="decimal").
 */
export const NumberInput = forwardRef<HTMLInputElement, Props>(function NumberInput(
  { value, onValueChange, allowNegative = false, maxDecimals = 3, large, className, onBlur, onFocus, invalidMessage, ...rest },
  ref,
) {
  const [text, setText] = useState(() => toText(value, maxDecimals))
  const [error, setError] = useState<string | null>(null)
  const focused = useRef(false)

  useEffect(() => {
    if (!focused.current) setText(toText(value, maxDecimals))
  }, [value, maxDecimals])

  return (
    <div className="relative">
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="next"
        value={text}
        aria-invalid={!!error}
        onFocus={(e) => {
          focused.current = true
          e.currentTarget.select()
          onFocus?.(e)
        }}
        onChange={(e) => {
          const t = e.target.value
          setText(t)
          const n = parseDecimal(t)
          if (n !== null && Number.isNaN(n)) return setError(invalidMessage ?? 'Număr invalid')
          if (n !== null && n < 0 && !allowNegative) return setError('Valoarea nu poate fi negativă')
          setError(null)
          onValueChange(n === null ? null : Math.round(n * 10 ** maxDecimals) / 10 ** maxDecimals)
        }}
        onBlur={(e) => {
          focused.current = false
          if (!error) setText(toText(value, maxDecimals))
          onBlur?.(e)
        }}
        className={cn(
          'w-full rounded-md border border-input bg-card px-2 text-right tabular-nums shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-80',
          large ? 'h-12 text-lg font-semibold' : 'h-8 text-sm',
          error && 'border-destructive ring-1 ring-destructive',
          className,
        )}
        {...rest}
      />
      {error && <span className="absolute -bottom-4 right-0 whitespace-nowrap text-[10px] text-destructive">{error}</span>}
    </div>
  )
})

function toText(v: number | null | undefined, maxDecimals: number) {
  if (v === null || v === undefined) return ''
  return formatNumber(v, maxDecimals).replace(/\./g, '')
}
