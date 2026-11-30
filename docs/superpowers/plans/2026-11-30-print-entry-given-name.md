# Print entry names — approved design and implementation plan

User approved printing only the given name in the entry person cell, and explicitly requested updating the website. Example: “Đàm Nguyễn Khôi Nguyên” becomes “Nguyên”. Keep full stored identities, signatures, dates, values, criteria, template/layout bytes and audit unchanged. Use the final whitespace-separated name token; blank stays blank. Apply only the auto-stamped name sources: steam row/bm02 executor and meta executed_by; gas row/control executed_by. Sampling, reviewers, approvers, report authors and free text remain unchanged.

Architecture: one pure source-aware formatter exported by pdf.js and used immediately before drawing text in both PDF renderers. Data snapshots are never modified. Existing official linked main worktree is the required workspace; retain unrelated untracked files. No database change or migration. Primary owns the renderer/test changes sequentially. Independent reviewer checks the diff and RED/GREEN before commit/push; primary verifies findings.

- [x] RED: add unit cases for all allowed source types, whitespace, blanks, single names, and unchanged non-entry sources. Run against old implementation.
- [x] GREEN: add the formatter and connect both renderer drawing calls. Rerun focused unit tests.
- [x] Exercise real steam/air/nitrogen templates and fonts privately with the reported long name: original input unchanged, generated PDF contains given name, original full name absent. Test browser production PDF bundle headlessly. Keep all source assets and generated PDFs private.
- [x] Typecheck, drift, production build and budget. Run print fit, authorization, print log and entry checks regression tests. Review independently with gpt-5.6-terra; inspect every diff and rerun relevant checks if changed.
- [ ] Commit only intended files and push official main (user authorized). Wait for all Quality and Deploy jobs. Compare live bytes with exact Pages artifact and repeat PDF check using live bundle.
- [ ] Record release receipt and update both project state files with exact commit, verification, deployed status and limitations.

Rollback: revert this web change through the existing gated workflow. No database restore, runtime identity rewrite, or replay of migrations.
