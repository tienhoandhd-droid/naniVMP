# Direct work-week selection

User approved selecting the work week directly on the planning screen and inside the item planning form. One week is Monday–Sunday, contains many items, and has the preceding Saturday as its send date. Saturday/Sunday default still prepares the next work week.

Use one shared week selector showing the explicit Monday–Sunday range and derived Saturday send date. Its native date picker accepts any day in the desired work week. Keep month selection independent. The form selector changes only the destination work week and clamps the scheduled finish day into that week while preserving the objective, stage, assignee and reason.

Each period retains its own plan. Selecting a different week creates an additional plan, preserving the original; show that distinction. For the original period retain its known expected version (including cancelled restoration). For another period submit expectedVersion=0; the existing backend rejects a pre-existing target row rather than overwriting it. Retain the draft on conflict/failure. After success open the destination week and read it back through the existing scoped RPC. No new RPC, permissions, database changes, moves or bulk actions.

Preserve history, cancellation/restore, filters, previous-week results and protected VMP fields. Keep both exact CI and exact production bundle configurations within existing limits (production baseline only236bytes spare). Reuse selector markup and remove obsolete send-date UI/validation imports so extra functionality does not require a budget increase.
