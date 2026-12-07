import { fetchVmpDataFromSupabase } from '../../lib/supabaseData.ts';
import { getPlanningPeriod, previousPlanningWeek, enrichPlanningMetadata } from './planningModel.ts';
import { supabase } from '../../lib/supabaseClient.ts';
import type { PlanningEntry, PlanningKind, PlanningSnapshot, PlanningStage } from './planningModel.ts';
export interface SaveWorkPlanInput {
  planItemId: string;
  kind: PlanningKind;
  anchor: string;
  scheduledOn: string;
  stage: PlanningStage;
  objective: string;
  assigneeId: string;
  expectedVersion: number;
  reason: string;
}
async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!supabase) throw new Error('Chưa kết nối được hệ thống. Thử tải lại trang.');
  const {
    data,
    error
  } = await supabase.rpc(name as never, args as never);
  if (error) {
    if (error.code === 'PGRST202') throw new Error('Phần kế hoạch chưa được kích hoạt trên máy chủ. Liên hệ quản trị viên.');
    if (error.code === '42501' || error.code === 'PGRST301') throw new Error('Phiên đăng nhập hoặc quyền kế hoạch đã thay đổi. Tải lại trang.');
    throw new Error('Chưa kết nối được kế hoạch trên máy chủ. Thử lại.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Dữ liệu kế hoạch không hợp lệ. Thử tải lại.');
  const result = data as Record<string, unknown>;
  if (result.ok !== true) throw new Error(typeof result.error === 'string' ? result.error : 'Chưa thực hiện được. Thử tải lại kế hoạch.');
  return result;
}
async function fetchPlanningPeriod(kind: PlanningKind, anchor: string): Promise<PlanningSnapshot> {
  const data = await call('rpc_get_work_planning', {
    p_kind: kind,
    p_anchor: anchor
  });
  if (!Array.isArray(data.activities) || !Array.isArray(data.entries) || !Array.isArray(data.people) || typeof data.can_edit !== 'boolean') {
    throw new Error('Dữ liệu kế hoạch không đầy đủ. Thử tải lại.');
  }
  return data as unknown as PlanningSnapshot;
}
/** Extra reads only enrich already-authorized planning items with their work group. */
export async function fetchWorkPlanning(kind: PlanningKind, anchor: string): Promise<PlanningSnapshot> {
  const previous = kind === 'week' ? previousPlanningWeek(getPlanningPeriod(kind, anchor)) : null;
  const [snapshot, previousSnapshot] = await Promise.all([
    fetchPlanningPeriod(kind, anchor),
    previous ? fetchPlanningPeriod('week', previous.end) : Promise.resolve(null),
  ]);
  const years = [...new Set(snapshot.activities.map(a => a.year).filter((year): year is number => Number.isInteger(year)))];
  let activities = snapshot.activities;
  // Keep supplemental year reads sequential; never extend the planning scope with their rows.
  for (const year of years) {
    const dashboard = await fetchVmpDataFromSupabase(year);
    activities = enrichPlanningMetadata(activities, dashboard);
  }
  return {
    ...snapshot,
    activities,
    previousEntries: previousSnapshot?.entries ?? [],
  };
}
export async function saveWorkPlan(input: SaveWorkPlanInput): Promise<PlanningEntry> {
  const data = await call('rpc_save_work_plan', {
    p_plan_item_id: input.planItemId,
    p_kind: input.kind,
    p_anchor: input.anchor,
    p_scheduled_on: input.scheduledOn,
    p_stage: input.stage,
    p_objective: input.objective.trim(),
    p_assignee_id: input.assigneeId,
    p_expected_version: input.expectedVersion,
    p_reason: input.reason.trim()
  });
  const entry = data.entry as PlanningEntry | undefined;
  if (!entry?.id || !Number.isSafeInteger(entry.version)) throw new Error('Máy chủ chưa xác nhận bản lưu. Tải lại kế hoạch để kiểm tra trước khi lưu tiếp.');
  return entry;
}

export async function cancelWorkPlan(entry: PlanningEntry, reason: string): Promise<PlanningEntry> {
  const data = await call('rpc_cancel_work_plan', {
    p_plan_id: entry.id, p_expected_version: entry.version, p_reason: reason.trim(),
  });
  const saved = data.entry as PlanningEntry | undefined;
  if (saved?.id !== entry.id || saved.plan_item_id !== entry.plan_item_id || !saved.cancelled_at
    || !Number.isSafeInteger(saved.version) || saved.version < entry.version) {
    throw new Error('Máy chủ chưa xác nhận bỏ công việc. Tải lại để kiểm tra.');
  }
  return saved;
}

export interface PlanningSheetStatus {
  enabled: boolean;
  pending: boolean;
  needs_review?: boolean;
  last_success_at: string | null;
  last_error: string | null;
}
export async function fetchPlanningSheetStatus(): Promise<PlanningSheetStatus> {
  const result = await call('rpc_work_plan_sheet_status', {});
  if (typeof result.enabled !== 'boolean' || typeof result.pending !== 'boolean'
    || (result.needs_review !== undefined && typeof result.needs_review !== 'boolean')
    || (result.last_success_at !== null && (typeof result.last_success_at !== 'string' || !Number.isFinite(Date.parse(result.last_success_at))))
    || (result.last_error !== null && typeof result.last_error !== 'string')) {
    throw new Error('Chưa kiểm tra được đồng bộ.');
  }
  return result as unknown as PlanningSheetStatus;
}
