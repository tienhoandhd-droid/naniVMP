# Planning Sheet Sync — final implementation and release plan

## Approved contract (07/12/2026)

The web is the source of truth for columns **A–H**. Google Sheets is a controlled feedback surface for **I–J–K only**. The worker publishes web-owned A–H, reads I–J–K feedback, and writes that feedback back to the matching VMP plan. Sheets edits to A–H are never ingested. The existing/core work-plan writer remains the writer used by the web and must preserve I–J–K; no wrapper RPC is introduced.

The row identity is the stable plan UUID in hidden/protected column L, checked against code and week. K is the proposed/confirmed schedule response; I and J are the other feedback fields in the supplied 11-column template. The worker may not change scheduled_on, target dates, progress, assignment, signatures, or any other VMP-owned value. Cancelled/inactive rows are retained with a label and do not produce inbound feedback.

## Implementation boundaries

- Web, Excel, PDF, and Sheets use the supplied 11-column order. Web editing is limited to A–H; I–J–K are displayed as feedback/readback and are not web-owned inputs.
- The worker uses the existing planning exporter to generate A–H, preserves existing I–J–K byte-for-byte during outbound updates, and only ingests validated I–J–K values for the same UUID/code/week/version snapshot.
- The worker is private, scoped to the registered workbook and active Admin/QA-manager actor, and has no public webhook or browser credential. Unknown workbook/tab/row bindings fail closed.
- Initial template binding is a separate controlled operation. Do not infer a binding from an unkeyed row, code alone, duplicate code, or a moved row.
- Each run has a lease and immutable snapshot. The exact Google batch is durably recorded before dispatch. An uncertain dispatch fences later runs: there is no HTTP retry and no resume-from-write. Recovery first terminates the old execution and proves no request is in flight, reconciles the recorded batch against the live sheet and web-owned A–H cells, then clears the matching token through an audited operation. Never reset data to recover.

## Release sequence (not production-complete)

The candidate has been validated locally (62 targeted unit tests, five SQL suites on a disposable clone, built headless E2E fixtures, n8n 21-node draft, typecheck/build/budget, and independent scoped review). At the release checkpoint, both additive migrations and controlled initial binding have been applied and verified. The initial bounded sync through the connected Sheets service preserved all 14 original feedback tuples and verified 16 scoped plan identities. n8n activation is pending reconnection of the expired Google OAuth credential; no push/deploy is claimed by this plan.

1. **Database migrations.** Review and apply the additive planning-sheet migrations once, in order, against the approved backup and baseline. Verify the existing writer still preserves I–J–K and run targeted postflight checks. Do not replay applied migrations.
2. **Scoped configuration and controlled binding.** Insert the single workbook/actor configuration through the reviewed admin path, keep the workflow disabled, and perform the separately audited tab/row binding. Reject unknown or ambiguous initial identities. Verify scope, actor permissions, protection, and readback before enabling dispatch.
3. **n8n trial, then publish.** Import the reviewed workflow, pin the registered credentials, run a bounded trial against the bound workbook, and inspect batch requests, identity checks, preserved I–J–K, inbound rows, audit records, and error fencing. Publish/activate only after the trial is clean; do not broaden scope or add retries.
4. **Frontend delivery.** Commit the reviewed application, migrations, worker, tests and documentation; exclude private receipts and old untracked files. Push main, deploy, and run live headless checks for A–H editing, I–J–K readback, cancellation/restore, export fidelity, permissions, and mobile/read-only behavior. Record the exact commit, migration IDs, workflow/config identity, and live evidence.

## Rollback and recovery

For a bad release, disable the n8n workflow first, preserve the config, leases, audit log, and feedback data, then revert the frontend to the previous known-good asset. Do not reset production rows, replay migrations, or erase Sheet feedback. For an uncertain dispatched run, use the recovery procedure above; do not resume or issue a second write until the external result is reconciled and the audited token-clear operation succeeds.

## Review gates

Database/shared-boundary changes remain sequential. Before claiming release completion, the primary owner must inspect every diff, obtain the independent security/concurrency review, and rerun the relevant targeted verification. Production completion may be reported only with fresh migration, binding, n8n trial/publish, deploy, and live-check evidence.

### Release runtime correction

The pinned n8n trial failed while evaluating the generated reconciler: React/lucide initialization (`forwardRef`) leaked into the pure worker bundle through domain imports. Move the existing DEPTS data and unchanged wlIsDone predicate into dependency-free modules, re-export them from the old locations for compatibility, and point planning/export/deadline imports at the pure modules. Verify a generated reconciler bundle with a bare VM and no UI runtime, plus domain regression tests, typecheck/build/budget and the actual pinned n8n trial. Shared file implementation remains sequential. Rollback is the module extraction diff; no formula or business behavior changes.
