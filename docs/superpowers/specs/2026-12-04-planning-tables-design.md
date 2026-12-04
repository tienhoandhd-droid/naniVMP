# Planning tables and previous-week results

Approved by user: table layout and combined group/person/work search filters; additional request for previous-week completion linked to saved report/VMP progress.

Use semantic flat tables for plans, related monthly plans and candidates, with local horizontal scrolling on small screens. Columns show actual work group, task/objective, assignee (or original owner/support), dates, actual progress and existing actions. Filters combine with AND, include ungrouped work, reset together and show per-section visible/total counts.

For a selected week show the immediately preceding Monday–Sunday week, including completed entries. Show achieved task goal, report completion and overall VMP completion separately, based on current saved progress. Explicitly label results as current progress, not a historical end-of-week snapshot. Previous-week rows are read-only and link to canonical progress using activity id and year.

Reuse existing authorized planning RPC for the previous week (the current RPC excludes completed carryover entries). Reuse canonical dashboard reads per represented year to obtain work_group missing from planning payload. Join group only on canonical id; never add activities from supplemental reads. Fail closed on read errors. No SQL, data writes, permission or completion-rule changes. No historical migration replay.
