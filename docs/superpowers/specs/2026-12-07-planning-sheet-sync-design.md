# Planning Sheet Sync — final design

## Ownership and data flow

| Surface | Owned fields | Rule |
|---|---|---|
| Web/VMP | A–H | Canonical source; the existing/core work-plan writer saves these fields and preserves I–J–K. |
| Google Sheets | I–J–K | Feedback only; the registered worker reads and writes these cells. Sheet edits to A–H are ignored. |
| Hidden column L | Stable plan UUID | Protected identity anchor, checked with code, week, and snapshot version. |

The workbook retains the supplied 11-column template. The worker renders A–H from the existing planning exporter, leaves existing I–J–K untouched in every outbound batch, seeds feedback only for genuinely appended rows, and ingests only validated I–J–K values. It never changes scheduled_on, target dates, progress, assignment, signatures, or other VMP-owned fields. The web shows feedback read-only and does not offer I/J/K as web-owned form inputs. No wrapper RPC is part of this design.

## Worker protocol

The private worker starts a bounded run for the registered spreadsheet and actor, takes an immutable scoped snapshot, and obtains all tab identities before producing Google `batchUpdate` requests. Existing UUIDs and row positions are preserved; new rows are inserted atomically. Every response is checked against UUID, code, week, version, length, and formula rules. Unknown, duplicate, moved, cancelled, inactive, or ambiguous rows fail closed or are reported without ingesting data. The worker does not use client-supplied spreadsheet IDs, actor IDs, or credentials.

The database lease serializes runs. Before an external write, the exact request batch is persisted with the run token. A timeout or otherwise uncertain result is not retried and cannot be resumed from a partial write. Recovery must first terminate the old execution and establish that no request remains in flight; reconcile the recorded batch with the live workbook and web-owned A–H cells; then clear the matching token using an audited operation. An accepted Google request cannot be cancelled retroactively by later permission revocation.

## Binding and security

The initial template binding is a separate controlled, audited step. It must establish each tab and UUID identity from the approved workbook; code-only or duplicate-code matching is insufficient. Configuration is disabled until the binding, actor scope, protected ranges, and readback checks pass. The workflow uses only registered private credentials, a bounded request size, and the existing Admin/QA-manager permission predicate. No public webhook, automatic sharing, or web credential is permitted.

## Release dependency and rollback

Release order is strict: **database migrations → scoped configuration and controlled binding → n8n bounded trial → n8n publish/activation → frontend commit/push/deploy → live headless checks**. Each stage produces evidence before the next stage is enabled. The candidate has local and independent-review evidence, but this document does not claim production deployment.

Rollback disables the n8n workflow first, preserves leases/configuration/audit/feedback, and restores the previous frontend asset. It does not reset data, erase responses, replay migrations, or issue a compensating Sheet write. Uncertain dispatch recovery follows the no-retry/no-resume procedure above.

## Verification target

Verify A–H source fidelity, I–J–K preservation and readback, UUID/code/week identity, controlled binding, permission fail-closed behavior, cancellation/restore, export fidelity, audit records, lease fencing, and live read-only/mobile behavior. Record the exact code commit, migration IDs/hashes, workflow/config identity, trial evidence, deployment artifact, and live checks before declaring production complete.
