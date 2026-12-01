import { test, expect, devices } from '@playwright/test'
import { login, waitSaved } from './helpers'
import { sql, USERS } from './db'

test.describe.configure({ mode: 'serial' })

test.beforeAll(() => {
  sql(`update products set purchase_price = 70, sale_price = 20 where name = 'Vodka 0,7 L'`)
  sql(`update products set purchase_price = 5, sale_price = 15 where name = 'Bere blondă 0,5 L'`)
})

test.describe('Tură bar pe telefon', () => {
  const { defaultBrowserType: _b, ...phone } = devices['Pixel 7']
  void _b
  test.use(phone)

  test('barmanul deschide tura, introduce cantitățile, datele persistă la reîncărcare și închide tura', async ({ page }) => {
    await login(page, USERS.barman)
    await expect(page).toHaveURL(/\/bar\/ture/)
    await page.getByTestId('start-shift').click()
    await expect(page.getByText('Tura a fost deschisă.')).toBeVisible()

    // Corecție stoc de început (cu motiv obligatoriu)
    const row = page.getByTestId('shift-row-Vodka 0,7 L')
    await row.getByRole('button', { name: /Corectează stocul de început/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[inputmode="decimal"]').fill('1000')
    await dialog.locator('#correct-reason').fill('Stoc inițial numărat la prima tură')
    await dialog.getByRole('button', { name: 'Salvează corecția' }).click()
    await expect(page.getByText('Stocul de început a fost corectat.')).toBeVisible()

    await row.getByLabel('intrari Vodka 0,7 L').fill('700')
    await row.getByLabel('protocol Vodka 0,7 L').fill('100')
    await row.getByLabel('Stoc final Vodka 0,7 L').fill('800')
    await expect(page.getByTestId('sold-Vodka 0,7 L')).toHaveText(/800 ml/)
    await expect(page.getByTestId('value-Vodka 0,7 L')).toHaveText('320,00 lei')

    const beer = page.getByTestId('shift-row-Bere blondă 0,5 L')
    await beer.getByLabel('intrari Bere blondă 0,5 L').fill('24')
    await beer.getByLabel('Stoc final Bere blondă 0,5 L').fill('20')
    await expect(page.getByTestId('value-Bere blondă 0,5 L')).toHaveText('60,00 lei')
    await waitSaved(page)

    // Persistență după reîncărcarea paginii
    await page.reload()
    await expect(page.getByTestId('value-Vodka 0,7 L')).toHaveText('320,00 lei')
    await expect(page.getByLabel('Stoc final Vodka 0,7 L')).toHaveValue('800')
    expect(sql(`select stoc_final::int || '|' || valoare_vanduta::text from bar_shift_items where product_name = 'Vodka 0,7 L'`)).toBe('800|320.00')

    // Închiderea este blocată cât timp lipsesc stocuri finale
    await page.getByTestId('close-shift').click()
    await expect(page.getByText(/Nu se poate închide/)).toBeVisible()
    await page.getByRole('button', { name: 'Anulează' }).click()

    // Completăm restul produselor (stoc final = stoc început = 0)
    const finals = page.locator('input[data-final]')
    const n = await finals.count()
    for (let i = 0; i < n; i++) {
      const el = finals.nth(i)
      if ((await el.inputValue()) === '') await el.fill('0')
    }
    await waitSaved(page)
    await page.getByTestId('close-shift').click()
    await expect(page.getByText('Toate cantitățile obligatorii sunt completate.')).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('380,00 lei')
    await page.getByRole('button', { name: 'Închide definitiv tura' }).click()
    await expect(page.getByText('Tura a fost închisă și blocată.')).toBeVisible()
    // Barmanul nu mai vede tura închisă – poate deschide o tură nouă
    await expect(page.getByTestId('start-shift')).toBeVisible()
    expect(sql(`select status from bar_shifts`)).toBe('inchisa')
    expect(sql(`select sum(valoare_vanduta)::text from bar_shift_items`)).toBe('380.00')
  })

  test('barmanul nu are acces la bucătărie, audit sau ture anterioare', async ({ page }) => {
    await login(page, USERS.barman)
    for (const p of ['/bucatarie', '/audit', '/produse', '/']) {
      await page.goto(p)
      await expect(page).toHaveURL(/\/bar\/ture$/)
    }
    const id = sql(`select id from bar_shifts limit 1`)
    await page.goto(`/bar/ture/${id}`)
    await expect(page).toHaveURL(/\/bar\/ture$/)
  })

  test('tura următoare preia stocul final ca stoc de început', async ({ page }) => {
    await login(page, USERS.barman)
    await page.getByRole('textbox', { name: 'Data început tură' }).fill(sql(`select (end_date + 1)::text from bar_shifts limit 1`))
    await page.getByTestId('start-shift').click()
    await expect(page.getByTestId('shift-row-Vodka 0,7 L')).toContainText('800')
    expect(sql(`select stoc_initial::int from bar_shift_items i join bar_shifts s on s.id = i.shift_id where s.status <> 'inchisa' and product_name = 'Vodka 0,7 L'`)).toBe('800')
  })
})

test('administratorul vede istoricul, redeschide tura cu motiv și primește semnalarea de reconciliere', async ({ page }) => {
  await login(page, USERS.admin)
  await page.goto('/bar/ture')
  await page.getByRole('tab', { name: 'Istoric ture' }).click()
  const closed = page.getByRole('row').filter({ hasText: 'Barman Demo' }).filter({ hasText: 'Închisă' })
  await expect(closed).toContainText('380,00 lei')
  await closed.click()
  await page.getByRole('button', { name: 'Redeschide tura' }).click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Redeschide', exact: true })
  await expect(confirm).toBeDisabled()
  await page.locator('#reason').fill('Corecție numărătoare vodka')
  await confirm.click()
  await expect(page.getByText('Tura a fost redeschisă.')).toBeVisible()
  await expect(page.getByText('Redeschisă de administrator').first()).toBeVisible()

  await page.getByLabel('Stoc final Vodka 0,7 L').fill('750')
  await waitSaved(page)
  await page.getByTestId('close-shift').click()
  await page.getByRole('button', { name: 'Închide definitiv tura' }).click()
  await expect(page.getByText(/diferențe față de stocul final/)).toBeVisible()
  expect(sql(`select needs_reconciliation from bar_shifts where status <> 'inchisa'`)).toBe('t')
  expect(sql(`select stoc_initial::int from bar_shift_items i join bar_shifts s on s.id = i.shift_id where s.status <> 'inchisa' and product_name = 'Vodka 0,7 L'`)).toBe('800')
  expect(Number(sql(`select count(*) from audit_logs where action = 'redeschidere_tura' and reason = 'Corecție numărătoare vodka'`))).toBeGreaterThanOrEqual(1)
})
