import { test, expect } from '@playwright/test'
import ExcelJS from 'exceljs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { login } from './helpers'
import { sql, USERS } from './db'

test('administratorul setează prețurile unui produs; istoricul prețurilor este înregistrat', async ({ page }) => {
  await login(page, USERS.admin)
  await page.goto('/produse')
  await page.getByPlaceholder('Caută după denumire sau cod…').fill('vodka')
  await page.getByRole('row', { name: /Vodka 0,7 L/ }).getByRole('button', { name: 'Editează' }).click()
  await page.getByTestId('product-purchase').fill('70')
  await page.getByTestId('product-sale').fill('20')
  await page.getByTestId('product-save').click()
  await expect(page.getByText('Produsul a fost actualizat.')).toBeVisible()
  await expect(page.getByRole('row', { name: /Vodka 0,7 L/ })).toContainText('70,00 lei')
  expect(sql(`select purchase_price::text || '|' || sale_price::text from products where name = 'Vodka 0,7 L'`)).toBe('70.0000|20.0000')
  expect(Number(sql(`select count(*) from price_history ph join products p on p.id = ph.product_id where p.name = 'Vodka 0,7 L' and ph.purchase_price = 70`))).toBeGreaterThanOrEqual(1)
  // Bere: preț la bucată
  sql(`update products set purchase_price = 5, sale_price = 15 where name = 'Bere blondă 0,5 L'`)
})

test('produsele duplicate sunt respinse (denumire normalizată)', async ({ page }) => {
  await login(page, USERS.admin)
  await page.goto('/produse')
  await page.getByTestId('add-product').click()
  await page.getByTestId('product-name').fill('vodka 0,7 l')
  await expect(page.getByText(/Duplicat: Vodka 0,7 L/)).toBeVisible()
  await page.getByTestId('product-save').click()
  await expect(page.getByText(/Există deja produsul/)).toBeVisible()
})

async function makeXlsx(rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Nomenclator')
  ws.addRow(['Cod produs', 'Denumire produs', 'Categorie', 'Departament', 'U.M.', 'Preț achiziție', 'Volum ambalaj', 'Preț vânzare', 'Cantitate porție'])
  rows.forEach((r) => ws.addRow(r))
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'nb-')), 'produse.xlsx')
  await wb.xlsx.writeFile(file)
  return file
}

test('import Excel: previzualizare, validare în română, confirmare și rezumat', async ({ page }) => {
  await login(page, USERS.admin)
  await page.goto('/produse')
  await page.getByRole('button', { name: 'Import Excel' }).click()

  const bad = await makeXlsx([
    ['E2E-1', 'Rom negru E2E', 'Rom', 'Bar', 'ML', '90', '700', '22', '50'],
    ['E2E-2', 'Produs greșit E2E', 'Diverse', 'Bar', 'cutii', '-4', '', '', ''],
  ])
  await page.getByTestId('import-file').setInputFiles(bad)
  await expect(page.getByText(/U\.M\. invalidă „cutii”/)).toBeVisible()
  await expect(page.getByText(/nu poate fi negativă/)).toBeVisible()
  await expect(page.getByTestId('import-confirm')).toBeDisabled()

  const good = await makeXlsx([
    ['E2E-1', 'Rom negru E2E', 'Rom', 'Bar', 'ML', '90', '700', '22', '50'],
    ['E2E-2', 'tonic e2e', 'Sucuri și băuturi răcoritoare', 'Bar', 'Bucată', '3,5', '1', '12', '1'],
    ['', 'Vodka 0,7 L', 'Vodka', 'Bar', 'ML', '1', '700', '1', '50'],
  ])
  await page.getByTestId('import-file').setInputFiles(good)
  await expect(page.getByText('existente (ignorate)')).toBeVisible()
  await page.getByTestId('import-confirm').click()
  await expect(page.getByTestId('import-summary')).toContainText('Produse adăugate: 2')
  await expect(page.getByTestId('import-summary')).toContainText('Produse ignorate (existente): 1')
  expect(sql(`select name from products where code = 'E2E-2'`)).toBe('Tonic e2e')
  expect(sql(`select purchase_price::text from products where name = 'Vodka 0,7 L'`)).toBe('70.0000')
})
