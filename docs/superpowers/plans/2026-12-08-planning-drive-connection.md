# Planning Drive Connection and Longer Sync Interval

**Goal:** Connect the existing private planning workbook to the user's existing n8n service account and synchronize every10minutes rather than2. Keep web changed-only readback and draft protection.

**Architecture:** Reuse the reviewed worker, immutable UUID/code/week/version checks, registered actor, existing config and durable dispatch. Replace only the Google transport credential and schedule. No new schema, webhook, browser credential or after-edit script.

## Sequential tasks

1. Verify the live service identity through authenticated Drive about and existing file permissions. Grant only that service principal writer on the registered workbook with no email, public, company, folder or ownership change. Add it to existing protection editors while preserving all current editors and unprotected IJK cells. Verify both permission and protection readback. Obtain independent review before grant.
2. RED/GREEN the generated workflow's10minute interval and consistent googleApi binding on every Google HTTP node. Keep Postgres credential, lease, scope, no-retry dispatch and readback unchanged. Run targeted worker/runtime tests and n8n node/SDK validation. Update only the existing inactive n8n draft.
3. Run one real manual trial before activation, compare current IJK by UUID and web-owned values/readback, then publish the verified draft and observe a real scheduled execution. Record execution/config evidence and keep database work sequential. Commit/push the small script/test/docs change; verify required CI. Existing website code is unchanged.

## Constraints and rollback

Base9625b6b and existing official linked main worktree. Preserve3olduntracked files. Never replay migrations20261207100000/110000, initial binding/import or an uncertain Google POST. Review covers permission grant and credential diff; primary inspects every change. If activation fails, unpublish/disable the existing worker first, preserve feedback/audits, and revert the small credential/interval diff. Removal of a new named-file grant requires full revocation; reader downgrade is containment only. Record the permission ID and owner removal path if the connector has no delete-permission action.

## Design decision and evidence

User explicitly asks for a longer refresh interval or after-input update and asks the agent to connect Drive. The existing10minute scheduled workflow is the smaller solution: no new event source or schema. The service principal was discovered by a successful authenticated Drive about response (not inferred from credential labels); its key/token is not read or exported. Independent technical review approves the single-file scope and protection-editor update. Identity, permission IDs and operational receipts stay in the private .cpc1 folder.

## Release gate correction: Excel ZIP dependency

The required CI runtime audit failed on the existing ExcelJS/unzipper dependency (GHSA-2756-j7rr-9464), directly used by planning exports. Do not downgrade ExcelJS or use audit --force. Verify the upstream patched version and add only a scoped unzipper0.12.5 override, regenerate the lockfile without touching shared node_modules, and prove audit high+ RED→GREEN. Run existing Excel read/write/export regression tests with an isolated install of the patched dependency, obtain independent review of the two-package-file diff, and let fresh CI perform its required checks. Do not modify audit policy or unrelated moderate advisories. No UI or DB logic change. Rollback is the package override/lock diff if compatibility fails; keep the existing safe deployed UI and active reviewed n8n automation unchanged while investigating.
