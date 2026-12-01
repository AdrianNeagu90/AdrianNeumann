import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { mapHeaders, parseUnit, parseWorkbook, TEMPLATES, validateProductRows, validateQuantityRows } from './excelImport'
import type { Category, Product } from './types'

const cats: Category[] = [
  { id: 'c1', name: 'Vodka', scope: 'bar', sort_order: 0, archived: false, version: 1 },
  { id: 'c2', name: 'Legume', scope: 'bucatarie', sort_order: 0, archived: false, version: 1 },
]
const prod = (o: Partial<Product>): Product => ({
  id: 'p1', code: 'BAR-00001', name: 'Vodka 0,7 L', category_id: 'c1', department: 'bar', unit: 'ML', purchase_unit: null, supplier_id: null,
  purchase_price: 70, package_qty: 700, sale_price: 20, portion_qty: 50, min_stock: null, active: true, archived_at: null, notes: null, version: 1,
  created_at: '', updated_at: '', ...o,
})
const products = [prod({}), prod({ id: 'p2', code: 'BUC-00001', name: 'Cartofi', category_id: 'c2', department: 'bucatarie', unit: 'KG' })]

describe('Validare import nomenclator', () => {
  it('recunoaște antetele în română, cu sau fără diacritice', () => {
    const m = mapHeaders(['Cod produs', 'Denumire produs', 'Categorie', 'Departament', 'U.M.', 'Pret achizitie'], TEMPLATES.produse.columns)
    expect(m).toMatchObject({ code: 0, name: 1, category: 2, department: 3, unit: 4, purchase_price: 5 })
  })
  it('detectează duplicatele (din fișier și existente) și cantitățile invalide', () => {
    const rows: { rowNumber: number; values: Record<string, string> }[] = [
      { rowNumber: 2, values: { name: 'Tonic', category: 'Sucuri', department: 'Bar', unit: 'buc', purchase_price: '3,5' } },
      { rowNumber: 3, values: { name: 'TONIC', category: 'Sucuri', department: 'Bar', unit: 'buc' } },
      { rowNumber: 4, values: { name: 'Vodka 0,7 l', category: 'Vodka', department: 'Bar', unit: 'ML' } },
      { rowNumber: 5, values: { name: 'Gin', category: 'Gin', department: 'Barul', unit: 'litri ml', sale_price: '-2' } },
    ]
    const v = validateProductRows(rows, products, cats, 'skip')
    expect(v[0].status).toBe('nou')
    expect(v[0].warnings.join()).toMatch(/va fi creată/)
    expect(v[1].status).toBe('eroare')
    expect(v[1].errors.join()).toMatch(/Duplicat în fișier/)
    expect(v[2].status).toBe('existent')
    expect(v[2].warnings.join()).toMatch(/nu se suprascrie/)
    expect(v[3].errors.join(' ')).toMatch(/Departament invalid/)
    expect(v[3].errors.join(' ')).toMatch(/U.M. invalidă/)
    expect(v[3].errors.join(' ')).toMatch(/negativă/)
  })
  it('modul „actualizează” marchează explicit produsele existente', () => {
    const v = validateProductRows([{ rowNumber: 2, values: { name: 'Vodka 0,7 L', category: 'Vodka', department: 'Bar', unit: 'ML' } }], products, cats, 'update')
    expect(v[0].status).toBe('actualizare')
  })
  it('unități de măsură cu aliasuri', () => {
    expect(parseUnit('Bucată')).toBe('BUC')
    expect(parseUnit('grame')).toBe('G')
    expect(parseUnit('Litru')).toBe('L')
    expect(parseUnit('cutie')).toBeNull()
  })
})

describe('Validare import cantități', () => {
  it('produse necunoscute, duplicate și valori negative', () => {
    const v = validateQuantityRows([
      { rowNumber: 2, values: { name: 'cartofi', stoc_faptic: '12,5' } },
      { rowNumber: 3, values: { code: 'BUC-00001', stoc_faptic: '1' } },
      { rowNumber: 4, values: { name: 'Necunoscut', stoc_faptic: '1' } },
      { rowNumber: 5, values: { name: 'Vodka 0,7 L', stoc_faptic: '-1' } },
    ], 'inventar_bucatarie', products)
    expect(v[0].status).toBe('actualizare')
    expect(v[0].payload.stoc_faptic).toBe(12.5)
    expect(v[1].errors.join()).toMatch(/duplicat/i)
    expect(v[2].errors.join()).toMatch(/nu există/)
    expect(v[3].errors.join()).toMatch(/negativă/)
  })
  it('celula goală nu este interpretată ca zero', () => {
    const v = validateQuantityRows([{ rowNumber: 2, values: { name: 'Cartofi', stoc_faptic: '' } }], 'inventar_bucatarie', products)
    expect(v[0].payload.stoc_faptic).toBeUndefined()
    expect(v[0].warnings.join()).toMatch(/Nicio cantitate/)
  })
})

describe('Citire fișier XLSX', () => {
  it('găsește rândul de antet și citește rândurile, ignorând rândurile goale', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Date')
    ws.addRow(['Nord Bistro – import'])
    ws.addRow([])
    ws.addRow(['Cod produs', 'Denumire produs', 'Stoc faptic'])
    ws.addRow(['BUC-00001', 'Cartofi', 12.5])
    ws.addRow([])
    ws.addRow(['', 'Țelină', '3,25'])
    const buf = await wb.xlsx.writeBuffer()
    const parsed = await parseWorkbook(buf as ArrayBuffer, 'inventar_bucatarie')
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.rows[0]).toMatchObject({ rowNumber: 4, values: { code: 'BUC-00001', name: 'Cartofi', stoc_faptic: '12.5' } })
    expect(parsed.rows[1].values.name).toBe('Țelină')
  })
  it('semnalează lipsa antetului', async () => {
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('X').addRow(['a', 'b'])
    const buf = await wb.xlsx.writeBuffer()
    await expect(parseWorkbook(buf as ArrayBuffer, 'produse')).rejects.toThrow(/antet/)
  })
})
