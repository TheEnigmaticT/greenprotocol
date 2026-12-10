import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'


const script = new URL('../scripts/verify-web-production-quota.mjs', import.meta.url)
const load = async () => {
  assert.ok(existsSync(script), 'web production build gate is missing')
  return import(script.href)
}

test('production web build refuses absent credential before network', async () => {
  const { verifyWebBuild } = await load()
  let calls = 0
  await assert.rejects(verifyWebBuild({ VERCEL: '1', VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://jjxvlofcnyiqrtvwccsq.supabase.co' }, async () => { calls++ }), /SUPABASE_ACCESS_TOKEN/)
  assert.equal(calls, 0)
})

test('wrong production application project fails before network', async () => {
  const { verifyWebBuild } = await load()
  await assert.rejects(verifyWebBuild({ VERCEL: '1', VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://qqyzyezwlzvckjtggoes.supabase.co', SUPABASE_ACCESS_TOKEN: 'test' }, () => { throw Error('network reached') }), /production project/)
})

test('production web gate uses same transactional admission SQL and exact receipt', async () => {
  const { verifyWebBuild } = await load()
  const env = { VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://jjxvlofcnyiqrtvwccsq.supabase.co', SUPABASE_ACCESS_TOKEN: 'test' }
  let calls = 0
  const transport = async (url, options) => {
    calls++
    assert.equal(url, 'https://api.supabase.com/v1/projects/jjxvlofcnyiqrtvwccsq/database/query')
    assert.equal(JSON.parse(options.body).query, readFileSync(new URL('../scripts/sql/verify-production-quota.sql', import.meta.url), 'utf8'))
    return { ok: true, json: async () => [{ result: 'quota_release_gate_passed' }] }
  }
  await verifyWebBuild(env, transport)
  assert.equal(calls, 1)
  await assert.rejects(verifyWebBuild(env, async () => ({ ok: false, status: 400 })), /blocked/)
  await assert.rejects(verifyWebBuild(env, async () => ({ ok: true, json: async () => [] })), /receipt/)
})

test('staging and local builds need no production authority; unknown Vercel environment fails', async () => {
  const { verifyWebBuild } = await load()
  await verifyWebBuild({}, () => { throw Error('network reached') })
  await verifyWebBuild({ VERCEL: '1', VERCEL_ENV: 'preview' }, () => { throw Error('network reached') })
  await assert.rejects(verifyWebBuild({ VERCEL: '1' }), /environment/)
})

test('all standard builds and Vercel builds invoke gate before next build', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)))
  assert.equal(pkg.scripts.build, 'node scripts/verify-web-production-quota.mjs && next build')
  assert.equal(vercel.buildCommand, 'npm run build')
})
