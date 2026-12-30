import type { PlanningSheetStatus } from './planningApi.ts';

/** Lịch chạy 10 phút/lần: im lặng quá 3 lượt là bất thường. */
const SILENCE_LIMIT_MS = 30 * 60_000;
const timeLabel = (value: string) => new Date(value).toLocaleString('vi-VN', {timeZone: 'Asia/Bangkok', hour12: false, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'});

export interface PlanningSheetNotice { message: string; stopped: boolean }

/** `stopped` = phản hồi trên Sheets không còn về web, cần người xử lý. */
export function planningSheetNotice(status: PlanningSheetStatus | null, failed: boolean, nowMs: number): PlanningSheetNotice {
  const last = status?.last_success_at ?? null;
  const lastText = last ? ` Lần thành công gần nhất: ${timeLabel(last)} (UTC+7).` : '';
  const quiet = (message: string): PlanningSheetNotice => ({message, stopped: false});
  if (failed) return quiet('Chưa kiểm tra được đồng bộ.' + lastText);
  if (!status) return quiet('Đang kiểm tra đồng bộ Google Sheets…');
  if (!status.enabled) return quiet('Đồng bộ Google Sheets chưa bật.');
  const missing = ' Phản hồi trên Sheets chưa về web; báo quản trị viên.';
  if (status.needs_review) return {message: 'Đồng bộ Google Sheets cần được kiểm tra trước khi tiếp tục.' + missing + lastText, stopped: true};
  if (last && nowMs - Date.parse(last) > SILENCE_LIMIT_MS) return {message: 'Google Sheets đã ngừng đồng bộ.' + missing + lastText, stopped: true};
  if (status.last_error) return quiet('Đồng bộ chưa hoàn tất; hệ thống sẽ thử lại.' + lastText);
  if (status.pending) return quiet('Đang chờ cập nhật Google Sheets.' + lastText);
  return quiet(last ? `Đã đồng bộ lúc ${timeLabel(last)} (UTC+7).` : 'Chưa có lượt đồng bộ Google Sheets thành công.');
}
