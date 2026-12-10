#!/usr/bin/env node
// Vercel production auto-builds do not wait for GitHub Environment approval.
// Gate them independently before compilation/publication; do not obtain secrets
// from local stores or silently fall back to staging/unlimited-account checks.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const project = 'jjxvlofcnyiqrtvwccsq'

export async function verifyWebBuild(env = process.env, transport = fetch) {
  if (env.VERCEL_ENV !== 'production') {
    if (env.VERCEL === '1' && !['preview', 'development'].includes(env.VERCEL_ENV)) {
      throw Error('Unknown Vercel environment; build blocked')
    }
    return
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL !== `https://${project}.supabase.co`) {
    throw Error('Application does not target the intended production project; build blocked')
  }
  if (!env.SUPABASE_ACCESS_TOKEN?.trim()) {
    throw Error('Production SUPABASE_ACCESS_TOKEN is required; build blocked (provisioning requires approval)')
  }
  const response = await transport(`https://api.supabase.com/v1/projects/${project}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: readFileSync(new URL('./sql/verify-production-quota.sql', import.meta.url), 'utf8') }),
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) throw Error(`Production quota database/API check failed (HTTP ${response.status}); build blocked`)
  const receipt = await response.json()
  if (JSON.stringify(receipt) !== JSON.stringify([{ result: 'quota_release_gate_passed' }])) {
    throw Error('Production quota rollback-completed receipt missing; build blocked')
  }
  console.log(`PASS production=${project}: schema + limited admission rolled back (not HTTP E2E)`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyWebBuild().catch(error => {
    // Do not log response bodies or tokens.
    console.error(`Production web quota gate failed: ${error.message}`)
    process.exitCode = 1
  })
}
