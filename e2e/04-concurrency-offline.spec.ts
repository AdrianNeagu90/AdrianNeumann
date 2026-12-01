import { test, expect } from '@playwright/test'
import { login, waitSaved } from './helpers'
import { sql, USERS } from './db'

test('modificări simultane: conflictul de versiune este detectat, nu suprascris în tăcere', async ({ browser }) => {
  const a = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  const b = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  const pa = await a.newPage()
  const pb = await b.newPage()
  // B nu primește evenimente Realtime → are o versiune veche a rândului.
  await pb.routeWebSocket(/realtime/, (ws) => ws.close())
  await login(pa, USERS.admin)
  await login(pb, USERS.admin)
  await pa.goto('/bar/general')
  await pa.getByTestId('new-bar-session').click()
  await pa.getByRole('dialog').getByRole('button', { name: 'Creează' }).click()
  await expect(pa).toHaveURL(/\/bar\/general\/.+/)
  const url = pa.url()
  await pb.goto(url)
  await expect(pb.getByLabel('Intrări Gin London Dry 0,7 L')).toBeVisible()

  await pa.getByLabel('Intrări Gin London Dry 0,7 L').fill('5')
  await waitSaved(pa)
  await pb.getByLabel('Intrări Gin London Dry 0,7 L').fill('7')
  await pb.getByLabel('Ieșiri Gin London Dry 0,7 L').click()
  await expect(pb.getByText(/modificate între timp de alt utilizator/)).toBeVisible()
  await expect(pb.getByLabel('Intrări Gin London Dry 0,7 L')).toHaveValue('5')
  expect(sql(`select intrari::int from bar_inventory_items where product_name = 'Gin London Dry 0,7 L'`)).toBe('5')
  await a.close()
  await b.close()
})

test('fără conexiune: modificările sunt păstrate local și sincronizate la reconectare; finalizarea offline este blocată', async ({ page, context }) => {
  await login(page, USERS.admin)
  const id = sql(`select id from bar_inventory_sessions order by created_at desc limit 1`)
  await page.goto(`/bar/general/${id}`)
  await expect(page.getByLabel('Ieșiri Gin London Dry 0,7 L')).toBeVisible()
  await context.setOffline(true)
  await page.getByLabel('Ieșiri Gin London Dry 0,7 L').fill('3')
  await page.getByLabel('Protocol Gin London Dry 0,7 L').click()
  await expect(page.getByTestId('sync-status').first()).toContainText(/Offline – 1 modificări locale/)
  await expect(page.getByTestId('finalize-bar')).toBeDisabled()
  expect(sql(`select iesiri::int from bar_inventory_items where product_name = 'Gin London Dry 0,7 L'`)).toBe('0')
  await context.setOffline(false)
  await expect.poll(() => sql(`select iesiri::int from bar_inventory_items where product_name = 'Gin London Dry 0,7 L'`), { timeout: 20_000 }).toBe('3')
  await expect(page.getByTestId('sync-status').first()).toContainText(/Salvat|Sincronizat/)
  await expect(page.getByTestId('final-Gin London Dry 0,7 L')).toContainText('2')
})
