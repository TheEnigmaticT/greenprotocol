import { test, expect, type Page } from '@playwright/test'
const artifacts = process.env.PASSWORD_RESET_ARTIFACTS || 'test-results/password-reset-review'
async function screenshot(page: Page, name: string) {
  await page.evaluate(() => {
    const badge = document.createElement('div')
    badge.id = 'mock-proof-label'
    badge.textContent = 'LOCAL REVIEW · MOCKED AUTH PROVIDER · NO EMAIL SENT'
    badge.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;text-align:center;font:12px sans-serif;background:#fff3cd;color:#533f03;padding:8px;z-index:99999;border:1px solid #d4af37'
    document.body.appendChild(badge)
  })
  await page.screenshot({ path: `${artifacts}/${name}`, fullPage: true })
  await page.locator('#mock-proof-label').evaluate(element => element.remove())
}
test('request form and generic response (LOCAL MOCK PROVIDER)', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await page.getByLabel('Email address').fill('review@example.test')
  await screenshot(page, 'request-form-MOCKED.png')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('status')).toContainText('If an account exists')
})
test('server request and update boundaries exist', async ({ request }) => {
  const res = await request.post('/api/auth/password-reset', { headers: { origin: 'http://localhost:3217' }, data: { email: 'review@example.test' } })
  expect(res.status()).toBe(200)
  const denied = await request.post('/api/auth/update-password', { headers: { origin: 'http://localhost:3217' }, data: { password: 'new-password-123', confirmPassword: 'new-password-123' } })
  expect(denied.status()).toBe(401)
})
test('missing recovery link never exposes an editable password form', async ({ page }) => {
  await page.goto('/reset-password')
  await expect(page.getByRole('heading', { name: 'Request a new reset link' })).toBeVisible()
  await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0)
})
test('verified mock recovery can update password then cannot reuse grant', async ({ page }) => {
  await page.goto('/auth/recovery?token_hash=local-review&type=recovery')
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('local review password 123')
  await page.getByLabel('Confirm new password').fill('local review password 123')
  await screenshot(page, 'new-password-form-MOCKED.png')
  await page.getByRole('button', { name: 'Save new password' }).click()
  await expect(page.getByRole('status')).toContainText('Your password has been updated')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Request a new reset link' })).toBeVisible()
})

test('query string alone cannot claim a successful password reset', async ({ page }) => {
  await page.goto('/login?message=reset')
  await expect(page.getByText('Password reset successful.', { exact: false })).toHaveCount(0)
})
test('PKCE recovery with real SSR verifier cookie (LOCAL MOCK)', async ({ page }) => {
  await page.goto('/forgot-password')
  await page.getByLabel('Email address').fill('review@example.test')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('status')).toContainText('If an account exists')
  await page.goto('/auth/recovery?code=local-code&next=https://evil.test')
  await expect(page).toHaveURL('http://localhost:3217/reset-password')
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible()
})
test('expired provider link and fragment-only legacy link fail closed', async ({ page }) => {
  await page.goto('/auth/recovery?token_hash=expired&type=recovery')
  await expect(page.getByRole('heading', { name: 'Request a new reset link' })).toBeVisible()
  await page.goto('/reset-password#access_token=untrusted&type=recovery')
  await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0)
})
test('password mismatch and provider rejection never show success', async ({ page }) => {
  await page.goto('/auth/recovery?token_hash=local-review&type=recovery')
  await page.getByLabel('New password', { exact: true }).fill('local review password 123')
  await page.getByLabel('Confirm new password').fill('different password 123')
  await page.getByRole('button', { name: 'Save new password' }).click()
  await expect(page.locator('p[role=alert]')).toContainText('both passwords match')
  await page.getByLabel('Confirm new password').fill('local review password 123')
  await page.route('**/api/auth/update-password', route => route.fulfill({ status: 400, json: { error: 'Unable to save this password.' } }))
  await page.getByRole('button', { name: 'Save new password' }).click()
  await expect(page.locator('p[role=alert]')).toContainText('Unable to save')
  await expect(page.getByRole('status')).toHaveCount(0)
})
