import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verifyWebBuild } from '../scripts/verify-web-production-quota.mjs'

const project = 'jjxvlofcnyiqrtvwccsq'
const env = { VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: `https://${project}.supabase.co`, QUOTA_VERIFIER_TOKEN: 'restricted-test-token', SUPABASE_ACCESS_TOKEN: 'never-send-this' }
const receipt = { project_ref: project, check: 'registered_quota_admission', version: 1, result: 'quota_release_gate_passed' }
const response = value => ({ ok: true, json: async () => value })

test('production refuses missing scoped credential even if management credential exists', async () => {
  for (const token of [undefined, '', '   ']) {
    let calls = 0
    await assert.rejects(verifyWebBuild({ ...env, QUOTA_VERIFIER_TOKEN: token }, async () => { calls++ }), /QUOTA_VERIFIER_TOKEN/)
    assert.equal(calls, 0)
  }
})

test('wrong or missing production application project fails before network', async () => {
  for (const url of [undefined, 'https://qqyzyezwlzvckjtggoes.supabase.co', `${env.NEXT_PUBLIC_SUPABASE_URL}/`]) {
    let calls = 0
    await assert.rejects(verifyWebBuild({ ...env, NEXT_PUBLIC_SUPABASE_URL: url }, async () => { calls++ }), /production project/)
    assert.equal(calls, 0)
  }
})

test('fixed verifier endpoint gets only scoped token and empty body with deadline and no redirects', async () => {
  let calls = 0
  await verifyWebBuild(env, async (url, options) => {
    calls++
    assert.equal(url, `https://${project}.supabase.co/functions/v1/release-quota-verifier`)
    assert.equal(options.method, 'POST')
    assert.deepEqual(options.headers, { Authorization: 'Bearer restricted-test-token', 'Content-Type': 'application/json' })
    assert.equal(options.body, '{}')
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.signal.aborted, false)
    return response(receipt)
  })
  assert.equal(calls, 1)
})

test('receipt requires exact object keys and values but not key order', async () => {
  await verifyWebBuild(env, async () => response(Object.fromEntries(Object.entries(receipt).reverse())))
  for (const value of [[], null, 'quota_release_gate_passed', { result: receipt.result },
    { ...receipt, extra: true }, { ...receipt, error: 'denied' },
    { ...receipt, project_ref: 'other' }, { ...receipt, check: 'other' },
    { ...receipt, version: true }, { ...receipt, version: '1' }, { ...receipt, result: 'failed' }]) {
    await assert.rejects(verifyWebBuild(env, async () => response(value)), /receipt/)
  }
})

test('HTTP, network, timeout and invalid JSON fail closed without response or credential details', async () => {
  const transports = [
    async () => ({ ok: false, status: 403, json: async () => { throw Error('body should not be read') } }),
    async () => { throw Error('secret-detail') },
    async () => { throw new DOMException('secret-detail', 'TimeoutError') },
    async () => ({ ok: true, json: async () => { throw Error('secret-detail') } }),
  ]
  for (const transport of transports) {
    await assert.rejects(verifyWebBuild(env, transport), error => {
      assert.match(error.message, /blocked/)
      assert.doesNotMatch(error.message, /secret-detail|restricted-test-token|never-send-this/)
      return true
    })
  }
})

test('staging and local builds need no production authority; unknown Vercel environment fails', async () => {
  await verifyWebBuild({}, () => { throw Error('network reached') })
  await verifyWebBuild({ VERCEL: '1', VERCEL_ENV: 'preview' }, () => { throw Error('network reached') })
  await assert.rejects(verifyWebBuild({ VERCEL: '1' }), /environment/)
})

test('standard and Vercel builds invoke gate before compilation; no legacy transport', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)))
  assert.equal(pkg.scripts.build, 'node scripts/verify-web-production-quota.mjs && next build')
  assert.equal(vercel.buildCommand, 'npm run build')
  const source = readFileSync(new URL('../scripts/verify-web-production-quota.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /SUPABASE_ACCESS_TOKEN|verify-production-quota\.sql|api\.supabase\.com/)
  assert.match(source, /AbortSignal.timeout\(45000\)/)
})
