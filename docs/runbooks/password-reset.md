# Password recovery: implementation and release review

## Scope

Local implementation only. No deploy, push, PR, email, provider configuration change, or real account mutation was performed. Browser evidence uses a deterministic HTTP auth provider double bound to localhost:54329, not Supabase. Screenshots visibly label this distinction.

Routes:
- `/login` links to `/forgot-password`.
- `POST /api/auth/password-reset` validates email and calls Supabase SSR `resetPasswordForEmail` with a fixed `/auth/recovery` redirect.
- `/auth/recovery` accepts recovery token hashes or PKCE recovery codes. The existing `/auth/callback` also handles recovery links without claiming password-save success.
- `/reset-password` renders the new-password form only with a valid recovery grant/session.
- `POST /api/auth/update-password` revalidates recovery authorization, validates password confirmation and 12–128-character length, then calls `updateUser`. Success is shown only after that call succeeds.

## Configuration prerequisites (NOT changed by this work)

Before any separately authorized staging rollout, provide:

1. Existing `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for that environment.
2. `NEXT_PUBLIC_SITE_URL`: the **exact trusted application origin**, without a subpath/query/fragment. HTTPS is required except HTTP localhost/127.0.0.1. It is used for redirects and strict POST Origin validation. Preview and staging hosts need their own correctly scoped value; do not reuse the production origin for previews.
3. `PASSWORD_RECOVERY_SECRET`: a new **server-only random secret of at least 32 characters**, stable across instances of the same environment. Never expose it using a `NEXT_PUBLIC_` variable. Rotation invalidates outstanding recovery grants. Production must not reuse the obvious synthetic fixture secrets in tests.
4. In Supabase, separately review the Site URL and exact redirect allowlist entry `<origin>/auth/recovery`; do not add broad wildcard domains. No changes have been made here.
5. Review the recovery email template. Standard Supabase `{{ .ConfirmationURL }}` links should deliver a PKCE code to the configured redirect; this requires the requesting browser's PKCE verifier cookie. A server-verifiable token-hash template can instead use `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` for cross-browser links. Existing explicit `<origin>/auth/callback?token_hash=...&type=recovery` links are supported. Fragment-only implicit links are intentionally refused; request a fresh compatible link.
6. Confirm SMTP delivery, sender branding, provider OTP expiry, password policy, and provider rate limits/abuse controls in staging. This implementation uses provider rate limiting, not a new distributed application limiter or CAPTCHA. If Supabase CAPTCHA is enabled, a token-collection UX must be added before rollout.

Missing signing configuration prevents reset requests (503) and grants fail closed. Incompatible email templates, disabled SMTP, or a wrong redirect allowlist cannot be validated by the local mock suite.

## Security and session semantics

- The application recovery grant is HMAC-signed, HttpOnly, SameSite=Lax, Secure on HTTPS, and expires after 15 minutes. It is bound to both user ID and provider session ID, so an unrelated signin session (including the same user's different session) cannot use it.
- `getSession` is used only to retrieve the access token, not to trust its user object. The exact token is checked with provider `getUser` before accepting the grant. Session identity claims are compared only alongside that provider verification; they are not standalone authentication.
- PKCE recognition uses the installed SDK's local verifier suffix `PASSWORD_RECOVERY`; this is local flow provenance, **not a provider-signed recovery-type claim**. Token-hash verification explicitly uses provider recovery OTP type. A malicious already-authenticated client can use Supabase's own password-update API under provider policy; the application grant is not a stronger provider-wide authorization policy.
- Ordinary login sessions cannot unlock this application's reset endpoint merely by visiting the reset page or adding query parameters. Supabase itself still allows authenticated password changes according to its own policy; this UI gate does not alter provider authorization.
- All POSTs require the configured exact Origin plus JSON content type. Recovery never follows `next`; recovery redirects use the configured origin, not a caller-controlled Host or destination. Callback redirects suppress referrers and caching.
- Missing, expired, already-used links and provider exchange failures lead to a fresh-link prompt. The actual one-time email-token lifecycle is enforced by Supabase and still needs real staging verification. The mock only demonstrates the application's handling of provider accept/reject responses.
- Successful save clears the browser's recovery grant and requests `signOut({scope: 'local'})`. Other devices are **not** signed out. If cleanup fails, the UI states that the password was saved but sign-out failed; it does not claim a failed password save. Existing access tokens may remain valid until provider expiry. The signed grant is not a server-side revocation ledger: a stolen grant plus its matching still-valid session is subject to the 15-minute window; do not treat cookie clearing as cryptographic revocation of copied tokens.
- Provider rejection, unknown email, throttling and thrown request errors share the same anonymous response body/status. This is response-level anti-enumeration, not a constant-time guarantee. Generic request success does not promise actual email delivery.
- Passwords, tokens and provider error details are not logged or echoed. No service-role credentials are required.

## Repeatable local verification

From the isolated worktree:

```sh
npm ci --ignore-scripts
npm test
npm run lint
npx tsc --noEmit
NEXT_PUBLIC_SUPABASE_URL=https://ci-placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-public-key NEXT_PUBLIC_SITE_URL=https://review.example.test PASSWORD_RECOVERY_SECRET=local-build-placeholder-not-production-secret npm run build
npx playwright install chromium
PASSWORD_RESET_ARTIFACTS=/Users/ct-mac-mini/.hermes/cache/scratch/password-reset-review npx playwright test --config playwright.password-reset.config.ts
```

The dedicated Playwright config starts only local servers with explicit fake provider keys and never uses production environment files. It does not reuse an existing server. The test provider does not send mail or persist accounts. Do not run the provider fixture as a deployed service. The default shared Playwright configuration is not used for these auth proofs.

Evidence directory: `/Users/ct-mac-mini/.hermes/cache/scratch/password-reset-review/`.
- `01-callback-RED.log`: original behavioral failure, incorrect premature success redirect.
- `02-callback-RED.log`: shared PKCE recovery and token-type regression failures; includes one missing-new-module failure.
- `04-mixed-input-RED.log`: mixed token/code recovery bypass reproduced before correction.
- `05-route-contracts-before-implementation.log`: test-first API contracts; missing-module failures, **not** proof of individual branch behavior.
- `07-browser-behavioral-RED.log`: actual missing-link/missing-page and HTTP 404 endpoint failures before implementation. Initial `06` also recorded a missing Playwright browser; Chromium was then installed and the real behavioral RED rerun.
- `10-extra-browser-RED.log`: false query-string success and actual SDK PKCE recovery failure. The SDK stores `/PASSWORD_RECOVERY`, not `/recovery`; the initial unit fixture was corrected after inspecting the installed SDK. A separate Next.js route-announcer locator ambiguity was repaired without weakening the assertions.
- `16-security-RED.log`: trusted-origin, response-header and missing-secret failures before hardening.
- Final GREEN, build/lint/typecheck and index-snapshot verification logs are retained alongside these.
- `request-form-MOCKED.png`, `new-password-form-MOCKED.png`: browser-rendered review screenshots, visibly labeled local/mocked/no email sent.

TDD was test-first with original behavioral REDs above; do not represent the missing-module API contract failures or later characterization coverage as individual behavioral REDs. No mutation test was substituted for the historical RED evidence.

## Publication hazards

Repository workflow inspection:
- Push to `main`: CI.
- PR targeting `main` or `production`: CI.
- PR targeting `production`: release-candidate workflow **deploys staging chemistry** and runs deployed staging checks.
- Push to `production`: production release deployment.
- Staging dispatch: manual and main-only.

`vercel.json` declares a cron but does not prove the project has no Git-connected preview/production deployment triggers. Hosting integration settings were not queried or changed. A branch push/PR must therefore be separately authorized and assessed by the release owner. No remote publication was performed.

## Verification boundaries

Final exact-index verification: **107 Vitest files / 1,068 tests passed**, including **45 auth tests**; **8 local mocked Playwright tests passed**. ESLint exited 0 with 13 inherited warnings, TypeScript exited 0, and the production build succeeded. The initial index-snapshot build failed because Turbopack rejects a node_modules symlink outside its root; dependencies were installed inside the snapshot and the real build rerun successfully (logs `23` and `25`). No application build workaround was introduced. Screenshots were visually inspected for legibility and clipping.

The web suite, TypeScript, lint and Next production build are the applicable checks for this auth-only change. Chemistry/Python suites and deployed staging smoke were not run. This is not proof of email deliverability, real Supabase recovery exchange, live password-policy behavior, production runtime configuration, or a deployment. Dependency installation reports pre-existing audit vulnerabilities; no dependency upgrade was bundled into this auth patch. Lint retains existing warnings and Next reports the existing middleware-to-proxy deprecation.
