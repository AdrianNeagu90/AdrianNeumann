import { describe, expect, it } from 'vitest'
import { convertQuantity, packageFactor } from './units'

describe('Conversii unități', () => {
  it('G ↔ KG și ML ↔ L', () => {
    expect(convertQuantity(250, 'G', 'KG')).toBe(0.25)
    expect(convertQuantity(1.5, 'L', 'ML')).toBe(1500)
  })
  it('unități incompatibile ⇒ null', () => {
    expect(convertQuantity(1, 'KG', 'ML')).toBeNull()
    expect(convertQuantity(1, 'BUC', 'G')).toBeNull()
  })
  it('factorul ambalajului pentru achiziția la kg și numărarea la g', () => {
    expect(packageFactor('G', 'KG')).toBe(1000)
    expect(packageFactor('ML', 'STICLA')).toBeNull()
  })
})
