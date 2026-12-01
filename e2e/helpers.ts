import { expect, type Page } from '@playwright/test'
import { PASSWORD } from './db'

export async function login(page: Page, email: string) {
  await page.goto('/autentificare')
  await page.fill('#email', email)
  await page.fill('#password', PASSWORD)
  await page.click('button[type=submit]')
  await expect(page.getByTestId('logout').first()).toBeAttached()
}

export async function waitSaved(page: Page) {
  await expect(page.getByTestId('sync-status').first()).not.toContainText('Se salvează', { timeout: 15_000 })
  await expect(page.getByTestId('sync-status').first()).toContainText(/Salvat|Sincronizat/)
}
