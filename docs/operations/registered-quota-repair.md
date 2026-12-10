# Registered web-analysis quota repair

## Incident and scope

Production web analysis called `gpc_reserve_registered_analysis_run(uuid,integer,text)` while its database had neither that RPC nor the registered quota ledger. Staging had the SciSure migration family; production did not. Unlimited internal accounts bypassed the call, so their successful runs did not qualify ordinary-user admission. PDF extraction was not the failing boundary.

Authorized scope: install only web quota admission dependencies in production project `jjxvlofcnyiqrtvwccsq`, preserve existing usage, do not install SciSure, deploy no unrelated application code. CLI linkage was separately verified as staging (`qqyzyezwlzvckjtggoes`) and was not used for writes.

## Source and application

Apply only `supabase/migrations/20261210000000_repair_registered_analysis_quota.sql`, atomically with its truthful migration-ledger source entry. Explicit project-scoped Management API access, advisory migration lock, 3-second lock timeout and 30-second statement timeout are required. Never use broad `supabase db push` here. Never mark absent integration migrations as applied.

The migration no-ops an already-present healthy ledger/RPC (including staging) rather than backfilling potentially job-only SciSure receipts. It refuses integration-without-ledger states. Future SciSure deployment must explicitly reconcile its earlier CREATE TABLE and foreign-key definitions with this repair; it remains unprovisioned in production.

## Safety and acceptance

- First observed RED: database acceptance raised `missing registered analysis reservation RPC`.
- BEGIN/ROLLBACK rehearsal exercised the exact source and migration-ledger insertion, ordinary first admission, ten successful reservations, eleventh refusal, failed-run release, completed-state sync, RLS and service-only RPC grants.
- Revised rehearsal executes migration twice, asserts exact historic receipt count and rolls back all fixtures/schema/ledger entries.
- Fence analysis/run writes atomically and refuse running requests newer than ten minutes (twice route maxDuration). Four pre-existing abandoned running rows dated September remain charged; no existing status or allowance is reset.
- Backup: private schema/ledger snapshot and usage identifiers/statuses, not chemistry payloads. Provider reports a completed physical backup dated 2026-12-10; PITR disabled. Restore was not exercised.
- Guarded rollback SQL refuses after any new admission; it must never discard post-repair usage. Rolling back restores the broken pre-repair admission state, not a functional fallback.
- `tests/sql/registered-quota-production-repair.sql` MUST be called inside BEGIN/ROLLBACK; it is database acceptance, not user-authenticated HTTP E2E.

## Scope limitations

This is an availability/schema repair, not a change to account permissions or the existing run-state trust model. Security-hardening findings are retained in private incident evidence for a separate scoped change.

Release qualification must check the actual destination schema and limited-account admission, independently from unlimited-account scientific sentinels. Database acceptance and HTTP user-path E2E are distinct evidence.

## Verified production outcome

The exact committed SQL was applied transactionally with one truthful migration-ledger row. Readback verified its source hash, RLS, RPC availability through PostgREST, and 164 preserved historical receipts (154 saved analyses plus 10 unlinked runs). All 274 pre-existing analysis/run rows remained unchanged.

A disposable, newly provisioned ordinary account authenticated through the supported password sign-in flow and submitted a protocol to the production `/api/analyze` route. The response was HTTP 200 SSE with a terminal `result`; database readback confirmed a completed saved analysis and matching completed quota receipt. This verifies analysis admission for a new limited account; it does not test confirmation-email delivery. The owned fixture account, analysis, run, traces, snapshot and quota receipt were removed after private evidence archival, and absence was read back. The production web deployment remained `dpl_7zZDupQkYjZLVsh4VcK79kNdZkNk`; no web or chemistry deployment was performed.
