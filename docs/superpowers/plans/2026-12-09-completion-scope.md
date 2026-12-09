# Completion scope implementation plan

> REQUIRED: execute sequentially with test-driven-development; independent review at the end.

**Goal:** Hoàn thành đủ khu vực/dây chuyền mới hoàn thành VMP.
**Architecture:** Nullable item JSONB + strict validator/aggregate + scoped RPC + guard trigger before existing computed flags; React editor integrated into existing modal; parent canonical statuses serve every report.
**Stack:** PostgreSQL 17, Supabase RPC, React/TypeScript, node:test, headless Chromium.

## Tasks / shared state
- [x] 1. Write unit and SQL RED cases before implementation. Own tests/unit/completion-scope.test.mjs and tests/sql/completion-scope.sql. Reproduce one of two sites complete while stale parent says done. Use dedicated vmp_completion_scope_20261209 clone, transaction rollback fixtures; never production SQL tests.
- [x] 2. Sequential DB work in supabase/migrations/20261209100000_completion_scope.sql. Strict JSON shape and date chain; manager roster/exclusions and field-level date rights; Source-first locking and mandatory version; trigger recomputes parent only on scope changes and rejects inconsistent direct writes; atomic scoped audit. Append reviewed inventory entries, preserve dashboard filtering. Verify one/two sites, exclusion/all-excluded, date inversion/future/invalid, stale/concurrent writes and role denials with no data delta.
- [x] 3. src/features/progress/completionScopeModel.ts validates/aggregates client snapshot; API isolated in completionScopeApi.ts. Integrate VMP completion guard in src/lib/vmpDeadlineModel.ts and n8nAdapter.ts. Do not let stale st=done/date flags override known incomplete scope.
- [x] 4. src/features/progress/CompletionScopeEditor.tsx and CSS; wire into ProgressEditModal.tsx. Load on item change; abort/ignore stale responses; fail closed permission; hide detail when revoked; disable common downstream edits when scoped or unresolved. Scope save cannot discard general form changes; readback refresh carries latest parent version.
- [x] 5. Headless fixture E2E tests/e2e/completion-scope.mjs for saved 1/2, add/edit dates, confirm/reason, readonly and network errors. Run targeted existing units and modal regression, typecheck/build.
- [x] 6. Independent critical-change review against spec with no file ownership overlaps. Primary inspect diff, fix findings and rerun affected verification. Update root PROJECT-STATE with local/push/production/deployed separation and private receipt.

## Evidence / rollback
Save logs to /home/admin1/VMP/.cpc1/completion-scope-20261209. No automatic data migration or inferred completion. Backup required before any authorized production schema apply; pre/postflight protect all existing data. Rollback deployed assets via reviewed revert, retain nullable JSON scope data and audit. Never remove existing untracked files or replay old migrations.

## Verified local checkpoint
42 related unit tests, typecheck/build, scoped SQL clone suite and authenticated workshop field/roster/exclusion/revocation matrix pass. Concurrent grant revoke blocks behind scoped save, stale competing save conflicts, post-revoke write denied. Headless cases cover existing1/2 → save → readback2/2, new roster confirmation, readonly/mobile390px, failed-read lock, draft focus and delayed-save focus. Existing quyen-cot-timeline matrix passes after adding the unscoped backend fixture. Canonical-v2 missing mock404s are expected fixture behavior, not production requests.

Independent review approved after fixing date-only workshop rights, JS/Postgres whitespace parity, revoke serialization, stale text aliases, and save completion across editor unmount. 94 public/cpc1_private business tables match baseline after additive migration and rollback-only tests (ignoring new nullable scope column); no existing scope opted in. No production query/write, push or deployment during this implementation. Pending: explicit production migration/release approval and the real PX-TD-002 roster/completed locations; user was asked asynchronously.

## Authorized web release 09/12/2026
User requested E2E and publishing explicitly. Fresh production dump restored with94tables/functions matching; exact migration rehearsed without original data changes and8real authenticated readonly scope checks pass. Existing progress-rights E2E passes. Release preparation corrects radius14/8 to16/10 for design drift, makes E2E screenshots portable with pinned Date/JWT clock, adds completion-scope E2E to CI, and registers two reviewed RPCs plus exact migration SHA in the static RPC inventory. Shared scope mock no longer invokes another transport stub (which generated false per-item RPC records). Full-unit RED was only the expected124→126 inventory update; targeted inventory7/7 GREEN. Logs in private release folder. Production/push/deploy receipts remain authoritative for completion.
