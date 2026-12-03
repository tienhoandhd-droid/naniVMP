# Kế hoạch VMP Implementation Plan

**Goal:** Lập kế hoạch tháng/tuần từ hạng mục VMP, đưa việc còn tồn về danh sách xử lý để hoàn thành VMP.
**Architecture:** Trang React lazy, model kỳ/việc tồn riêng, API riêng, hai RPC và bảng kế hoạch độc lập; tái dùng quyền và trạng thái VMP.
**Tech Stack:** React/TypeScript, Supabase PostgreSQL, Node test, Puppeteer headless.

## Constraints
Worktree chính thức hiện có main 1638b40. Giữ output/ và hai SQL20/11 untracked. DB và file chung làm tuần tự. Không ghi dữ liệu tiến độ/chữ ký/tiêu chuẩn. Không GUI. Chỉ commit file thuộc tính năng. Không apply migration cũ.

## Tasks / review checkpoints
- [x] 1. RED model: tests/unit/work-planning.test.mjs chứng minh kỳ tháng/tuần (giao năm), nhận diện việc tồn năm trước/chưa hạn, không đếm việc N/A/đã xong, tiến độ giai đoạn. GREEN src/features/planning/planningModel.ts.
- [x] 2. RED SQL trên DB clone mới từ clone 30/11: tests/sql/work-planning.sql kiểm thiếu RPC, quyền admin/manager/staff/xưởng/inactive/anon, kỳ hợp lệ, người thực hiện, unique/version, audit và bất biến vmp_plan_items. GREEN supabase/migrations/20261203100000_work_planning.sql. Không sửa DB chung hoặc production.
- [x] 3. Trang src/pages/PlanningPage.tsx, src/features/planning/planningApi.ts và planning.css: bộ chọn kỳ, mục tiêu VMP, thống kê, danh sách lưu, kế hoạch tháng liên quan, danh sách tồn và form lập/sửa. src/lib/access.ts, navigationContract.ts, screenMetadata.ts, constants/vmp.ts, AuthenticatedApp.tsx nối menu/route. Dữ liệu trang độc lập năm dashboard; key theo user/authorizationRevision.
- [x] 4. RED/GREEN E2E tests/e2e/work-planning.mjs trên web headless: lưu tháng/tuần, reload, lỗi/conflict/readonly, tuần giao tháng, việc tồn năm cũ, màn hình nhỏ. API thật kiểm trên clone; fake auth chỉ dùng browser fixture và ghi rõ giới hạn.
- [x] 5. Review độc lập security/database/UI, sửa phát hiện bằng regression. Primary đọc mọi diff và chạy lại gate liên quan.
- [x] 6. Fresh scoped unit, SQL clone, E2E, typecheck/build/budget; ghi receipt .cpc1/work-planning-20261203/ và PROJECT-STATE root. Commit có chọn file, chuẩn bị migration/release để review.

## Interfaces
PlanningPeriod {kind: month|week,start: YYYY-MM-DD,end: YYYY-MM-DD}. PlanningEntry {id,plan_item_id,period_kind,period_start,scheduled_on,stage,objective,assignee_id,assignee_name,version}. PlanningSnapshot {activities,entries,people,can_edit}. getPlanningPeriod(kind,anchor) chuẩn hóa lịch UTC; buildPlanningBoard(activities,entries,period,today) phân loại trong kỳ/tồn/chưa lịch từ canonical VMP status. API rpc_get_work_planning(p_kind,p_anchor), rpc_save_work_plan(p_plan_item_id,p_kind,p_anchor,p_scheduled_on,p_stage,p_objective,p_assignee_id,p_expected_version,p_reason).

## RED/GREEN evidence
Lưu log lệnh tại private receipt folder. Test phải thất bại vì thiếu hành vi trước code. Không chạy lại broad E2E không liên quan.

## Rollback
Tính năng thêm mới; rollback asset về commit trước, thu hồi quyền execute hai RPC và quyền màn planning. Giữ bảng kế hoạch/audit để bảo toàn dữ liệu; không DROP bảng production. Không sửa rollback tiến độ VMP.

## Final implementation notes
- Independent model implementation and DB/UI reviews completed. Review fixes include early scheduling pool, prior-target carryover, planning permission watermark, canonical prior-year progress loading/readback after every save, failure/revocation clearing stale data.
- Two new reviewed RPC signatures added to existing security-reader inventory only; unrelated cpc1_overview residual preserved; baseline function hash guarded before migration.
- Added 32KiB explicitly bounded total build allowance for the new lazy planner/bridge (JS planner gzip cap12KiB, CSS cap8KiB). Existing cold-path budgets unchanged. No unrelated qualification compression.
- Local code only. New production migration and web release await explicit production authorization. No old migration was replayed; VMP data/criteria/assignments remain untouched.
