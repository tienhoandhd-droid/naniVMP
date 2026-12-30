import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, CalendarRange, Target, AlertTriangle, Plus, RefreshCw } from 'lucide-react';
import type { Activity } from '../types/domain.ts';
import type { ProgressDeepLink } from '../features/today/todayModel.ts';
import { bangkokCalendarDate, isVmpComplete, vmpDeadlineDate } from '../lib/vmpDeadlineModel.ts';
import ViewportDialog from '../components/ui/ViewportDialog.tsx';
import { useRegisterDirtyState } from '../components/ui/DirtyStateProvider.tsx';
import { fetchWorkPlanning, saveWorkPlan, cancelWorkPlan } from '../features/planning/planningApi.ts';
import { buildPlanningBoard, getPlanningPeriod, STAGE_LABELS, planningStageDone, planningGroup, matchesPlanningFilters, previousPlanningWeek, defaultPlanningWeek, planningSendDate, planningEntryForPeriod, PLANNING_FORM_HEADERS } from '../features/planning/planningModel.ts';
import type { PlanningEntry, PlanningKind, PlanningPeriod, PlanningSnapshot, PlanningStage, PlannedActivity } from '../features/planning/planningModel.ts';
import '../features/planning/planning.css';
import PlanningExportActions from '../features/planning/PlanningExportActions.tsx';
import PlanningSheetStatus from '../features/planning/PlanningSheetStatus.tsx';
import {planningDepartments, planningArea} from '../features/planning/planningModel.ts';
import {DEPTS} from '../constants/vmp.ts';
const departmentLabel = (id: string) => DEPTS.find(d => d.id === id)?.name ?? id;
const dateLabel = (day: string | null | undefined) => day ? day.split('-').reverse().join('/') : 'Chưa có hạn';
const title = (a: Activity) => a.name || a.objName || a.obj;
const noWork = <p className="kp-empty">Không có công việc theo bộ lọc.</p>;
function PlanningTable({label, headers, children}: {label: string; headers: string[]; children: React.ReactNode}) {
  return <div className="kp-table-scroll" role="region" aria-label={label} tabIndex={0}><table className={`kp-table${headers.length === 11 ? ' kp-table-form' : ''}`}><caption>{label}</caption><thead><tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function usePlanningMutation() {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {alive.current = true; return () => {alive.current = false;};}, []);
  const run = async (action: () => Promise<PlanningEntry>, onSaved: (entry: PlanningEntry) => void) => {
    if (busy.current) return;
    busy.current = true; setSaving(true); setError('');
    try {const saved = await action(); if (alive.current) onSaved(saved);}
    catch (e) {if (alive.current) setError(e instanceof Error ? e.message : 'Chưa thực hiện được. Thử lại.');}
    finally {busy.current = false; if (alive.current) setSaving(false);}
  };
  return {error, setError, saving, busy, run};
}
function WeekPicker({value, onChange, id, label}: {value: string; onChange: (day: string) => void; id: string; label: string}) {
  const week = getPlanningPeriod('week', value);
  return <label className="kp-week">{label}<input type="date" id={id} aria-label={label} aria-describedby={id + '-info'} min="2000-01-01" max="2200-12-31" value={value} onChange={e => {
    if (e.target.value >= '2000-01-01' && e.target.value <= '2200-12-31') onChange(e.target.value);
  }} /><small id={id + '-info'} className="kp-muted"><strong>{dateLabel(week.start)} – {dateLabel(week.end)}</strong> · Gửi thứ Bảy {dateLabel(planningSendDate(week))}</small></label>;
}
function PlanningForm({
  activity,
  entry,
  period,
  anchor,
  snapshot,
  onClose,
  onSaved
}: {
  activity: Activity;
  entry?: PlanningEntry;
  period: PlanningPeriod;
  anchor: string;
  snapshot: PlanningSnapshot;
  onClose: () => void;
  onSaved: (entry: PlanningEntry) => void;
}) {
  const today = bangkokCalendarDate(new Date());
  const [targetAnchor, setTargetAnchor] = useState(anchor);
  const target = getPlanningPeriod(period.kind, targetAnchor);
  const selectedEntry = planningEntryForPeriod(entry, target);
  const initialDay = entry?.scheduled_on ?? (today >= period.start && today <= period.end ? today : period.start);
  const [day, setDay] = useState(initialDay);
  const [stage, setStage] = useState<PlanningStage>(entry?.stage ?? 'vmp');
  const [objective, setObjective] = useState(entry?.objective ?? '');
  const ownerId = activity._raw?.owner_person_id;
  const initialAssignee = entry?.assignee_id ?? (snapshot.people.some(p => p.id === ownerId) ? String(ownerId) : '');
  const [assignee, setAssignee] = useState(initialAssignee);
  const [reason, setReason] = useState('');
  const {error, setError, saving, busy, run} = usePlanningMutation();
  const dirty = target.start !== period.start || objective !== (entry?.objective ?? '') || reason !== '' || day !== initialDay || stage !== (entry?.stage ?? 'vmp') || assignee !== initialAssignee;
  useRegisterDirtyState('work-planning-form', dirty);
  const close = () => {
    if (!busy.current) onClose();
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    if (!objective.trim() || !reason.trim() || !assignee || day < target.start || day > target.end) {
      setError('Điền đủ mục tiêu, người thực hiện, ngày trong kỳ và lý do.');
      return;
    }
    await run(() => saveWorkPlan({
        planItemId: activity.id,
        kind: period.kind,
        anchor: targetAnchor,
        scheduledOn: day,
        stage,
        objective,
        assigneeId: assignee,
        expectedVersion: selectedEntry?.version ?? 0,
        reason
    }), onSaved);
  };
  return <ViewportDialog open title={selectedEntry?.cancelled_at ? 'Đưa lại vào kế hoạch VMP' : selectedEntry ? 'Sửa kế hoạch VMP' : 'Lập kế hoạch VMP'} icon={CalendarDays} maxWidth={620} dismissDisabled={saving} onRequestClose={close} footer={<><button type="button" className="kp-button" disabled={saving} onClick={close}>Hủy</button><button type="submit" form="planning-form" className="kp-button kp-primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu kế hoạch'}</button></>}>
  <form id="planning-form" className="kp-form" onSubmit={submit}>
   <p><strong>{activity.id}</strong><br />{title(activity)}<br />Hạn VMP gốc: {dateLabel(vmpDeadlineDate(activity))}</p>
   <fieldset disabled={saving}>
    {period.kind === 'week' ? <WeekPicker id="planning-target-week" label="Tuần thực hiện công việc" value={targetAnchor} onChange={value => {
      const next = getPlanningPeriod('week', value);
      setTargetAnchor(value); setDay(d => d >= next.start && d <= next.end ? d : next.start); setError('');
    }} /> : <p className="kp-muted">Tháng: {dateLabel(period.start)} – {dateLabel(period.end)}</p>}
    {entry && target.start !== period.start && <small>Kế hoạch tuần cũ giữ nguyên.</small>}
    <label htmlFor="planning-stage">Kết quả VMP cần đạt</label><select id="planning-stage" value={stage} onChange={e => setStage(e.target.value as PlanningStage)}>{Object.entries(STAGE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
    <label htmlFor="planning-objective">Mục tiêu cụ thể</label><textarea id="planning-objective" data-dialog-focus required maxLength={2000} rows={3} value={objective} onChange={e => setObjective(e.target.value)} placeholder="Ví dụ: hoàn tất báo cáo PQ để chốt VMP" />
    <label htmlFor="planning-assignee">Người thực hiện công việc</label><select id="planning-assignee" required value={assignee} onChange={e => setAssignee(e.target.value)}><option value="">Chọn người thực hiện</option>{entry && !snapshot.people.some(p => p.id === entry.assignee_id) && <option value={entry.assignee_id} disabled>{entry.assignee_name} (không còn hoạt động)</option>}{snapshot.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
    <small>Người thực hiện cần có quyền xem hạng mục. Phụ trách VMP gốc: {activity.owner || 'Chưa phân công'}.</small>
    <label htmlFor="planning-day">Ngày dự kiến xong công việc</label><input id="planning-day" aria-describedby="planning-day-help" type="date" required min={target.start} max={target.end} value={day} onChange={e => setDay(e.target.value)} />
    <small id="planning-day-help">Ngày dự kiến xong việc trong kỳ, dùng theo dõi trễ lịch; giữ nguyên hạn VMP.</small>
    {vmpDeadlineDate(activity) && day > vmpDeadlineDate(activity)! && <p className="kp-warning">Ngày xử lý sau hạn VMP gốc; vẫn theo dõi quá hạn đến khi hoàn thành.</p>}
    <label htmlFor="planning-confirmation">Cần xác nhận của bộ phận liên quan</label><textarea id="planning-confirmation" readOnly rows={2} value={selectedEntry?.confirmation_required ?? ''} />
    <label htmlFor="planning-agreement">Đồng ý thực hiện</label><textarea id="planning-agreement" readOnly rows={2} value={selectedEntry?.agreement ?? ''} />
    {period.kind === 'week' && <><label htmlFor="planning-proposed">Lịch chính xác</label><textarea id="planning-proposed" readOnly rows={2} value={selectedEntry?.proposed_schedule ?? ''} aria-describedby="planning-proposed-help" /><small id="planning-proposed-help">Ba mục phản hồi do bộ phận liên quan điền trên Google Sheets, rồi cập nhật về đây sau khi đồng bộ. Lịch phản hồi giữ riêng với ngày dự kiến xong việc và hạn VMP.</small></>}
    <label htmlFor="planning-reason">Lý do lập / điều chỉnh kế hoạch</label><input id="planning-reason" required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} />
   </fieldset>
   {error && <p role="alert" className="kp-error">{error}</p>}
  </form>
 </ViewportDialog>;
}
function CancelPlanningForm({activity, entry, onClose, onRemoved}: {
  activity: Activity; entry: PlanningEntry; onClose: () => void; onRemoved: (entry: PlanningEntry) => void;
}) {
  const [reason, setReason] = useState('');
  const {error, setError, saving, busy, run} = usePlanningMutation();
  useRegisterDirtyState('work-planning-cancel', reason !== '');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    if (!reason.trim()) {setError('Nhập lý do bỏ công việc khỏi kế hoạch.'); return;}
    await run(() => cancelWorkPlan(entry, reason), onRemoved);
  };
  return <ViewportDialog open title="Bỏ công việc khỏi kế hoạch" icon={CalendarDays} maxWidth={540} dismissDisabled={saving} onRequestClose={() => {if (!busy.current) onClose();}} footer={<><button type="button" className="kp-button" disabled={saving} onClick={onClose}>Giữ công việc</button><button type="submit" form="planning-cancel-form" className="kp-button kp-primary" disabled={saving}>{saving ? 'Đang bỏ…' : 'Xác nhận bỏ'}</button></>}>
    <form id="planning-cancel-form" className="kp-form" onSubmit={submit}><p><strong>{activity.id}</strong><br />{title(activity)}<br />{entry.objective}</p><p>Chỉ bỏ lịch xử lý trong {entry.period_kind === 'week' ? 'tuần' : 'tháng'} {dateLabel(entry.period_start)}. Giữ nguyên tiến độ, hạn và hồ sơ VMP. Lưu lịch sử và cho phép đưa việc vào lại.</p><fieldset disabled={saving}><label htmlFor="planning-cancel-reason">Lý do bỏ khỏi kế hoạch</label><textarea id="planning-cancel-reason" data-dialog-focus required maxLength={1000} rows={3} value={reason} onChange={e => setReason(e.target.value)} /></fieldset>{error && <p role="alert" className="kp-error">{error}</p>}</form>
  </ViewportDialog>;
}
export default function PlanningPage({
  canEdit,
  onOpenProgress
}: {
  canEdit: boolean;
  onOpenProgress?: (link: ProgressDeepLink) => void;
}) {
  const today = bangkokCalendarDate(new Date());
  const [kind, setKind] = useState<PlanningKind>('month');
  const [monthAnchor, setMonthAnchor] = useState(today);
  const [weekAnchor, setWeekAnchor] = useState(() => defaultPlanningWeek(today).start);
  const weekPeriod = useMemo(() => getPlanningPeriod('week', weekAnchor), [weekAnchor]);
  const anchor = kind === 'week' ? (weekPeriod.start < '2000-01-01' ? weekPeriod.end : weekPeriod.start) : monthAnchor;
  const [tab, setTab] = useState<'plan' | 'backlog'>('plan');
  const [group, setGroup] = useState('');
  const [person, setPerson] = useState('');
  const [department, setDepartment] = useState('');
  const [area, setArea] = useState('');
  const [search, setSearch] = useState('');
  const [state, setState] = useState<{
    key: string;
    reload: number;
    snapshot: PlanningSnapshot | null;
    error: string;
  }>({
    key: '',
    reload: 0,
    snapshot: null,
    error: ''
  });
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<{
    activity: Activity;
    entry?: PlanningEntry;
  } | null>(null);
  const [removing, setRemoving] = useState<{activity: Activity; entry: PlanningEntry} | null>(null);
  const period = useMemo(() => getPlanningPeriod(kind, anchor), [kind, anchor]);
  const key = kind + ':' + period.start;
  useEffect(() => {
    let active = true;
    setEditing(null);
    setRemoving(null);
    fetchWorkPlanning(kind, anchor).then(snapshot => {
      if (active) setState({
        key,
        reload,
        snapshot,
        error: ''
      });
    }).catch(e => {
      if (active) setState({
        key,
        reload,
        snapshot: null,
        error: e instanceof Error ? e.message : 'Không tải được kế hoạch.'
      });
    });
    return () => {
      active = false;
    };
  }, [key, reload]);
  useEffect(() => setNotice(''), [key]);
  const snapshot = state.key === key ? state.snapshot : null;
  // Cùng kỳ: giữ bảng đang xem trong lúc tải bản mới. Lỗi thì vẫn bỏ bản cũ.
  const refreshing = state.key === key && state.reload !== reload;
  const error = state.key === key && !refreshing ? state.error : '';
  const board = useMemo(() => snapshot ? buildPlanningBoard(snapshot.activities, snapshot.entries, period, today) : null, [snapshot, period, today]);
  const metadataMissing = !!snapshot?.metadataFailedYears?.length;
  const editable = canEdit && snapshot?.can_edit === true;
  const q = search.trim().toLocaleLowerCase('vi');
  const filters = {group, person, search, department, area};
  const matches = (a: Activity, entry?: PlanningEntry) => matchesPlanningFilters(a, filters, entry);
  const previousPeriod = useMemo(() => kind === 'week' ? previousPlanningWeek(period) : null, [kind, period]);
  const previousBoard = useMemo(() => snapshot && previousPeriod
    ? buildPlanningBoard(snapshot.activities, snapshot.previousEntries ?? [], previousPeriod, today) : null,
    [snapshot, previousPeriod, today]);
  const monthPlans = board?.monthEntries.filter(p => matches(p.activity, p.entry)) ?? [];
  const previousPlans = previousBoard?.planned.filter(p => matches(p.activity, p.entry)) ?? [];
  const groups = useMemo(() => [...new Set(snapshot?.activities.map(planningGroup) ?? [])].sort((a,b) => a.localeCompare(b,'vi')), [snapshot]);
  const departments = [...new Set(snapshot?.activities.flatMap(planningDepartments) ?? [])].sort((a,b)=>departmentLabel(a).localeCompare(departmentLabel(b),'vi'));
  const areas = [...new Set(snapshot?.activities.map(planningArea) ?? [])].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
  const cancelled = board?.cancelled.filter(p => matches(p.activity, p.entry)) ?? [];
  const planned = board?.planned.filter(p => matches(p.activity, p.entry)) ?? [];
  const backlog = board?.backlog.filter(a => matches(a)) ?? [];
  const backlogScheduled = board?.backlogScheduled.filter(a => matches(a)) ?? [];
  const upcoming = board?.upcoming.filter(a => matches(a)) ?? [];
  const other = board?.other.filter(a => matches(a)) ?? [];
  const allPeople = useMemo(() => {
    const map = new Map<string, string>();
    snapshot?.people.forEach(p => map.set(p.id, p.name));
    [...(snapshot?.entries ?? []), ...(snapshot?.previousEntries ?? [])].forEach(e => map.set(e.assignee_id, e.assignee_name));
    snapshot?.activities.forEach(a => {
      if (typeof a._raw?.owner_person_id === 'string') map.set(a._raw.owner_person_id, a.owner || 'Người phụ trách');
      if (typeof a._raw?.support_person_id === 'string') map.set(a._raw.support_person_id, a.support || 'Người hỗ trợ');
    });
    return [...map].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [snapshot]);
  const newPlan = (activity: Activity) => setEditing({
    activity,
    entry: snapshot?.entries.find(e => e.plan_item_id === activity.id && e.period_kind === kind && e.period_start === period.start)
  });
  function workCell(a: Activity) {
    return <><span className="kp-code">{a.id}</span><strong className="kp-work-title">{title(a)}</strong></>;
  }
  function deadlineCell(a: Activity) {
    return <>{dateLabel(vmpDeadlineDate(a))}{vmpDeadlineDate(a) && vmpDeadlineDate(a)! < today && !isVmpComplete(a) && <span className="kp-badge kp-late">Quá hạn VMP</span>}</>;
  }
  function completion(a: Activity) {
    return <><span className={`kp-badge ${planningStageDone(a, 'report') ? 'kp-done' : ''}`}>{planningStageDone(a, 'report') ? 'Báo cáo đã hoàn thành' : 'Báo cáo chưa hoàn thành'}</span><span className={`kp-badge ${isVmpComplete(a) ? 'kp-done' : ''}`}>{isVmpComplete(a) ? 'VMP đã hoàn thành' : 'VMP chưa hoàn thành'}</span></>;
  }
  function progress(a: Activity) {
    return onOpenProgress ? <button type="button" className="kp-button" onClick={() => onOpenProgress({
      validationCode: a.id,
      source: 'planning',
      reasons: [],
      year: a.year
    })}>Mở tiến độ VMP</button> : null;
  }
  function planTable(items: PlannedActivity[], label: string, mode: 'current' | 'month' | 'previous' | 'cancelled' = 'current') {
    return <PlanningTable label={label} headers={PLANNING_FORM_HEADERS}>{items.map(p => <tr key={p.entry.id}>
      <td>{workCell(p.activity)}<p className="kp-objective">{p.entry.objective}</p><small className="kp-muted">{planningGroup(p.activity)}</small>
       <div className="kp-actions">{editable && mode === 'current' && <button type="button" data-edit-plan className="kp-button" onClick={() => setEditing({activity: p.activity, entry: p.entry})}>Sửa kế hoạch</button>}{editable && mode === 'current' && <button type="button" data-cancel-plan className="kp-button" onClick={() => setRemoving({activity: p.activity, entry: p.entry})}>Bỏ khỏi kế hoạch</button>}{editable && mode === 'cancelled' && <button type="button" data-restore-plan className="kp-button" onClick={() => newPlan(p.activity)}>Đưa lại vào kế hoạch</button>}{editable && mode === 'month' && <button type="button" className="kp-button" onClick={() => newPlan(p.activity)}>Chia việc vào tuần</button>}{progress(p.activity)}</div>
      </td>
      <td>{planningDepartments(p.activity).map(departmentLabel).join(', ')}<p>{planningArea(p.activity)}</p></td>
      <td><strong>{p.entry.assignee_name}</strong><p className="kp-muted">Phụ trách VMP: {p.activity.owner || 'Chưa phân công'}{p.activity.support ? ` · Hỗ trợ: ${p.activity.support}` : ''}</p></td>
      <td><strong>{dateLabel(p.entry.scheduled_on)}</strong><p className="kp-muted">Hạn VMP: {deadlineCell(p.activity)}</p></td>
      <td>{STAGE_LABELS[p.entry.stage]}</td>
      <td>{p.entry.cancelled_at && <span className="kp-badge">Đã bỏ khỏi kế hoạch</span>}<span className={`kp-badge ${p.stageDone ? 'kp-done' : ''}`}>{p.stageDone ? 'Đã đạt mục tiêu công việc' : 'Chưa đạt mục tiêu công việc'}</span></td>
      <td>{completion(p.activity)}</td>
      <td>{mode === 'previous' ? p.stageDone ? 'Đã đạt mục tiêu' : board?.planned.some(current => current.activity.id === p.activity.id) ? 'Đã có lịch tuần này' : 'Chưa bố trí tuần này' : p.stageDone ? 'Đã đạt mục tiêu' : 'Cần thực hiện'}{!p.entry.cancelled_at && !p.stageDone && p.entry.scheduled_on < today && <span className="kp-badge kp-late">Trễ lịch xử lý</span>}</td>
      <td>{p.entry.confirmation_required || '—'}</td><td>{p.entry.agreement || '—'}</td><td className="kp-response">{p.entry.proposed_schedule || '—'}</td>
    </tr>)}</PlanningTable>;
  }
  function candidates(items: Activity[], label: string) {
    return items.length ? <PlanningTable label={label} headers={['Nhóm việc', 'Công việc', 'Phụ trách / hỗ trợ', 'Hạn VMP', 'Nội dung cần rà soát', 'Thao tác']}>{items.map(a => <tr key={a.id} data-planning-item={a.id}>
      <td>{planningGroup(a)}</td><td>{workCell(a)}</td><td><strong>{a.owner || 'Chưa phân công'}</strong>{a.support && <p>Hỗ trợ: {a.support}</p>}</td><td>{deadlineCell(a)}</td>
      <td><p>Còn cần làm: {(Object.keys(STAGE_LABELS) as PlanningStage[]).filter(s => !planningStageDone(a, s)).map(s => STAGE_LABELS[s]).join(' → ') || 'Kiểm tra tiến độ VMP'}</p>{snapshot?.entries.filter(e => !e.cancelled_at && e.plan_item_id === a.id && e.scheduled_on < period.start && !planningStageDone(a, e.stage)).slice(-2).map(e => <p key={e.id} className="kp-warning">Mục tiêu kỳ trước chưa đạt ({dateLabel(e.scheduled_on)}): {e.objective} · {e.assignee_name}</p>)}{board?.planned.some(p => p.activity.id === a.id) && <span className="kp-badge">Đã có lịch xử lý trong kỳ</span>}</td>
      <td><div className="kp-actions">{editable && <button type="button" data-add-plan className="kp-button kp-primary" onClick={() => newPlan(a)}><Plus size={16} aria-hidden="true" /> {board?.planned.some(p => p.activity.id === a.id) ? 'Điều chỉnh kế hoạch' : 'Đưa vào kế hoạch'}</button>}{progress(a)}</div></td>
    </tr>)}</PlanningTable> : noWork;
  }
  return <section className="kp-page" data-planning-page>
  <header className="kp-heading"><div><h2><Target aria-hidden="true" size={25} /> Kế hoạch VMP</h2><p>Lập kế hoạch và theo dõi hoàn thành VMP.</p></div><div className="kp-header-actions"><a className="kp-button" data-planning-sheet-link href="https://docs.google.com/spreadsheets/d/1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE/edit" target="_blank" rel="noopener noreferrer">Mở Google Sheets kế hoạch</a><button type="button" className="kp-button" disabled={refreshing || !snapshot && !error} onClick={() => setReload(n => n + 1)}><RefreshCw size={16} aria-hidden="true" /> {refreshing ? 'Đang cập nhật…' : 'Cập nhật'}</button></div></header>
  <div className="kp-toolbar"><div className="kp-segment"><button type="button" aria-pressed={kind === 'month' && tab === 'plan'} onClick={() => {
          setKind('month');
          setTab('plan');
        }}><CalendarDays size={16} aria-hidden="true" /> Kế hoạch tháng</button><button type="button" aria-pressed={kind === 'week' && tab === 'plan'} onClick={() => {
          setKind('week');
          setTab('plan');
        }}><CalendarRange size={16} aria-hidden="true" /> Kế hoạch tuần</button><button type="button" aria-pressed={tab === 'backlog'} onClick={() => setTab('backlog')}><AlertTriangle size={16} aria-hidden="true" /> Việc tồn VMP</button></div>
   {kind === 'month' ? <><label>Tháng<select aria-label="Tháng kế hoạch" value={Number(anchor.slice(5, 7))} onChange={e => setMonthAnchor(`${monthAnchor.slice(0, 4)}-${e.target.value.padStart(2, '0')}-01`)}>{Array.from({
              length: 12
            }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select></label><label>Năm<select aria-label="Năm kế hoạch" value={Number(anchor.slice(0, 4))} onChange={e => setMonthAnchor(`${e.target.value}-${monthAnchor.slice(5, 7)}-01`)}>{Array.from({
              length: 201
            }, (_, i) => <option key={i} value={2000 + i}>{2000 + i}</option>)}</select></label></> : <WeekPicker id="planning-week" label="Tuần thực hiện" value={weekAnchor} onChange={setWeekAnchor} />}

  </div>
  <PlanningSheetStatus paused={!!editing || !!removing} onUpdated={() => setReload(n => n + 1)} />
  <p className="kp-scope">Kỳ làm việc {dateLabel(period.start)} – {dateLabel(period.end)}</p>
  {!snapshot && !error && <p role="status" className="kp-empty">Đang tải kế hoạch và việc tồn VMP…</p>}
  {error && <div role="alert" className="kp-error">Không tải được kế hoạch. {error} <button className="kp-button" onClick={() => setReload(n => n + 1)}>Thử lại</button></div>}
  {notice && <p role="status" className="kp-success">{notice}</p>}
  {snapshot && board && <>
   <div className="kp-stats"><div><strong>{planned.length}</strong><span>Việc đã lên lịch trong kỳ</span></div><div><strong>{planned.filter(p => p.stageDone).length}/{planned.length}</strong><span>Mục tiêu công việc đã đạt</span></div><div><strong>{planned.filter(p => isVmpComplete(p.activity)).length}/{planned.length}</strong><span>Hạng mục trong kế hoạch đã xong VMP</span></div><button type="button" onClick={() => setTab('backlog')}><strong>{backlog.length}</strong><span>Việc tồn chưa xếp lịch</span></button></div>
   <div className="kp-filters"><label>Bộ phận<select aria-label="Lọc bộ phận" value={department} onChange={e=>setDepartment(e.target.value)}><option value="">Tất cả bộ phận</option>{departments.map(d=><option key={d} value={d}>{departmentLabel(d)}</option>)}</select></label><label>Khu vực<select aria-label="Lọc khu vực" value={area} onChange={e=>setArea(e.target.value)}><option value="">Tất cả khu vực</option>{areas.map(a=><option key={a} value={a}>{a}</option>)}</select></label><label>Nhóm việc<select aria-label="Lọc nhóm việc" value={group} onChange={e => setGroup(e.target.value)}><option value="">Tất cả nhóm việc</option>{groups.map(g => <option key={g} value={g}>{g}</option>)}</select></label><label>Người thực hiện<select aria-label="Lọc người thực hiện" value={person} onChange={e => setPerson(e.target.value)}><option value="">Tất cả trong phạm vi</option>{allPeople.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label><label>Công việc<input type="search" aria-label="Tìm công việc" placeholder="Mã, tên công việc, mục tiêu…" value={search} onChange={e => setSearch(e.target.value)} /></label><button type="button" className="kp-button" disabled={!group && !person && !search && !department && !area} onClick={() => {setGroup('');setPerson('');setSearch('');setDepartment('');setArea('');}}>Xóa bộ lọc</button></div>
   {metadataMissing && <p role="alert" className="kp-warning" data-planning-metadata-warning>Chưa tải được nhóm, bộ phận, khu vực (năm {snapshot.metadataFailedYears?.join(', ')}). Bộ lọc chưa đủ nên tạm ngừng xuất file. <button type="button" className="kp-button" disabled={refreshing} onClick={() => setReload(n => n + 1)}>Thử lại</button></p>}
   {kind === 'week' && !metadataMissing && <PlanningExportActions snapshot={snapshot} period={period} filters={filters} />}
   {person && <p className="kp-muted">Kế hoạch lọc người được giao; việc cần lập lọc phụ trách/hỗ trợ VMP.</p>}
   {kind === 'week' && previousPeriod && <section className="kp-section" data-previous-week><h3>Kết quả tuần trước <span>{previousPlans.length}/{previousBoard?.planned.length ?? 0}</span></h3><p className="kp-muted">Tuần {dateLabel(previousPeriod.start)} – {dateLabel(previousPeriod.end)}. Tiến độ VMP/báo cáo hiện tại đã lưu, không phải trạng thái chốt cuối tuần.</p><p className="kp-result" role="status">Theo bộ lọc: {previousPlans.filter(p => p.stageDone).length}/{previousPlans.length} mục tiêu đã đạt · {previousPlans.filter(p => planningStageDone(p.activity, 'report')).length}/{previousPlans.length} báo cáo đã hoàn thành · {previousPlans.filter(p => isVmpComplete(p.activity)).length}/{previousPlans.length} VMP đã hoàn thành.</p>{previousPlans.length ? planTable(previousPlans, 'Kết quả tuần trước', 'previous') : noWork}</section>}
   {tab === 'plan' ? <>
    <section className="kp-section" data-saved-plans><h3>{kind === 'month' ? 'Công việc trong tháng' : 'Công việc trong tuần'} <span>{planned.length}/{board.planned.length}</span></h3>{planned.length ? planTable(planned, kind === 'month' ? 'Công việc trong tháng' : 'Công việc trong tuần') : noWork}</section>
    {cancelled.length > 0 && <details className="kp-section" data-cancelled-plans><summary>Việc đã bỏ khỏi kế hoạch ({cancelled.length}/{board.cancelled.length})</summary>{planTable(cancelled, 'Việc đã bỏ khỏi kế hoạch', 'cancelled')}</details>}
    {kind === 'week' && <section className="kp-section" data-month-plans><h3>Kế hoạch tháng liên quan <span>{monthPlans.length}/{board.monthEntries.length}</span></h3>{monthPlans.length ? planTable(monthPlans, 'Kế hoạch tháng liên quan', 'month') : noWork}</section>}
    <section className="kp-section"><h3>Hạng mục VMP đến hạn trong kỳ <span>{upcoming.length}/{board.upcoming.length}</span></h3>{candidates(upcoming, 'Hạng mục VMP đến hạn')}</section>
   </> : null}
   <section className="kp-section kp-backlog"><h3><AlertTriangle size={19} aria-hidden="true" /> Việc tồn VMP chưa xếp lịch <span>{backlog.length}/{board.backlog.length}</span></h3><p className="kp-muted">Việc chưa xong từ năm trước, quá hạn hoặc chưa có hạn; vẫn theo dõi đến khi VMP hoàn thành.</p>{candidates(backlog, 'Việc tồn chưa xếp lịch')}{backlogScheduled.length > 0 && <details data-backlog-scheduled><summary>Đã xếp lịch trong {kind === 'week' ? 'tuần' : 'tháng'} này ({backlogScheduled.length}/{board.backlogScheduled.length})</summary>{candidates(backlogScheduled, 'Việc tồn đã xếp lịch')}</details>}</section>
   <details className="kp-section" data-other-items open={q ? true : undefined}><summary>Chọn hạng mục VMP khác để lập kế hoạch sớm ({other.length}/{board.other.length})</summary>{candidates(other, 'Hạng mục lập kế hoạch sớm')}</details>
   {!editable && <p className="kp-muted">Quyền xem; quản trị viên/quản lý QA điều phối.</p>}
  </>}
  {removing && snapshot && editable && <CancelPlanningForm activity={removing.activity} entry={removing.entry} onClose={() => setRemoving(null)} onRemoved={entry => {
    setState(current => current.snapshot ? {...current, snapshot: {...current.snapshot, entries: current.snapshot.entries.map(e => e.id === entry.id ? entry : e)}} : current);
    if (refreshing) setReload(n => n + 1);
    setRemoving(null); setNotice('Đã bỏ khỏi kế hoạch. Có thể đưa lại từ mục Việc đã bỏ khỏi kế hoạch.');
  }} />}
  {editing && snapshot && editable && <PlanningForm activity={editing.activity} entry={editing.entry} period={period} anchor={anchor} snapshot={snapshot} onClose={() => setEditing(null)} onSaved={entry => {
      setState(current => current.snapshot ? {
        ...current,
        snapshot: {
          ...current.snapshot,
          entries: [...current.snapshot.entries.filter(e => e.id !== entry.id), entry]
        }
      } : current);
      if (refreshing) setReload(n => n + 1);
      setEditing(null);
      if (entry.period_kind === 'week') {setWeekAnchor(entry.period_start < '2000-01-01' ? '2000-01-01' : entry.period_start); setTab('plan');}
      setNotice('Đã lưu kế hoạch. Tiếp tục cập nhật tiến độ VMP khi thực hiện xong.');
    }} />}
 </section>;
}
