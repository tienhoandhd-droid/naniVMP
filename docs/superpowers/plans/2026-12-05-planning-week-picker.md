# Direct planning week picker implementation plan

**Goal:** Select destination Monday–Sunday week on the board and in the plan form, displaying its preceding Saturday.
**Architecture:** Primary implements sequentially in the official existing main worktree. Pure model helpers own default-week/send-date arithmetic and expected-version choice. One shared picker renders the explicit range; form keeps draft state and original entry immutable. Existing save RPC enforces zero-version create on another week. No DB/API RPC additions.
**Stack:** React/TypeScript/CSS, Node tests, existing headless browser fixture.

## Constraints
No migration replay, production data edits, GUI, or budget increases. Preserve output/ and SQL20/11 untracked. Reuse authorized web release; independent UI/API review before commit. Do not move or erase existing plans when selecting another week.

## Task 1 — bounded model and form/UI (primary sequential)
- [x] Add unit cases for default Friday/Saturday/Sunday/cross-year weeks, derived send Saturday, same-period version versus zero on other week. Run `node --import tsx --test tests/unit/work-planning.test.mjs`, observe missing helper RED.
- [x] Add pure `defaultPlanningWeek(today)`, `planningSendDate(period)` and `planningEntryForPeriod(entry, period)`. Default and bounds use existing calendar validation; period keys remain unchanged. GREEN unit.
- [x] Extend E2E Saturday branch to direct work-week picker, arbitrary day normalization, separate month state; add target-week form flow proving collision refusal, preserved draft/old row, successful alternate-week save and destination readback. Observe missing selector RED.
- [x] Replace board send-date selector/error UI with shared WeekPicker range/send display. Add same picker to weekly form; set scheduled day to destination start only when outside range. Submit selected target anchor, use original entry version only for matching period; otherwise0. On success open saved target week and reload through existing data flow. Monthly/cancellation unchanged.

## Task 2 — review and release
- [x] Run scoped inventory+planning units, typecheck, drift; inspect diff. Run focused built browser normal/target-week/Saturday/readonly/cancel-revoke/previous progress flows.
- [x] Reproduce exact CI vars+with-preview stamp and exact production vars budgets using existing private build helpers copied to this receipt directory; environment restored byte-exact. No need for broad unrelated suites locally; required CI release gate runs normally.
- [x] Independent read-only UI/API reviewer checks version selection, cancellation/history, draft/date constraints, stale responses, accessibility, and no new DB operation. Primary addresses findings and reruns relevant checks.
- [ ] Commit and push reviewed source. Wait all6CIjobs; compare live135file artifact bytes and run target-week/live regression with synthetic API only. Update root PROJECT-STATE and private receipt, distinguish pushed/deployed/live.

Rollback: revert only this UI/model picker change through release; retain cancellation-aware baseline d4c5295. No DB action required.
