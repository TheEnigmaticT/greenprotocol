# Production quota release protection — verifier live, publication gates awaiting release

## Contract and scope

Intended production database: **jjxvlofcnyiqrtvwccsq**. Staging is
**qqyzyezwlzvckjtggoes** and must never satisfy a production gate. No CLI-linked
project is consulted. The release-gate clients perform no migration and submit
no caller SQL. Endpoint deployment, restricted token provisioning, protected
release and live verification are separate activation steps, not established by
these client tests.

The separately owned repair is
`20261210000000_repair_registered_analysis_quota.sql`; its application is not
inferred from a migration filename or staging success. The gate checks actual
destination objects and behavior, not migration-ledger membership.

Both clients POST to the fixed destination
`https://jjxvlofcnyiqrtvwccsq.supabase.co/functions/v1/release-quota-verifier`
with `Authorization: Bearer <QUOTA_VERIFIER_TOKEN>`,
`Content-Type: application/json` and body exactly `{}`. No caller SQL or arguments
are accepted by this client contract. There is no Management API transport or
personal credential fallback. Redirects are refused and requests have a
45-second deadline; transport, HTTP and JSON failures block publication.

The endpoint's dedicated token authorizes **one fixed rollback check only**;
it is not a database credential or general query capability. The server-owned
`gpc_verify_registered_quota_release()` RPC checks destination compatibility and
finite registered admission, rolls back its fixture, and returns the scalar
`quota_release_gate_passed`. Service-only RPC grants and server-side verifier
authorization must be deployed and verified as part of activation.

Clients require exactly this JSON object (key order is immaterial); unknown
fields, wrong values or types, missing fields and error responses are rejected:

```json
{"project_ref":"jjxvlofcnyiqrtvwccsq","check":"registered_quota_admission","version":1,"result":"quota_release_gate_passed"}
```

The existing `scripts/sql/verify-production-quota.sql` remains a separate
read-only regression fixture source for disposable PostgreSQL tests, not a
release-client transport payload.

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
  environments fail closed. Both runners require the same restricted verifier
  receipt; neither reads or sends the local SQL fixture.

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

Activation requires a dedicated `QUOTA_VERIFIER_TOKEN` in the GitHub
**production Environment** and Vercel **production only**, matched to the deployed
verifier. Do not install a personal Supabase Management API token in either
build/release environment. Existing GCP release credentials, required human
reviewer and production branch policy remain unchanged. PR CI uses mocks and
disposable databases without production authority.

Required activation sequence: deploy and verify the service-only rollback RPC
and fixed endpoint; provision the dedicated token in both production scopes;
exercise both clients against the actual endpoint; only then merge and proceed
through the protected release. Provisioning must precede the first ordinary
production build so the cutover does not strand builds. A successful local
mocked receipt is not proof of provisioning or live compatibility. Until these
steps have readback evidence, this remains a **candidate, not activated**.

GitHub production Environment retains its named required reviewer and protected
branch policy. Production branch required checks include `release-contract`.
PR #60 intentionally starts the existing staging candidate validation. The protected
production release remains a separate transition; no approval is supplied by this document.

### Live verifier acceptance

- Production migration `20261210010000` applied atomically with exact source recorded; existing migration-ledger rows unchanged. Readback verified service-only grants and the source SHA-256.
- Edge function `release-quota-verifier` version 1 is ACTIVE, with `verify_jwt=false` and its own mandatory opaque-token authentication. The database service credential remains within the Edge runtime.
- A fresh 256-bit verifier token was provisioned and read back in production-only Vercel and GitHub Production settings; no Management API credential was installed in either environment.
- Live unauthorized request returned 401; authenticated caller SQL was rejected with 400; the fixed operation returned the exact expected 200 receipt. Both actual Python and Node release clients passed against the live endpoint. Fixture absence was read back.
- These checks establish a working restricted verifier, not yet activation of the repository build/deploy gates. That requires PR #60 passing and completing the protected publication path.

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
The restricted-client replacement was separately exercised RED against the old
Management API clients, then GREEN: Python runner/workflow plus existing real
PostgreSQL gate tests, Node web-gate tests and the Vitest application suite.
Coverage includes fixed destination/body/credential, exact typed receipt,
wrong target, missing dedicated token despite other credentials, HTTP/network/
timeout/JSON rejection, and redirect refusal. Endpoint/RPC live activation is
not established by this client verification.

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
