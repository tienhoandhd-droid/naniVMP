# Planning send date and cancellation implementation plan

**Goal:** Prepare next Monday–Sunday plans from Saturday, and reversibly remove mistaken plans.
**Architecture:** Primary owns sequential UI/model/API/database implementation in the existing official main worktree. Preserve persisted period keys, saved VMP data and existing permission architecture. One read-only security reviewer and one UI reviewer assess bounded completed diffs.
**Stack:** React/TypeScript, PostgreSQL, existing scoped planning RPCs, Node unit tests, headless fixture browser.

## Global constraints
No production writes, old migration replay, imports, GUI or restarts. Preserve unrelated untracked SQL20/11 and output/. Keep real data out of public artifacts. New production migration needs final approval after concrete validation. Cancellation reason required; no VMP progress changes; version guard and audit mandatory.

## Task 1 — model and schedule behavior (primary)
- [x] Add unit tests for Friday/current week, Saturday/Sunday/next week, month/year/leap boundaries, explicit Saturday selection and upper date bound. RED via `node --import tsx --test tests/unit/work-planning.test.mjs`.
- [x] Add pure weekly send-date helpers. Keep getPlanningPeriod unchanged. Test cancelled entries excluded from active/previous/carryover, archived in their period, restoration by fresh version. GREEN.

## Task 2 — cancellation backend (primary, sequential)
- [x] Create disposable database from existing post-planning clone without mutating its source; test guard refuses other database names.
- [x] Add targeted SQL fixture tests for cancel/restore/version/replay/reason/roles/scope/inactive/missing rows/ACL/audit and unchanged VMP data. Observe missing cancellation RPC RED.
- [x] New migration adds nullable cancelled_at/by with consistency constraint; replaces only read/save bodies with minimal changes and adds scoped versioned cancel RPC. Preserve save/grants and reject anonymous/table bypass. Rehearse once on clone, then run SQL GREEN and existing planning regression.
- [x] Independently review database diff and concurrency lock order. Primary inspect all findings, verify concurrent cancel versus save and duplicate cancel.

## Task 3 — UI/API (primary)
- [x] Extend existing E2E for Saturday preview, send-date explanation, cancel confirmation/abort/error/conflict/reload/restore and read-only absence. Observe RED.
- [x] Expose cancelWorkPlan; validate returned cancelled entry. Add confirmation dialog with required reason/busy guard; current state updates only on server-confirmed success and closes on scope/period change. Add cancelled archive and restore form using original version. Separate month selection from week send date.
- [x] Headless source and built E2E GREEN, targeted model tests, typecheck/drift/build/budget; independent UI review and primary diff inspection.

## Task 4 — final review package
- [x] Record exact migration/code hashes, rollback and deploy order, protected table projection, new RPC ACL checks, no production operations. Prepare production preflight/postflight steps with fresh backup/restore and journal protections for later approval.
- [x] Update root PROJECT-STATE and receipt with explicit local/pushed/production/deployed status. Present concrete final approval for new database operation (package prepared, approval pending); do not push the coupled web until backend approval/application.
