import type { KeyboardEvent } from 'react'

/** Navigare tip foaie de calcul: Enter / săgeți sus-jos mută focusul între rânduri pe aceeași coloană. */
export function cellKeyDown(e: KeyboardEvent<HTMLInputElement>) {
  const el = e.currentTarget
  const row = Number(el.dataset.row)
  const col = el.dataset.col
  if (Number.isNaN(row) || !col) return
  let target: number | null = null
  if (e.key === 'Enter' || e.key === 'ArrowDown') target = row + (e.shiftKey && e.key === 'Enter' ? -1 : 1)
  else if (e.key === 'ArrowUp') target = row - 1
  if (target === null) return
  const next = document.querySelector<HTMLInputElement>(`input[data-col="${col}"][data-row="${target}"]`)
  if (next) {
    e.preventDefault()
    next.focus()
    next.scrollIntoView({ block: 'nearest' })
  }
}
