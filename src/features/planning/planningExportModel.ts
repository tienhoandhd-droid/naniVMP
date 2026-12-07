import { DEPTS } from '../../constants/departments.ts';
import { isVmpComplete, vmpDeadlineDate } from '../../lib/vmpDeadlineModel.ts';
import { buildPlanningBoard, matchesPlanningFilters, planningArea, planningDepartments, planningSendDate, planningStageDone, previousPlanningWeek, STAGE_LABELS, PLANNING_FORM_HEADERS } from './planningModel.ts';
import type { PlanningFilters, PlanningPeriod, PlanningSnapshot, PlannedActivity } from './planningModel.ts';

export const planningDate = (day: string): string => day.split('-').reverse().join('/');
export const departmentLabel = (id: string): string => DEPTS.find(d => d.id === id)?.name ?? id;
export interface PlanningReportRow { id: string; cells: string[]; attention: boolean }
export interface PlanningReport {
  period: string; sendDate: string; filters: string; generatedAt: string; note: string;
  headers: string[]; sections: {title: string; period: string; rows: PlanningReportRow[]}[];
  stats: {current: number; previous: number; achieved: number; unfinished: number; unscheduled: number};
}
export function buildPlanningReport(snapshot: PlanningSnapshot, period: PlanningPeriod, filters: PlanningFilters, instant: string): PlanningReport {
  const today = instant.slice(0, 10);
  const board = buildPlanningBoard(snapshot.activities, snapshot.entries, period, today);
  const previous = previousPlanningWeek(period);
  const prior = previous ? buildPlanningBoard(snapshot.activities, snapshot.previousEntries ?? [], previous, today).planned : [];
  const matching = (items: PlannedActivity[]) => items.filter(p => matchesPlanningFilters(p.activity, filters, p.entry));
  const current = matching(board.planned), last = matching(prior);
  const scheduled = new Set(board.planned.map(p => p.activity.id));
  const range = (p: PlanningPeriod) => `${planningDate(p.start)} – ${planningDate(p.end)}`;
  const rows = (items: PlannedActivity[], past: boolean): PlanningReportRow[] => items.map(p => {
    const a = p.activity, attention = past && !p.stageDone;
    const followup = past ? p.stageDone ? 'Đã đạt mục tiêu' : scheduled.has(a.id) ? 'Đã có lịch tuần này' : 'Chưa bố trí tuần này' : p.stageDone ? 'Đã đạt mục tiêu' : 'Cần thực hiện';
    return {id:a.id, attention, cells:[`${a.code || a.id}\n${a.name || a.objName || a.obj}\n${p.entry.objective}`,
      `${planningDepartments(a).map(departmentLabel).join(', ')}\n${planningArea(a)}`, p.entry.assignee_name,
      `${planningDate(p.entry.scheduled_on)}\nHạn VMP: ${vmpDeadlineDate(a) ? planningDate(vmpDeadlineDate(a)!) : 'Chưa có hạn'}`, STAGE_LABELS[p.entry.stage], p.stageDone ? 'Đã đạt' : 'Chưa đạt',
      `${planningStageDone(a,'report') ? 'Báo cáo đã hoàn thành' : 'Báo cáo chưa hoàn thành'}\n${isVmpComplete(a) ? 'VMP đã hoàn thành' : 'VMP chưa hoàn thành'}`,followup,p.entry.confirmation_required ?? '',p.entry.agreement ?? '',p.entry.proposed_schedule ?? '']};
  });
  const person = [...snapshot.people, ...snapshot.entries.map(e => ({id:e.assignee_id,name:e.assignee_name})), ...(snapshot.previousEntries ?? []).map(e => ({id:e.assignee_id,name:e.assignee_name}))].find(p => p.id === filters.person)?.name ?? filters.person;
  const labels = [[ 'Bộ phận', filters.department && departmentLabel(filters.department)], ['Khu vực',filters.area],['Nhóm việc',filters.group],['Người thực hiện',person],['Công việc',filters.search.trim()]].filter(([,v])=>v).map(([k,v])=>`${k}: ${v}`);
  return {period:range(period), sendDate:planningDate(planningSendDate(period)), filters:labels.join(' · ') || 'Tất cả trong phạm vi được xem',
    generatedAt:new Date(instant).toLocaleString('vi-VN',{timeZone:'Asia/Bangkok',hour12:false,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}),
    note:'Kết quả tuần trước đối chiếu tiến độ VMP/báo cáo hiện tại đã lưu tại lúc xuất; không phải trạng thái chốt cuối tuần. Chưa bố trí tuần này: mục tiêu tuần trước chưa đạt và hạng mục chưa có kế hoạch active trong tuần được chọn.',
    headers:PLANNING_FORM_HEADERS,
    sections:[{title:'Kế hoạch tuần',period:range(period),rows:rows(current,false)},...(previous?[{title:'Kết quả tuần trước',period:range(previous),rows:rows(last,true)}]:[])],
    stats:{current:current.length,previous:last.length,achieved:last.filter(p=>p.stageDone).length,unfinished:last.filter(p=>!p.stageDone).length,unscheduled:last.filter(p=>!p.stageDone&&!scheduled.has(p.activity.id)).length}};
}
