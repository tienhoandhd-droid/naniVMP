# Planning export implementation plan

> Primary triển khai tuần tự trong linked worktree main chính thức đã có; reviewer độc lập chỉ đọc. Theo user: làm và push main, không cần hỏi lại phê duyệt routine.

**Goal:** Excel/PDF kế hoạch tuần đúng bộ lọc và kết quả tuần trước dễ gửi bộ phận.
**Architecture:** Enrich metadata trong planningApi read hiện có; pure filters/report model dùng chung payload cho Excel/PDF; lazy export renderer dùng ExcelJS và shared cloud-pdf engine/fontkit. UI chỉ điều phối, không ghi dữ liệu.
**Tech:** TypeScript/React, ExcelJS, pdf-lib/fontkit, headless Puppeteer, Node unit.

## Constraints
Giữ scope server, progress RPC, cancellation-aware reads và versionguard; không DB/migration/production mutation/GUI. Nguồn official worktree main, không tạo checkout khác. Giữ budget cold path; không duplicate PDF engine. Nếu tổng tăng tối ưu build chỉ tương đương semantics, kiểm hồi quy vùng ảnh hưởng; không tăng ngưỡng tùy tiện.

## Task 1 — metadata/filter/report model
- [x] RED tests bộ phận nhiều giá trị/khu vực/AND/chưa khai báo, enrich không thêm item hoặc thay tiến độ; previous cancelled excluded; completed/unfinished and carryover computed against full current board, previous week crosses year, empty output.
- [x] GREEN extend planningModel.ts, planningApi.ts; new planningExportModel.ts. Field explicit department/area only, no guessed department. Stable report schema metadata, sections, stats.
- [x] Scoped unit pass checkpoint, primary inspect diff before UI/export.

## Task 2 — actual styled exports
- [x] RED workbook roundtrip assertions plain cell values/formula-like inputs, titles/filters/styles/freeze/autofilter/print; PDF extract Unicode/long wrapping/multiple pages, no clipping/truncation.
- [x] GREEN planningWorkbook.ts and planning-pdf.js, expose renderer from existing qualification/pdf-entry.js (one shared engine); browser export loader/dowload with errors and retry.
- [x] Inspect representative Excel and render PDF to PNG, text/page count; existing qualification PDF unit regressions after shared bundle change. Avoid additional font/library payload.

## Task 3 — UI integration
- [x] RED targeted work-planning E2E export branch before UI changes: filter department+area and download XLSX/PDF includes only expected current/previous rows. Empty, readonly, busy, failure/retry and stale unmount.
- [x] GREEN PlanningPage filters/buttons/notice; export current snapshot at click, abort download on context change/unmount/revoke. Include week completion and carryover notice.
- [x] Regression normal planning/cancel/restore/week picker; typecheck/drift/build/exact CI and production budgets sequential .env restored.

## Review / release / rollback
Primary owns shared-state files, no parallel implementation or DB changes. Read-only independent reviewer after meaningful complete diff: data scope/race safety, report truth, Unicode/pagination/styles, tests. Fix findings and rerun affected tests. Commit scoped source/docs only, push main explicitly authorized. Wait actual6 CI jobs, verify artifact/live bytes + headless download flow. Update root PROJECT-STATE and receipts local/push/deployed distinction. Rollback scoped export commit preserving prior cancellation-aware code; no DB restore. Preserve existing output and20/11SQL untracked.

## Bằng chứng trước commit
RED5model/2workbook/2PDF và E2E thiếu Lọc bộ phận. Autofilter roundtrip REDA6:H6→A6:H7 rồi sửa range đến hàng cuối. GREEN47scopedunit (gồm19PDFregressions), source+built export/normal/picker E2E đạt; delayedexport filter/unmount và disabled hai nút đã kiểm, callback reset theo review. Typecheck/drift/exactCI6393210byte/prod6395560byte đạt cap6422528. Review độc lập approved. KhôngDB/ghi production. Bước CI/deploy/live sau push ghi receipt/private PROJECT-STATE.
