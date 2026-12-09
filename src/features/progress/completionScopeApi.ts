import { supabase } from '../../lib/supabaseClient.ts';
import { parseCompletionScope, type CompletionScope } from './completionScopeModel.ts';
export interface CompletionScopeSnapshot {
  scope: CompletionScope | null; version: number; editable_fields: string[];
  can_configure: boolean; protocol_date: string | null;
}
async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!supabase) throw new Error('Chưa kết nối được hệ thống.');
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error('Chưa tải hoặc lưu được phạm vi. Tải lại để kiểm tra quyền và dữ liệu.');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Phản hồi phạm vi chưa hợp lệ.');
  return data as Record<string, unknown>;
}
export async function loadCompletionScope(code: string): Promise<CompletionScopeSnapshot> {
  const d = await call('rpc_get_completion_scope', { p_validation_code: code });
  const scope = d.scope === null ? null : parseCompletionScope(d.scope);
  if ((d.scope !== null && !scope) || !Number.isInteger(d.version) || !Array.isArray(d.editable_fields)
    || !d.editable_fields.every(f => typeof f === 'string') || typeof d.can_configure !== 'boolean')
    throw new Error('Dữ liệu phạm vi chưa hợp lệ. Tải lại trước khi sửa.');
  return { scope, version: d.version as number, editable_fields: d.editable_fields,
    can_configure: d.can_configure, protocol_date: typeof d.protocol_date === 'string' ? d.protocol_date : null };
}
export async function saveCompletionScope(code: string, scope: CompletionScope, version: number, reason: string): Promise<void> {
  const d = await call('rpc_save_completion_scope', { p_validation_code: code, p_scope: scope,
    p_expected_version: version, p_reason: reason.trim() });
  if (d.ok !== true) throw new Error(typeof d.error === 'string' ? d.error : 'Chưa lưu được phạm vi. Tải lại trước khi thử lại.');
}
