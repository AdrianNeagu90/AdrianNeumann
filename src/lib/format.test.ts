import { describe, expect, it } from 'vitest'
import { addDays, capitalizeFirst, collator, daysBetweenInclusive, firstOfMonth, formatDate, formatDateTime, formatMoney, formatNumber, lastOfMonth, normalizeName, parseDecimal, todayRO } from './format'

describe('Format românesc', () => {
  it('monedă în lei cu virgulă zecimală', () => {
    expect(formatMoney(1234.5)).toBe('1.234,50 lei')
    expect(formatMoney(null)).toBe('—')
  })
  it('numere cu virgulă', () => {
    expect(formatNumber(12.5)).toBe('12,5')
    expect(formatNumber(1000)).toBe('1.000')
  })
  it('dată DD.MM.YYYY fără deplasare de fus orar', () => {
    expect(formatDate('2026-12-01')).toBe('01.12.2026')
  })
  it('data și ora în Europe/Bucharest', () => {
    expect(formatDateTime('2026-07-01T21:30:00Z')).toBe('02.07.2026 00:30')
    expect(formatDateTime('2026-01-15T10:00:00Z')).toBe('15.01.2026 12:00')
  })
  it('ziua curentă în România la tranziția de an', () => {
    expect(todayRO(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01')
  })
  it('tranziții de lună și an', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(lastOfMonth('2026-02-10')).toBe('2026-02-28')
    expect(firstOfMonth('2026-03-17')).toBe('2026-03-01')
    expect(daysBetweenInclusive('2026-12-31', '2027-01-01')).toBe(2)
  })
})

describe('Interpretarea numerelor introduse', () => {
  it('acceptă virgula și punctul', () => {
    expect(parseDecimal('12,5')).toBe(12.5)
    expect(parseDecimal('12.5')).toBe(12.5)
    expect(parseDecimal('1.234,5')).toBe(1234.5)
    expect(parseDecimal(' 0 ')).toBe(0)
  })
  it('gol ⇒ null (diferit de zero)', () => {
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('   ')).toBeNull()
  })
  it('valori invalide ⇒ NaN', () => {
    expect(parseDecimal('abc')).toBeNaN()
    expect(parseDecimal('1,2,3')).toBeNaN()
  })
})

describe('Diacritice și sortare', () => {
  it('normalizează diacriticele (ș/ş, ț/ţ, ă, â, î)', () => {
    expect(normalizeName('  Țelină  ROȘIE ')).toBe('telina rosie')
    expect(normalizeName('Ţelină')).toBe(normalizeName('Țelină'))
  })
  it('majusculă inițială', () => {
    expect(capitalizeFirst('ceapă roșie')).toBe('Ceapă roșie')
    expect(capitalizeFirst('țelină')).toBe('Țelină')
  })
  it('sortare alfabetică românească', () => {
    expect(['Zahăr', 'Țelină', 'Sare', 'Ardei'].sort(collator.compare)).toEqual(['Ardei', 'Sare', 'Țelină', 'Zahăr'])
  })
})
