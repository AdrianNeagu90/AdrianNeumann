import { test, expect } from '@playwright/test'
import { login, waitSaved } from './helpers'
import { sql, USERS } from './db'

test('personalul de bucătărie introduce stocuri fără a vedea prețurile; finalizarea cere toate cantitățile', async ({ page }) => {
  sql(`update products set purchase_price = 40 where name = 'Boia'`)
  await login(page, USERS.bucatar)
  await expect(page).toHaveURL(/\/bucatarie/)
  await page.getByTestId('new-kitchen').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Creează' }).click()
  await expect(page.getByText('Inventarul a fost creat.')).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Preț unitar' })).toHaveCount(0)
  await page.getByLabel('Stoc faptic Boia').fill('250')
  await waitSaved(page)
  expect(sql(`select valoare_stoc::text from kitchen_inventory_items where product_name = 'Boia'`)).toBe('10.00')
  await page.getByTestId('finalize-kitchen').click()
  await expect(page.getByText(/Lipsesc cantitățile pentru/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Finalizează și blochează' })).toBeDisabled()
  await page.getByRole('button', { name: 'Arată produsele necompletate' }).click()
  await expect(page.getByLabel('Stoc faptic Boia')).toHaveCount(0)
})

test('managerul vede valorile bucătăriei dar nu poate modifica nimic', async ({ page }) => {
  await login(page, USERS.manager)
  await page.goto('/bucatarie')
  await page.getByRole('row').nth(1).click()
  await expect(page.getByRole('columnheader', { name: 'Valoare stoc' })).toBeVisible()
  await expect(page.getByLabel('Stoc faptic Boia')).toHaveCount(0)
  await expect(page.getByTestId('kitchen-total')).toContainText('10,00 lei')
  await page.goto('/utilizatori')
  await expect(page).toHaveURL(/\/$/)
})

test('administratorul vede tabloul de bord cu sursele autoritare și jurnalul de audit', async ({ page }) => {
  await login(page, USERS.admin)
  await expect(page.getByTestId('stat-sales')).toContainText('lei')
  await expect(page.getByTestId('stat-bar-stock')).toContainText('Sursă: Ultima tură închisă')
  await page.goto('/audit')
  await expect(page.getByRole('cell', { name: 'Redeschidere tură' }).first()).toBeVisible()
  await page.goto('/rapoarte')
  await page.getByRole('button', { name: 'Inventar pe ture' }).click()
  await page.getByTestId('run-report').click()
  await expect(page.getByTestId('report-table')).toContainText('Barman Demo')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').last().click().then(() => page.getByRole('menuitem', { name: 'PDF' }).click())])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
})
