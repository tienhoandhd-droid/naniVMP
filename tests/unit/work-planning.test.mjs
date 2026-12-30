import assert from "node:assert/strict";
import test from "node:test";

const model = await import("../../src/features/planning/planningModel.ts").catch((error) => {
  if (error.code === "ERR_MODULE_NOT_FOUND") return {};
  throw error;
});
const call = (name, ...args) => {
  assert.equal(typeof model[name], "function", `${name} must implement VMP planning behavior`);
  return model[name](...args);
};
const period = { kind: "month", start: "2026-12-01", end: "2026-12-31" };
const activity = (id, fields = {}) => ({
  id, code: "SAME-OBJECT", obj: "SAME-OBJECT", type: "PQ", year: 2026,
  state: "active", st: "todo", dlVmp: "2026-12-15", ...fields,
});
const entry = (id, fields = {}) => ({
  id: `plan-${id}`, plan_item_id: id, period_kind: "month", period_start: "2026-12-01",
  scheduled_on: "2026-12-15", stage: "vmp", objective: "Hoàn thành VMP",
  assignee_id: "person-1", assignee_name: "QA A", version: 1, ...fields,
});
const board = (activities, entries = [], p = period) => call("buildPlanningBoard", activities, entries, p, "2026-12-03");

test("normalizes month and Monday-Sunday week across month and year boundaries", () => {
  assert.deepEqual(call("getPlanningPeriod", "month", "2024-02-29"), {
    kind: "month", start: "2024-02-01", end: "2024-02-29",
  });
  assert.deepEqual(call("getPlanningPeriod", "week", "2027-01-03"), {
    kind: "week", start: "2026-12-28", end: "2027-01-03",
  });
  assert.deepEqual(call("getPlanningPeriod", "week", "2026-12-01"), {
    kind: "week", start: "2026-11-30", end: "2026-12-06",
  });
  assert.deepEqual(call("getPlanningPeriod", "week", "2026-12-07"), {
    kind: "week", start: "2026-12-07", end: "2026-12-13",
  });
});

test("rejects impossible or non-ISO dates and unsupported periods", () => {
  assert.equal(typeof model.getPlanningPeriod, "function");
  for (const date of ["2026-02-29", "2026-13-01", "2026-04-31", "2026-1-01", "2026-01-01T00:00:00Z", "1999-12-31", "2201-01-01", ""]) {
    assert.throws(() => model.getPlanningPeriod("month", date), undefined, date);
  }
  assert.throws(() => model.getPlanningPeriod("quarter", "2026-12-03"));
});

test("includes prior-year and overdue or undated unfinished VMP without borrowing report dates", () => {
  const result = board([
    activity("old-year", { year: 2025, dlVmp: "2027-01-01" }),
    activity("old-date", { dlVmp: "2026-11-30" }),
    activity("no-date", { dlVmp: null, target: "2026-12-15", dlReport: "2026-12-15" }),
    activity("in-month"),
    activity("future", { dlVmp: "2027-01-01" }),
  ]);
  assert.deepEqual(result.backlog.map((a) => a.id), ["old-date", "old-year", "no-date"]);
  assert.deepEqual(result.upcoming.map((a) => a.id), ["in-month"]);
});

test("excludes completed, not applicable, cancelled and inactive items from work to schedule", () => {
  const result = board([
    activity("done", { st: "done" }),
    activity("actual", { actVmp: "2026-12-01" }),
    activity("na", { state: "not_applicable" }),
    activity("cancelled", { _raw: { item_state: "cancelled" }, state: undefined }),
    activity("inactive", { _raw: { is_active: false } }),
    activity("active"),
  ]);
  assert.deepEqual(result.backlog, []);
  assert.deepEqual(result.upcoming.map((a) => a.id), ["active"]);
});

test("joins plans by canonical activity id, keeps completed plans, and does not duplicate work", () => {
  const old = activity("old", { dlVmp: "2026-11-01" });
  const done = activity("done", { st: "done" });
  const result = board([old, old, done], [entry("old"), entry("old"), entry("done"), entry("not-visible")]);
  assert.deepEqual(result.planned.map((row) => row.activity.id), ["done", "old"]);
  assert.deepEqual(result.planned.map((row) => row.stageDone), [true, false]);
  assert.deepEqual(result.backlog, []);
  assert.deepEqual(result.backlogScheduled.map((a) => a.id), ["old"]);
  assert.deepEqual(result.upcoming, []);
});

test("uses actual VMP stage progress and does not mark a different stage complete", () => {
  const a = activity("stages", { _raw: { tt_de_cuong: "Hoàn thành", status_validation: "in_progress", actual_report_date: "2026-12-01" } });
  assert.equal(call("planningStageDone", a, "protocol"), true);
  assert.equal(call("planningStageDone", a, "validation"), false);
  assert.equal(call("planningStageDone", a, "report"), true);
  assert.equal(call("planningStageDone", a, "vmp"), false);
  assert.equal(call("planningStageDone", activity("no-progress", { _raw: { actual_report_date: "2026-02-30" } }), "report"), false);
  assert.equal(call("planningStageDone", activity("vmp-done", { st: "done" }), "vmp"), true);
});

test("weekly board shows both overlapping month plans once and only its own week plans", () => {
  const p = { kind: "week", start: "2026-11-30", end: "2026-12-06" };
  const result = board([activity("a"), activity("b")], [
    entry("a", { id: "month-nov", period_start: "2026-11-01", scheduled_on: "2026-11-30" }),
    entry("a", { id: "month-dec" }),
    entry("a", { id: "month-dec" }),
    entry("b", { id: "month-oct", period_start: "2026-10-01" }),
    entry("b", { id: "week-b", period_kind: "week", period_start: "2026-11-30", scheduled_on: "2026-12-03" }),
    entry("a", { id: "other-week", period_kind: "week", period_start: "2026-12-07" }),
  ], p);
  assert.deepEqual(result.monthEntries.map((row) => row.entry.id), ["month-nov", "month-dec"]);
  assert.deepEqual(result.planned.map((row) => row.entry.id), ["week-b"]);
});

test("includes both period deadline boundaries, sorts deterministically and never mutates inputs", () => {
  const activities = [activity("z", { dlVmp: "2026-12-01" }), activity("a", { dlVmp: "2026-12-01" }), activity("last", { dlVmp: "2026-12-31" })];
  const before = structuredClone(activities);
  assert.deepEqual(board(activities).upcoming.map((a) => a.id), ["a", "z", "last"]);
  assert.deepEqual(activities, before);
});

 test("does not label undated future-year VMP as slipped work", () => {
   const result = board([activity("next-year", { year: 2027, dlVmp: null }), activity("this-year", { dlVmp: null })]);
   assert.deepEqual(result.backlog.map((a) => a.id), ["this-year"]);
 });

test("keeps future-due active VMP selectable for deliberate early planning", () => {
  const result = board([
    activity("next-month", { dlVmp: "2027-01-15" }),
    activity("next-year-undated", { year: 2027, dlVmp: null }),
    activity("done-future", { st: "done", dlVmp: "2027-02-01" }),
  ]);
  assert.deepEqual(result.other?.map((a) => a.id), ["next-month", "next-year-undated"]);
});

test("carries unfinished earlier scheduled goals even when the VMP deadline remains future", () => {
  const activities = [
    activity("unfinished", { dlVmp: "2027-01-15", _raw: { status_protocol: "in_progress" } }),
    activity("stage-done", { dlVmp: "2027-01-16", _raw: { status_protocol: "completed" } }),
    activity("vmp-done", { dlVmp: "2027-01-17", st: "done" }),
    activity("current-month", { dlVmp: "2026-12-15" }),
  ];
  const earlier = { period_kind: "week", period_start: "2026-11-23", scheduled_on: "2026-11-27", stage: "protocol" };
  const result = board(activities, [
    entry("unfinished", { id: "earlier-1", ...earlier }),
    entry("unfinished", { id: "earlier-2", ...earlier, period_start: "2026-11-16" }),
    entry("stage-done", { ...earlier }),
    entry("vmp-done", { ...earlier }),
    entry("current-month", { ...earlier, scheduled_on: "2026-11-30" }),
  ]);
  assert.deepEqual(result.backlog.map((a) => a.id), ["current-month", "unfinished"]);
  assert.deepEqual(result.upcoming, []);
  assert.deepEqual(result.other?.map((a) => a.id), ["stage-done"]);
});

test('filters combine group, actual assignee and task search without mutating rows', () => {
  const a = activity('A-01', {group:'  Hệ thống  ',name:'Nồi hấp',owner:'QA B',_raw:{owner_person_id:'person-2',support_person_id:'person-3'}});
  const e = entry('A-01', {objective:'Hoàn tất báo cáo'});
  const before = structuredClone(a);
  assert.equal(call('planningGroup',a),'Hệ thống');
  assert.equal(call('matchesPlanningFilters',a,{group:'Hệ thống',person:'person-1',search:' BÁO CÁO '},e),true);
  assert.equal(call('matchesPlanningFilters',a,{group:'Khác',person:'person-1',search:''},e),false);
  assert.equal(call('matchesPlanningFilters',a,{group:'',person:'person-2',search:''},e),false);
  assert.equal(call('matchesPlanningFilters',a,{group:'',person:'person-3',search:'a-01'}),true);
  assert.equal(call('matchesPlanningFilters',a,{group:'',person:'',search:'không tồn tại'}),false);
  assert.equal(call('planningGroup',activity('none')),'Chưa phân nhóm');
  assert.equal(call('matchesPlanningFilters',activity('none'),{group:'Chưa phân nhóm',person:'',search:''}),true);
  assert.deepEqual(a,before);
});

test('previous week spans year boundary and retains completed planned work', () => {
  const previous = call('previousPlanningWeek',getPeriod('2027-01-04'));
  assert.deepEqual(previous,{kind:'week',start:'2026-12-28',end:'2027-01-03'});
  const done = activity('done',{st:'done',actReport:'2027-01-02'});
  const rows = board([done],[entry('done',{period_kind:'week',period_start:'2026-12-28',scheduled_on:'2027-01-02',stage:'report'})],previous).planned;
  assert.equal(rows.length,1);
  assert.equal(rows[0].stageDone,true);
  assert.equal(call('planningStageDone',done,'report'),true);
});
const getPeriod = anchor => call('getPlanningPeriod','week',anchor);


test('previous-week lower limit never requests an unsupported server anchor', () => {
  assert.equal(call('previousPlanningWeek', getPeriod('2000-01-01')), null);
  assert.deepEqual(call('previousPlanningWeek', getPeriod('2000-01-03')), {
    kind:'week', start:'1999-12-27', end:'2000-01-02',
  });
});

test('Saturday send date targets the following Monday–Sunday without changing work-week keys', () => {
  for (const [today, send, start, end] of [
    ['2026-12-04','2026-11-28','2026-11-30','2026-12-06'],
    ['2026-12-05','2026-12-05','2026-12-07','2026-12-13'],
    ['2026-12-06','2026-12-05','2026-12-07','2026-12-13'],
    ['2026-12-07','2026-12-05','2026-12-07','2026-12-13'],
    ['2026-12-26','2026-12-26','2026-12-28','2027-01-03'],
    ['2028-02-26','2028-02-26','2028-02-28','2028-03-05'],
  ]) {
    assert.equal(call('defaultPlanningSendDate',today),send);
    assert.deepEqual(call('planningWeekFromSendDate',send),{kind:'week',start,end});
  }
  assert.throws(()=>call('planningWeekFromSendDate','2026-12-04'));
  assert.throws(()=>call('planningWeekFromSendDate','2026-02-30'));
  assert.throws(()=>call('planningWeekFromSendDate','2201-01-03'));
});

test('cancelled plans leave active counts and carryover, remain restorable in their own period', () => {
  const a=activity('future',{dlVmp:'2027-02-01'});
  const cancelled=entry('future',{cancelled_at:'2026-12-03T06:00:00Z',version:2});
  const previous=entry('future',{id:'older',period_start:'2026-11-01',scheduled_on:'2026-11-12',cancelled_at:'2026-11-13T00:00:00Z'});
  const result=board([a],[cancelled,previous]);
  assert.equal(result.planned.length,0);
  assert.equal(result.backlog.length,0);
  assert.equal(result.cancelled.length,1);
  assert.equal(result.cancelled[0].entry.version,2);
  assert.equal(result.other.length,1);
  const restored=board([a],[{...cancelled,cancelled_at:null,version:3}]);
  assert.equal(restored.planned.length,1);
  assert.equal(restored.cancelled.length,0);
  assert.equal(board([a],[previous],{kind:'month',start:'2026-11-01',end:'2026-11-30'}).planned.length,0);
});


test('Saturday send selection preserves the earliest supported work-week key', () => {
  assert.deepEqual(call('planningWeekFromSendDate','1999-12-25'),{kind:'week',start:'1999-12-27',end:'2000-01-02'});
  assert.throws(()=>call('planningWeekFromSendDate','1999-12-18'));
  assert.equal(call('defaultPlanningSendDate','2200-12-31'),'2200-12-27');
});

test('direct work-week defaults retain Saturday preparation and derive the previous send date', () => {
  for (const [day,start,end,send] of [
    ['2026-12-04','2026-11-30','2026-12-06','2026-11-28'],
    ['2026-12-05','2026-12-07','2026-12-13','2026-12-05'],
    ['2026-12-06','2026-12-07','2026-12-13','2026-12-05'],
    ['2026-12-07','2026-12-07','2026-12-13','2026-12-05'],
    ['2026-12-26','2026-12-28','2027-01-03','2026-12-26'],
    ['2000-01-01','2000-01-03','2000-01-09','2000-01-01'],
    ['2200-12-31','2200-12-29','2201-01-04','2200-12-27'],
  ]) {
    const p=call('defaultPlanningWeek',day);
    assert.deepEqual(p,{kind:'week',start,end});
    assert.equal(call('planningSendDate',p),send);
  }
  assert.equal(call('planningSendDate',getPeriod('2000-01-01')),'1999-12-25');
});

test('a different destination week never borrows an existing plan version', () => {
  const old=entry('a',{period_kind:'week',period_start:'2026-11-30',version:7});
  assert.equal(call('planningEntryForPeriod',old,getPeriod('2026-12-03')),old);
  assert.equal(call('planningEntryForPeriod',old,getPeriod('2026-12-09')),undefined);
  assert.equal(call('planningEntryForPeriod',entry('a',{period_start:'2027-02-01'}),getPeriod('2027-02-01')),undefined);
  const cancelled={...old,cancelled_at:'2026-12-01T00:00:00Z',version:8};
  assert.equal(call('planningEntryForPeriod',cancelled,getPeriod('2026-12-03')).version,8);
});

test('overdue work already scheduled in the chosen period leaves the unscheduled backlog', () => {
  const late = ['a', 'b', 'c'].map(id => activity(id, { dlVmp: '2026-10-01' }));
  const result = board(late, [entry('a'), entry('b', { cancelled_at: '2026-12-02T00:00:00Z' })]);
  assert.deepEqual(result.backlog.map(a => a.id), ['b', 'c'], 'cancelled plans need scheduling again');
  assert.deepEqual(result.backlogScheduled.map(a => a.id), ['a']);
  const nextWeek = board(late, [entry('a')], { kind: 'week', start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(nextWeek.backlog.map(a => a.id), ['a', 'b', 'c'], 'a month plan is not a week plan');
});

test('a failed metadata year keeps the plan readable and is reported', async () => {
  const rows = [activity('x', { year: 2025 }), activity('y')];
  const logged = [];
  const result = await call('enrichPlanningYears', rows, async year => {
    if (year === 2025) throw new Error('offline');
    return { activities: [{ id: 'y', obj: 'SAME-OBJECT', group: 'Nhóm Y' }], objects: [] };
  }, (year, error) => logged.push([year, error.message]));
  assert.deepEqual(result.activities.map(a => [a.id, a.group]), [['x', undefined], ['y', 'Nhóm Y']]);
  assert.deepEqual(result.failedYears, [2025]);
  assert.deepEqual(logged, [[2025, 'offline']]);
});
