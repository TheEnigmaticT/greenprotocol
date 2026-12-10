# Production quota release protection — candidate, not activated

## Contract and scope

Intended production database: **jjxvlofcnyiqrtvwccsq**. Staging is
**qqyzyezwlzvckjtggoes** and must never satisfy a production gate. No CLI-linked
project is consulted. This change contains no migration and performs no live
production query, provider configuration change, merge or release.

The separately owned repair is
`20261210000000_repair_registered_analysis_quota.sql`; its application is not
inferred from a migration filename or staging success. The gate checks actual
destination objects and behavior, not migration-ledger membership.

`verify-production-quota.sql` verifies the exact UUID/integer/text RPC, its
SECURITY DEFINER/service-only execution privileges, ledger existence and RLS.
It creates a fresh registered fixture inside a transaction, invokes admission
under `service_role` with **finite limit 1 and source human**, checks the run and
hashed quota receipt, and verifies the next call fails with exactly
`analysis quota exhausted`. Arbitrary reservation errors fail the gate. It rolls
back before returning the required receipt. Errors abort the transaction.

This is **transactional database admission acceptance**, not live HTTP E2E,
not a model/worker/pipeline test, and not evidence of tamper-proof accounting.
Existing `tests/release-smoke.spec.ts` only checks the public homepage. Existing
Vitest route tests mock Supabase. Neither proves destination quota readiness.

## Publish paths protected in source

* `release-production.yml`: the destination gate runs immediately before Cloud
  Run deployment, within the existing protected `production` Environment job.
  The named human approval is preserved. `release-contract` CI runs real
  disposable-PostgreSQL regressions; no production credential is used by PR CI.
* `package.json` and `vercel.json`: standard production Vercel builds gate before
  `next build`, independently of GitHub's post-merge release job. They assert the
  application's public Supabase URL targets the intended project. Preview/local
  builds do not receive or require production authority. Unknown Vercel
  environments fail closed. Both runners execute the same SQL bytes.

**Not activated / not complete operational protection:** repository changes do
not stop promotion of an already-built deployment, manual alias changes,
`--prebuilt` publication, dashboard overrides, old commits without this gate, or
schema changes between check and alias activation. No pre-merge production
schema status check is provisioned here. Do not claim every publish is protected
or production promotion is now approved. Provider-level restrictions and a
trusted, approved pre-promotion check are still required for those paths.

## Verified inventory and integration blockers

Read-only discovery found Vercel project `greenchemistryai`
(`prj_BwxtT2JvlPqjS1K1CU94nuqI7N3s`), GitHub link
`TheEnigmaticT/greenprotocol`, production branch `production`, automatic custom
domain assignment enabled, and no provider build-command override. The source
build command therefore covers new ordinary Git-triggered production builds
once this candidate is approved and merged. This is source/provider metadata,
not an exercised production publication.

Credential discovery found no repository secrets and only
`GCP_PRODUCTION_RELEASE_CREDENTIALS` and
`PRODUCTION_CHEMISTRY_SERVICE_TOKEN` in the production Environment. Existing
`scripts/verify-scisure-staging.py` has local Supabase Management API file,
keychain and environment credential paths; these are deliberately **not**
fallbacks for release automation. Vercel project metadata has no production
`SUPABASE_ACCESS_TOKEN` entry. Both new gates fail closed without that explicit
credential. No credentials were installed or copied.

Provisioning a Management API token into a web build environment requires an
explicit security/authority decision: it may grant broad database authority and
Vercel variables may also be available to runtime code. Do not silently copy a
local personal token into GitHub or Vercel. An alternative is an approved,
least-privilege trusted verifier service/receipt mechanism plus provider
publication controls. Until a selected mechanism is provisioned and exercised,
production builds/releases will be intentionally blocked by this candidate.

GitHub production Environment retains its named required reviewer and protected
branch policy. Production branch required checks include `release-contract`.
Opening a production-target PR runs `release-candidate.yml`, which builds and
deploys staging even for a draft. Therefore this work is local committed only;
no unapproved staging deployment was triggered by opening such a PR.

## Scope boundary

This is a schema/admission compatibility gate, not a change to the existing run-state authority model. Separate security-hardening findings are retained privately and require a coordinated application/database change. This candidate does not claim tamper-proof quota accounting.

## Verification and TDD

New SQL negative tests first failed against an absent gate (all six assertions
RED); the implemented gate then passed against a disposable PostgreSQL cluster
using the actual committed admission RPC body. Regressions cover absent RPC,
absent ledger, service execute denial, an injected limited-admission error, an
RPC that ignores the finite limit, and successful admission plus rollback of
fixture user/run/ledger rows. Fault-injection setup is explicitly checked.
Runner/workflow and web-build tests were also executed RED before implementation.

Commands:

```sh
python3 -m unittest discover -s tests -p 'test_quota_release*.py' -v
node --test tests/quota-release-web.test.mjs
npm ci
npm run test
npm run lint
npx tsc --noEmit
NEXT_PUBLIC_SUPABASE_URL=https://ci-placeholder.supabase.co \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-public-key npm run build
```

For Linux CI, `PG_BIN=/usr/lib/postgresql/16/bin`; macOS defaults to the existing
Homebrew PostgreSQL 17 installation. Clusters use fresh private Unix sockets,
no TCP listener, and discard inherited PG connection environment variables.
The local build uses CI placeholders and is not a production schema or live
HTTP E2E result. No chemistry-service implementation was changed or certified
by these release-gate tests.
