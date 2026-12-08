# Password recovery implementation plan

> **For Hermes:** Execute with strict test-driven-development; no publication or live auth operations.

**Goal:** Request a recovery email and change a password only in a verified recovery session.
**Architecture:** Supabase SSR PKCE request and recovery callback; signed, HttpOnly 15-minute recovery grant bound to the verified user/session ID. Server-side update endpoint validates passwords and grant, updates through Supabase, then clears grant and signs out locally. No client-selected redirects.
**Tech Stack:** Next.js 16, Supabase SSR 0.8 / auth-js, Vitest, Playwright.

1. Write route behavior tests first against existing callback: recovery must go to the password form, not claim success. Record behavioral RED before changes.
2. Add tests for request anti-enumeration, fixed callback, callback failures and non-recovery exchanges, grant tamper/expiry/session isolation, validation, update failure and success, CSRF, and existing signup/login callback behavior. Record RED before implementation.
3. Implement server recovery helpers and routes. Run targeted GREEN and complete Vitest regression suite.
4. Write local-only browser tests for absent request/reset UI, record RED, then implement accessible branded forms and login link. Mock provider only at a local HTTP server (never production); run browser flows and capture screenshots.
5. Run actual lint, TypeScript and production build. Record limitations and provider configuration prerequisites. Inspect publication triggers but do not push, PR or deploy.
6. Commit only isolated worktree changes; leave original checkout untouched.

Security configuration: new server-only PASSWORD_RECOVERY_SECRET (32+ characters) signs the grant; NEXT_PUBLIC_SITE_URL is the exact trusted application origin for redirects and POST origin checks. No configuration is changed by this task. Missing configuration fails closed.
