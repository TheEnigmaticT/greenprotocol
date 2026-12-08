import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: './tests', testMatch: 'password-reset.spec.ts', workers: 1,
  outputDir: `${process.env.PASSWORD_RESET_ARTIFACTS || 'test-results/password-reset-review'}/playwright-results`,
  use: { baseURL: 'http://localhost:3217', trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    { command: 'node tests/fixtures/password-reset-provider.mjs', url: 'http://localhost:54329/health', reuseExistingServer: false },
    { command: 'npm run dev -- --port 3217', url: 'http://localhost:3217/login', reuseExistingServer: false,
      env: { NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54329', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-mocked-provider-not-a-real-key', NEXT_PUBLIC_SITE_URL: 'http://localhost:3217', PASSWORD_RECOVERY_SECRET: 'local-mock-secret-not-for-production-123456' } },
  ],
})
