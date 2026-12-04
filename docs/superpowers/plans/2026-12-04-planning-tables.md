# Planning tables implementation plan

**Goal:** Compact filtered planning tables with previous-week results from saved VMP/report progress.
**Architecture:** Sequential primary implementation in existing official main worktree. Reuse authorized RPCs; model owns filter and previous-week period arithmetic. Independent read-only reviewer after implementation.
**Tech stack:** React, TypeScript, CSS, Node test runner, existing Puppeteer headless fixture.

## Constraints
No database mutation or migration. Preserve existing untracked output and SQL files. No GUI. Supplemental dashboard data supplies groups only; planning scope remains authoritative. Previous week means before selected week, not last nonempty week. Completion is current saved state; no historical claim.

## Task 1 — filters and previous week model (primary)
- [x] Extend tests/unit/work-planning.test.mjs with combined group/person/search filtering, ungrouped values, original owner/support versus assigned person, previous-week year boundary, and completed previous entries.
- [x] Run `node --import tsx --test tests/unit/work-planning.test.mjs` and observe missing behavior RED.
- [x] Add planningGroup, matchesPlanningFilters and previousPlanningWeek in src/features/planning/planningModel.ts, then rerun GREEN.

## Task 2 — tables and authorized data reads (primary, sequential)
- [x] Extend tests/e2e/work-planning.mjs with group-aware fixture, previous completed week entry, semantic table assertions, filter intersection/reset/count assertions and mobile scroll containment.
- [x] Run existing source server and new E2E to observe missing table RED.
- [x] Update planningApi.ts to fetch selected and previous week with existing scoped RPC and canonical dashboard groups per represented year. Retain previous entries separately; do not merge them into current plan. Any read failure rejects snapshot.
- [x] Update PlanningPage.tsx to render scoped semantic tables, current progress badges, previous-week summary and filters. CSS contains horizontal scrolling inside focusable labelled table regions. Preserve all save/edit/progress handlers and guards.
- [x] Run scoped unit and E2E GREEN; verify monthly/weekly saves, read-only, conflict/error, previous results, filtering and mobile.

## Task 3 — independent review and final gates
- [x] Read every changed diff. Reviewer owns no files; checks scope, data-read/permission semantics, previous-week completed inclusion, filters, accessible tables and tests.
- [x] Address findings, rerun relevant tests. Run typecheck, drift, build and bundle budget; run E2E against built assets.
- [x] Update root PROJECT-STATE with explicit local/pushed/deployed status and receipts (local gate completed; release status updated as it progresses). Rollback is reverting UI/API/model changes; no database rollback necessary. Do not publish new changes without applicable explicit authorization.
