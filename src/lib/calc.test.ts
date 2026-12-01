import { describe, expect, it } from 'vitest'
import { calcBarGeneral, calcKitchen, calcShift, pctChange, round2, salesValue, stockValue, unitCost } from './calc'

const vodka = { purchase_price: 70, package_qty: 700, sale_price: 20, portion_qty: 50 }

describe('Stoc general bar', () => {
  it('Stoc final = Stoc inițial + Intrări − Ieșiri − Protocol', () => {
    const r = calcBarGeneral({ stoc_initial: 1400, intrari: 700, iesiri: 500, protocol: 100, ...vodka })
    expect(r.stoc_final).toBe(1500)
  })
  it('valoarea vândută pe porții de 50 ML: (500 / 50) × 20 = 200 lei', () => {
    expect(calcBarGeneral({ stoc_initial: 1400, intrari: 700, iesiri: 500, protocol: 100, ...vodka }).valoare_vanduta).toBe(200)
  })
  it('protocolul reduce stocul dar NU generează venit', () => {
    const fara = calcBarGeneral({ stoc_initial: 1000, intrari: 0, iesiri: 100, protocol: 0, ...vodka })
    const cu = calcBarGeneral({ stoc_initial: 1000, intrari: 0, iesiri: 100, protocol: 200, ...vodka })
    expect(cu.valoare_vanduta).toBe(fara.valoare_vanduta)
    expect(cu.stoc_final).toBe(fara.stoc_final - 200)
  })
  it('valoarea stocului folosește costul de achiziție (cost per ML = preț sticlă / volum)', () => {
    expect(unitCost(70, 700)).toBeCloseTo(0.1)
    expect(calcBarGeneral({ stoc_initial: 1400, intrari: 700, iesiri: 500, protocol: 100, ...vodka }).valoare_stoc).toBe(150)
  })
  it('produse la bucată: Valoare vândută = Ieșiri × Preț', () => {
    expect(calcBarGeneral({ stoc_initial: 24, intrari: 48, iesiri: 30, protocol: 2, purchase_price: 5, package_qty: 1, sale_price: 15, portion_qty: 1 }).valoare_vanduta).toBe(450)
  })
  it('stocul negativ nu este transformat în zero', () => {
    expect(calcBarGeneral({ stoc_initial: 10.5, intrari: 0, iesiri: 12.25, protocol: 0, ...vodka }).stoc_final).toBe(-1.75)
  })
  it('fără preț: valorile sunt necunoscute (null), nu zero', () => {
    const r = calcBarGeneral({ stoc_initial: 10, intrari: 0, iesiri: 2, protocol: 0, purchase_price: null, package_qty: 1, sale_price: null, portion_qty: 1 })
    expect(r.valoare_vanduta).toBeNull()
    expect(r.valoare_stoc).toBeNull()
  })
})

describe('Ture bar', () => {
  it('exemplul din specificație: 1000 + 700 − 800 − 100 − 0 = 800 ML, 320 lei', () => {
    const r = calcShift({ stoc_initial: 1000, intrari: 700, stoc_final: 800, protocol: 100, iesiri_fara_vanzare: 0, ...vodka })
    expect(r.cantitate_vanduta).toBe(800)
    expect(r.valoare_vanduta).toBe(320)
  })
  it('protocolul este scăzut o singură dată', () => {
    const r = calcShift({ stoc_initial: 1000, intrari: 0, stoc_final: 900, protocol: 100, iesiri_fara_vanzare: 0, ...vodka })
    expect(r.cantitate_vanduta).toBe(0)
    expect(r.valoare_vanduta).toBe(0)
  })
  it('ieșirile fără vânzare nu generează venit', () => {
    const r = calcShift({ stoc_initial: 1000, intrari: 0, stoc_final: 800, protocol: 0, iesiri_fara_vanzare: 50, ...vodka })
    expect(r.cantitate_vanduta).toBe(150)
    expect(r.valoare_vanduta).toBe(60)
  })
  it('stoc final necompletat ⇒ vânzarea nu este calculată (diferit de zero)', () => {
    const r = calcShift({ stoc_initial: 10, intrari: 0, stoc_final: null, protocol: 0, iesiri_fara_vanzare: 0, ...vodka })
    expect(r.cantitate_vanduta).toBeNull()
    expect(r.valoare_vanduta).toBeNull()
  })
  it('stoc final zero este o valoare reală', () => {
    const r = calcShift({ stoc_initial: 10, intrari: 0, stoc_final: 0, protocol: 0, iesiri_fara_vanzare: 0, purchase_price: 5, package_qty: 1, sale_price: 15, portion_qty: 1 })
    expect(r.cantitate_vanduta).toBe(10)
    expect(r.valoare_vanduta).toBe(150)
  })
  it('diferențele negative sunt semnalate, nu ascunse', () => {
    const r = calcShift({ stoc_initial: 10, intrari: 0, stoc_final: 12, protocol: 0, iesiri_fara_vanzare: 0, ...vodka })
    expect(r.cantitate_vanduta).toBe(-2)
    expect(r.discrepancy).toBe(true)
  })
  it('porție configurabilă (ex. 40 ML)', () => {
    expect(salesValue(400, 40, 18)).toBe(180)
  })
  it('zecimale (virgulă) – precizie la 2 zecimale', () => {
    expect(salesValue(33.3, 50, 20)).toBe(13.32)
    expect(round2(0.125)).toBe(0.13)
    expect(round2(-0.125)).toBe(-0.13)
  })
})

describe('Bucătărie', () => {
  it('stoc în grame, preț per kg: 250 G × 40 lei/KG = 10 lei', () => {
    expect(calcKitchen(250, 40, 1000).valoare_stoc).toBe(10)
  })
  it('stoc necompletat ⇒ fără valoare; zero ⇒ 0 lei', () => {
    expect(calcKitchen(null, 3.5, 1).valoare_stoc).toBeNull()
    expect(calcKitchen(0, 3.5, 1).valoare_stoc).toBe(0)
  })
  it('variația procentuală față de inventarul anterior', () => {
    expect(pctChange(1100, 1000)).toBe(10)
    expect(pctChange(900, 1000)).toBe(-10)
    expect(pctChange(100, 0)).toBeNull()
  })
  it('valoare stoc cu preț pe ambalaj', () => {
    expect(stockValue(3, 12, 1)).toBe(36)
  })
})
