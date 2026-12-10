# Password reset: production release gate

## Candidate and scope

This is a narrow production-based cherry-pick of `61afbd6c091dbbc88f87efde919f651b1e6e83e1` and `38a24ce74dd4a070c7586150e62e5707ca45c376`, not a promotion of all main work. Base: `294eced80adad5a510824a3b32d72c8f3b203f05`. Recovery application and test files are byte-identical to the reviewed staging candidate `38a24ce`. Production-only lineage, release controls, chemistry source and model bindings are preserved. Added email HTML is a versioned configuration artifact, not an automatically installed template.

The original implementation and branding runbooks describe historical local/staging work; their no-publication statements and test counts are historical, not this PR's current release status. In particular, the branding runbook's SMTP observations concern staging only.

## Read-only preflight

- Vercel project `greenchemistryai` / `prj_BwxtT2JvlPqjS1K1CU94nuqI7N3s` deploys production from `production`; Git previews are enabled. A source-branch push can create a preview, not a production release. This branch has no branch-scoped recovery env configuration, so an automatic preview is not an operational password-reset acceptance environment.
- Production env metadata has **no** `PASSWORD_RECOVERY_SECRET` or `NEXT_PUBLIC_SITE_URL`. Only staging preview/main has these keys. No production values were written or pulled.
- Production Supabase: `jjxvlofcnyiqrtvwccsq`; Site URL `https://www.greenchemistry.ai`. Apex `/login` redirects to www, which serves 200.
- Existing redirect allowlist: `https://www.greenchemistry.ai/**,https://greenchemistry.ai/**,http://localhost:3000/**`. These inherited wildcards were not changed; the exact canonical recovery destination must be deliberately reviewed before activation.
- Existing custom SMTP: `mail.privateemail.com`, sender `Greenchemistry.ai Bot` / `bots@greenchemistry.ai`, email rate limit 30/hour; OTP expiry 3600 seconds; CAPTCHA disabled. Configuration does not prove inbox delivery or sender authentication.
- Existing recovery subject: `Reset Your Password`; body uses `ConfirmationURL`, not `TokenHash`/`RedirectTo`. Thus the committed branded token-hash template is **not installed in production**.
- Staging website remains deployment `dpl_4Gen9zUJnpVWPqoABs7sjuKH9ZaC`, source `38a24ce`. Production baseline website is `dpl_G4sz6ajhKqHV9KGLPw9XMVVRU6LG`, source `294eced`.

## BLOCKED: prerequisites before merge/activation

1. Obtain separate authorization for production configuration and release. Do not merge this PR or enable auto-merge as part of PR preparation.
2. Configure production-only `NEXT_PUBLIC_SITE_URL=https://www.greenchemistry.ai` and a newly generated server-only `PASSWORD_RECOVERY_SECRET` of at least 32 random characters. Keep the secret stable across instances and separate from staging; never use test placeholders. Read back key scope/presence without displaying the secret. Deploy only after provisioning: absent signing configuration makes reset requests return 503; absent site origin also breaks recovery routes.
3. Keep the application, Supabase Site URL and approved redirect destination on the same canonical www origin. Add/review the exact `https://www.greenchemistry.ai/auth/recovery` destination. Strict POST Origin checks and host-only cookies mean a working www flow does not prove an independently served apex flow. Preserve the existing apex-to-www redirect and verify recovery redirects/query parameters and browser form origin after release.
4. Separately authorize recovery subject `Reset your GreenChemistry.ai password` and `supabase/templates/recovery.html` in production Supabase. Preserve `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=recovery` in both links. One-hour copy requires provider expiry to remain 3600 seconds. Snapshot privately, PATCH only those two intended fields, then GET/read back exact subject/template and compare all settings for unrelated drift. Do not blindly restore a complete auth configuration. Standard ConfirmationURL/PKCE links require the requesting browser's verifier cookie; token-hash links are intended for cross-browser recovery. Real token consumption remains unverified.
5. Reconfirm existing SMTP sender authorization, domain authentication, limits and password policy without sending. Do not replace sender, change DNS, or enable CAPTCHA without separate scope; CAPTCHA would require additional UI work.
6. Require all existing protected checks and the named human production approval. Do not weaken protection or approve on Trevor's behalf. Git-connected Vercel website publication and approval-gated chemistry deployment are distinct: merging production can publish the website before chemistry approval, so configuration must precede merge.
7. Only after separate production release authorization, confirm the intended recipient identity/address with the owner, submit one reset email, and verify inbox receipt, branded sender/subject/body, canonical destination, successful private password save, grant clearing, sign-in with the new password, and expired/reused-link refusal. Never collect passwords or recovery tokens in chat. This PR preparation sends no email and mutates no account.

## Tests on the consolidated production-based candidate

Executed in the isolated production candidate worktree with its own `npm ci --ignore-scripts` dependencies:

- `npm test`: 107 files, **1068 passed**.
- `npx playwright test --config playwright.password-reset.config.ts`: **15 passed**, synthetic loopback-only provider; no real email/accounts.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed, zero errors, 13 inherited warnings outside auth-owned files.
- `npm run build` with synthetic public Supabase config, review origin and local placeholder signing secret: passed.

Logs are private local evidence under `/Users/ct-mac-mini/.hermes/cache/scratch/password-reset-production-*.log`. The earlier staging run also covered two existing auth browser tests (17 total); this consolidated run selected the dedicated 15-case recovery suite. Unit coverage preserves ordinary signup/email confirmation and normal signin-code return behavior. This is not live Supabase/email acceptance. No independent child reviewer was available in this delegated run; the consolidated source was manually reviewed against recovery/session, token-type, origin and callback compatibility invariants.

## Automatic PR effects and controls

A PR targeting production runs CI and `release-candidate.yml`, including staging chemistry image build/deploy/sentinel and staging web smoke. Draft status does not suppress those events. Current staging revision `gcai-chemistry-00016-47w` serves 100%; readback matches the workflow's `GCAI_ENGINE_CANDIDATE=1`, Qwen `qwen/qwen3.8-27b`, OpenRouter endpoint and the four existing staging secret bindings. No model/provider rebinding is introduced. Staging Environment allows main and `refs/pull/*/merge`; head-branch policy may block candidate jobs, which must be reported rather than bypassed. Opening this PR may advance the staging chemistry revision; it does not re-alias the existing staging website.

Production push/deployment is not part of this work. Production protection requires web-quality, web-test, web-build, chemistry-test, release-contract, build-staging-image, staging-sentinel and staging-e2e, with strict base freshness and admin enforcement. Production Environment reviewer remains `TheEnigmaticT`.

## Rollback

Before activation, record the current production deployment/source and privately snapshot only the relevant config fields. Roll back application changes through a revert PR to the known-good production baseline; do not force-push production or deploy a random worktree. Restore any authorized recovery subject/template change using only its two saved fields, read back exact results, and do not replay all auth settings. Secret rotation invalidates outstanding application grants and is a separate authorized action. A rollback does not revoke already-issued provider access tokens or reverse a successfully saved password. Preserve the previous website deployment for an explicitly authorized provider rollback if needed.
