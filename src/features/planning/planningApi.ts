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
export async function fetchWorkPlanning(kind: PlanningKind, anchor: string): Promise<PlanningSnapshot> {
  const data = await call('rpc_get_work_planning', {
    p_kind: kind,
    p_anchor: anchor
  });
  if (!Array.isArray(data.activities) || !Array.isArray(data.entries) || !Array.isArray(data.people) || typeof data.can_edit !== 'boolean') {
    throw new Error('Dữ liệu kế hoạch không đầy đủ. Thử tải lại.');
  }
  return data as unknown as PlanningSnapshot;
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
