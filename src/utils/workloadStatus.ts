// QUAN TRỌNG: nhận diện CẢ chữ tiếng Việt (Google Sheet) LẪN giá trị enum của
// Supabase. Bảng vmp_plan_items dùng kiểu phase_status =
//   not_started | in_progress | completed | overdue
// nên RPC trả về _raw.tt_* là các chuỗi tiếng Anh này. Nếu chỉ khớp tiếng Việt
// thì "completed" sẽ KHÔNG được coi là hoàn thành → sai tỷ lệ hồ sơ, sai giai đoạn.
const RE_NEG  = /\b(chưa|chua|không|khong)\b|^\s*(chưa|chua|không|khong)|not[_\s-]?started/;
const RE_DONE = /hoàn thành|hoan thanh|done|đạt|dat|complete|completed|✓|✔|100|xong/;

export const wlIsNegative = (v: unknown): boolean => RE_NEG.test(String(v == null ? "" : v).toLowerCase());

export const wlIsDone = (v: unknown): boolean => {
  const s = String(v == null ? "" : v).toLowerCase();
  return !wlIsNegative(v) && RE_DONE.test(s);
};
