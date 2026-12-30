import type { Activity, VmpDataset } from "../../types/domain.ts";
import { isVmpComplete, vmpDeadlineDate } from "../../lib/vmpDeadlineModel.ts";
import { wlIsDone } from "../../utils/workloadStatus.ts";

export type PlanningKind = "month" | "week";
export type PlanningStage = "protocol" | "validation" | "report" | "vmp";
export interface PlanningPeriod {
  kind: PlanningKind;
  start: string;
  end: string;
}
export interface PlanningEntry {
  id: string;
  plan_item_id: string;
  period_kind: PlanningKind;
  period_start: string;
  scheduled_on: string;
  stage: PlanningStage;
  objective: string;
  assignee_id: string;
  assignee_name: string;
  version: number;
  confirmation_required?: string;
  agreement?: string;
  proposed_schedule?: string;
  schedule_updated_at?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
}
export interface PlanningSnapshot {
  activities: Activity[];
  entries: PlanningEntry[];
  previousEntries?: PlanningEntry[];
  people: { id: string; name: string }[];
  can_edit: boolean;
  /** Năm chưa tải được nhóm/bộ phận/khu vực; kế hoạch vẫn đúng. */
  metadataFailedYears?: number[];
}
export interface PlannedActivity {
  activity: Activity;
  entry: PlanningEntry;
  stageDone: boolean;
}
export interface PlanningBoard {
  planned: PlannedActivity[];
  cancelled: PlannedActivity[];
  /** Việc tồn chưa có lịch trong kỳ đang chọn. */
  backlog: Activity[];
  /** Việc tồn đã được xếp vào kỳ đang chọn. */
  backlogScheduled: Activity[];
  upcoming: Activity[];
  other: Activity[];
  monthEntries: PlannedActivity[];
}
export const PLANNING_FORM_HEADERS = ['Công việc / mục tiêu','Bộ phận / khu vực','Người thực hiện','Ngày dự kiến / hạn VMP','Giai đoạn','Mục tiêu','Báo cáo / VMP','Theo dõi tiếp','Cần xác nhận của bộ phận liên quan','Đồng ý thực hiện','Lịch chính xác'];
export const STAGE_LABELS: Record<PlanningStage, string> = {
  protocol: "Đề cương",
  validation: "Thẩm định",
  report: "Báo cáo",
  vmp: "Hoàn thành VMP",
};

function isoDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}
const dayString = (date: Date): string => date.toISOString().slice(0, 10);

/** Calendar arithmetic uses UTC solely to keep the supplied calendar day stable. */
export function getPlanningPeriod(kind: PlanningKind, anchor: string): PlanningPeriod {
  const value = isoDay(anchor);
  if (!value || value < "2000-01-01" || value > "2200-12-31" || !["month", "week"].includes(kind)) {
    throw new Error("Chọn kỳ tháng hoặc tuần và ngày hợp lệ trong năm 2000–2200.");
  }
  const start = new Date(`${value}T00:00:00Z`);
  const end = new Date(start);
  if (kind === "month") {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  } else {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
    end.setTime(start.getTime());
    end.setUTCDate(end.getUTCDate() + 6);
  }
  return { kind, start: dayString(start), end: dayString(end) };
}

const STAGE_FIELDS: Record<Exclude<PlanningStage, "vmp">, { statuses: string[]; dates: string[] }> = {
  protocol: { statuses: ["tt_de_cuong", "status_protocol"], dates: ["actProtocol", "actual_protocol_date", "ngay_de_cuong"] },
  validation: { statuses: ["tt_tham_dinh", "status_validation"], dates: ["actValidation", "actual_validation_date", "ngay_tham_dinh"] },
  report: { statuses: ["tt_bao_cao", "status_report"], dates: ["actReport", "actual_report_date", "ngay_bao_cao"] },
};

/** Scheduling a task cannot finish it: only saved VMP progress supplies this flag. */
export function planningStageDone(activity: Activity, stage: PlanningStage): boolean {
  if (stage === "vmp") return isVmpComplete(activity);
  const fields = STAGE_FIELDS[stage];
  if (!fields) return false;
  return [activity, activity._raw ?? {}].some((source) =>
    fields.statuses.some((key) => wlIsDone(source[key]))
      || fields.dates.some((key) => isoDay(source[key]) !== null));
}

function isActive(activity: Activity): boolean {
  const raw = activity._raw ?? {};
  return activity.is_active !== false && raw.is_active !== false
    && [activity.state, activity.item_state, raw.state, raw.item_state]
      .every((state) => state == null || state === "" || state === "active");
}

function activityOrder(a: Activity, b: Activity): number {
  return (vmpDeadlineDate(a) ?? "9999-12-31").localeCompare(vmpDeadlineDate(b) ?? "9999-12-31")
    || a.id.localeCompare(b.id);
}

/** All inputs must already be scoped by the server to readable VMP items. */
export function buildPlanningBoard(
  activities: Activity[], entries: PlanningEntry[], period: PlanningPeriod, today: string,
): PlanningBoard {
  if (!isoDay(today)) throw new Error("Ngày hiện tại không hợp lệ.");
  const byId = new Map<string, Activity>();
  for (const activity of activities) {
    if (isActive(activity) && !byId.has(activity.id)) byId.set(activity.id, activity);
  }
  const seenEntries = new Set<string>();
  const joined: PlannedActivity[] = [];
  for (const entry of entries) {
    const activity = byId.get(entry.plan_item_id);
    // The unique server key is repeated here to keep refresh/merged snapshots deterministic.
    const key = `${entry.period_kind}:${entry.period_start}:${entry.plan_item_id}`;
    if (!activity || seenEntries.has(key)) continue;
    seenEntries.add(key);
    joined.push({ activity, entry, stageDone: planningStageDone(activity, entry.stage) });
  }
  const planOrder = (a: PlannedActivity, b: PlannedActivity): number =>
    a.entry.scheduled_on.localeCompare(b.entry.scheduled_on) || a.activity.id.localeCompare(b.activity.id);
  const active = joined.filter(p => !p.entry.cancelled_at);
  const cancelled = joined.filter(({ entry }) => entry.cancelled_at && entry.period_kind === period.kind && entry.period_start === period.start).sort(planOrder);
  const planned = active.filter(({ entry }) => entry.period_kind === period.kind && entry.period_start === period.start).sort(planOrder);
  const monthEntries = period.kind === "week" ? active.filter(({ entry }) =>
    entry.period_kind === "month" && entry.period_start.slice(0, 7) >= period.start.slice(0, 7)
      && entry.period_start.slice(0, 7) <= period.end.slice(0, 7)).sort(planOrder) : [];
  const unfinishedEarlier = new Set(active
    .filter(({ entry, stageDone }) => entry.scheduled_on < period.start && !stageDone)
    .map(({ activity }) => activity.id));
  const scheduledNow = new Set(planned.map(({ activity }) => activity.id));
  const backlog: Activity[] = [];
  const backlogScheduled: Activity[] = [];
  const upcoming: Activity[] = [];
  const other: Activity[] = [];
  for (const activity of byId.values()) {
    if (isVmpComplete(activity)) continue;
    const deadline = vmpDeadlineDate(activity);
    const year = Number(activity.year ?? activity._raw?.year);
    if (unfinishedEarlier.has(activity.id)
      || (Number.isFinite(year) && year < Number(period.start.slice(0, 4)))
      || (!deadline && (!Number.isFinite(year) || year <= Number(period.end.slice(0, 4))))
      || (deadline !== null && deadline < period.start)) {
      (scheduledNow.has(activity.id) ? backlogScheduled : backlog).push(activity);
    } else if (deadline !== null && deadline <= period.end) {
      upcoming.push(activity);
    } else {
      other.push(activity);
    }
  }
  return { planned, cancelled, backlog: backlog.sort(activityOrder), backlogScheduled: backlogScheduled.sort(activityOrder), upcoming: upcoming.sort(activityOrder), other: other.sort(activityOrder), monthEntries };
}

export function planningGroup(activity: Activity): string {
  return activity.group?.trim() || 'Chưa phân nhóm';
}
export const PLANNING_UNKNOWN = 'Chưa khai báo';
export function planningDepartments(a: Activity): string[] {
  const values = Array.isArray(a.depts) && a.depts.length ? a.depts : [a.dept];
  const known = [...new Set(values.filter((v): v is string => typeof v === 'string' && !!v.trim() && v.trim() !== '—').map(v => v.trim()))];
  return known.length ? known : [PLANNING_UNKNOWN];
}
export function planningArea(a: Activity): string {
  return typeof a.area === 'string' && a.area.trim() && a.area !== '—' ? a.area.trim() : PLANNING_UNKNOWN;
}
/** Enrich metadata only; planning RPC remains the authority for scope and saved progress. */
export function enrichPlanningMetadata(activities: Activity[], dashboard: Pick<VmpDataset, 'activities' | 'objects'>): Activity[] {
  const byId = new Map(dashboard.activities.map(a => [a.id, a]));
  const objects = new Map(dashboard.objects.map(o => [o.code, o]));
  return activities.map(a => {
    const meta = byId.get(a.id), object = meta ? objects.get(a.obj) : undefined;
    return {...a, group: meta?.group ?? a.group, depts: meta?.depts ?? a.depts,
      dept: meta?.dept ?? object?.dept ?? a.dept, area: object?.area ?? meta?.area ?? a.area};
  });
}
/** Một năm lỗi chỉ mất thông tin lọc của năm đó, không làm hỏng cả trang kế hoạch. */
export async function enrichPlanningYears(
  activities: Activity[],
  fetchYear: (year: number) => Promise<Pick<VmpDataset, 'activities' | 'objects'>>,
  onError: (year: number, error: unknown) => void,
): Promise<{ activities: Activity[]; failedYears: number[] }> {
  const years = [...new Set(activities.map(a => a.year).filter((year): year is number => Number.isInteger(year)))];
  const failedYears: number[] = [];
  let enriched = activities;
  // Keep supplemental year reads sequential; never extend the planning scope with their rows.
  for (const year of years) {
    try {
      enriched = enrichPlanningMetadata(enriched, await fetchYear(year));
    } catch (error) {
      failedYears.push(year);
      onError(year, error);
    }
  }
  return { activities: enriched, failedYears };
}
export interface PlanningFilters { group: string; person: string; search: string; department?: string; area?: string }
export function matchesPlanningFilters(activity: Activity, filters: PlanningFilters, entry?: PlanningEntry): boolean {
  if (filters.department && !planningDepartments(activity).includes(filters.department)) return false;
  if (filters.area && planningArea(activity) !== filters.area) return false;
  if (filters.group && planningGroup(activity) !== filters.group) return false;
  if (filters.person && (entry ? entry.assignee_id !== filters.person
    : ![activity._raw?.owner_person_id, activity._raw?.support_person_id].includes(filters.person))) return false;
  const query = filters.search.trim().toLocaleLowerCase('vi');
  return !query || [activity.id, activity.name, activity.objName, activity.obj, activity.owner,
    activity.support, entry?.objective, entry?.assignee_name].filter(Boolean).join(' ').toLocaleLowerCase('vi').includes(query);
}

/** Null at the server's earliest supported anchor; never send an invalid RPC date. */
export function previousPlanningWeek(period: PlanningPeriod): PlanningPeriod | null {
  const end = new Date(`${period.start}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  const anchor = dayString(end);
  return anchor < '2000-01-01' ? null : getPlanningPeriod('week', anchor);
}


/** Saturday is preparation/send day; stored work weeks remain Monday–Sunday. */
export function planningWeekFromSendDate(sendDate: string): PlanningPeriod {
  const valid = isoDay(sendDate);
  if (!valid) throw new Error('Chọn ngày thứ Bảy gửi kế hoạch hợp lệ.');
  const day = new Date(`${valid}T00:00:00Z`);
  if (day.getUTCDay() !== 6) throw new Error('Ngày gửi kế hoạch phải là thứ Bảy.');
  day.setUTCDate(day.getUTCDate() + 2);
  const monday = dayString(day);
  // The first supported work week starts in 1999 but contains 2000-01-01.
  return getPlanningPeriod('week', monday >= '1999-12-27' && monday < '2000-01-01' ? '2000-01-01' : monday);
}
export function defaultPlanningSendDate(today: string): string {
  const period = getPlanningPeriod('week', today);
  const day = new Date(`${period.start}T00:00:00Z`);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  day.setUTCDate(day.getUTCDate() + (weekday === 6 || weekday === 0 ? 5 : -2));
  const send = dayString(day);
  // At the upper supported year, retain the last selectable work week.
  try { planningWeekFromSendDate(send); return send; }
  catch { day.setUTCDate(day.getUTCDate() - 7); return dayString(day); }
}

/** Work weeks stay Monday–Sunday; Saturday/Sunday prepare the following week. */
export function defaultPlanningWeek(today: string): PlanningPeriod {
  const week = getPlanningPeriod('week', today);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (weekday === 6 || weekday === 0) {
    const next = new Date(`${week.start}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    if (dayString(next) <= '2200-12-31') return getPlanningPeriod('week', dayString(next));
  }
  return week;
}
export function planningSendDate(week: PlanningPeriod): string {
  const day = new Date(`${week.start}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 2);
  return dayString(day);
}
export function planningEntryForPeriod(entry: PlanningEntry | undefined, period: PlanningPeriod): PlanningEntry | undefined {
  return entry?.period_kind === period.kind && entry.period_start === period.start ? entry : undefined;
}
