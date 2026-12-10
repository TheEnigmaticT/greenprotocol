#!/usr/bin/env node
// Vercel production auto-builds do not wait for GitHub Environment approval.
// Gate them independently before compilation/publication; do not obtain secrets
// from local stores or silently fall back to staging/unlimited-account checks.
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
  if (!env.QUOTA_VERIFIER_TOKEN?.trim()) {
    throw Error('Production QUOTA_VERIFIER_TOKEN is required; build blocked')
  }
  let receipt
  try {
    const response = await transport(`https://${project}.supabase.co/functions/v1/release-quota-verifier`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.QUOTA_VERIFIER_TOKEN}`, 'Content-Type': 'application/json' },
      body: '{}',
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    })
    if (!response.ok) throw Error('Verifier HTTP rejection')
    receipt = await response.json()
  } catch {
    // Never emit transport exceptions, response bodies, headers or tokens.
    throw Error('Production quota verifier request failed; build blocked')
  }
  const expected = {
    project_ref: project,
    check: 'registered_quota_admission',
    version: 1,
    result: 'quota_release_gate_passed',
  }
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)
      || Object.keys(receipt).length !== Object.keys(expected).length
      || !Object.entries(expected).every(([key, value]) => Object.hasOwn(receipt, key) && receipt[key] === value)) {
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
