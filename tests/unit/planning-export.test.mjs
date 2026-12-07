import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../../src/features/planning/planningModel.ts';
const report = await import('../../src/features/planning/planningExportModel.ts').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const a=(id,fields={})=>({id,code:id,obj:id,name:'Công việc '+id,type:'PQ',year:2026,st:'todo',dept:'cd',area:'C1',...fields});
const e=(id,fields={})=>({id:'e-'+id,plan_item_id:id,period_kind:'week',period_start:'2026-11-30',scheduled_on:'2026-12-04',stage:'report',objective:'Hoàn tất báo cáo',assignee_id:'p1',assignee_name:'An',version:1,...fields});
const period={kind:'week',start:'2026-11-30',end:'2026-12-06'};
const filters={group:'',person:'',search:'',department:'',area:''};
const make=(s,f={})=>{assert.equal(typeof report.buildPlanningReport,'function');return report.buildPlanningReport(s,period,{...filters,...f},'2026-12-05T05:00:00Z');};
test('department/area filters intersect existing filters, multi-department matches and missing stays explicit',()=>{
 const item=a('A',{depts:['cd','xsx'],group:'Thiết bị'});
 assert.equal(model.matchesPlanningFilters(item,{...filters,department:'xsx',area:'C1'}),true);
 assert.equal(model.matchesPlanningFilters(item,{...filters,department:'qc'}),false);
 assert.equal(model.matchesPlanningFilters(item,{...filters,department:'xsx',area:'C2'}),false);
 assert.equal(model.matchesPlanningFilters(item,{...filters,department:'xsx',group:'Khác'}),false);
 assert.equal(typeof model.planningDepartments,'function');
 assert.deepEqual(model.planningDepartments(a('M',{dept:undefined})),['Chưa khai báo']);
});
test('metadata enrichment only joins same scoped id and object, never adds rows or replaces progress',()=>{
 assert.equal(typeof model.enrichPlanningMetadata,'function');
 const original=[a('A',{dept:undefined,area:undefined,actReport:null})];
 const output=model.enrichPlanningMetadata(original,{activities:[a('A',{depts:['xsx','cd'],group:'Hệ thống',actReport:'2026-12-01'}),a('SECRET')],objects:[{code:'A',area:'C2',dept:'xsx'},{code:'SECRET',area:'SECRET'}]});
 assert.equal(output.length,1);assert.equal(output[0].actReport,null);assert.equal(output[0].area,'C2');assert.deepEqual(output[0].depts,['xsx','cd']);assert.equal(output[0].group,'Hệ thống');assert.equal(original[0].area,undefined);
 const unrelated=model.enrichPlanningMetadata(original,{activities:[a('OTHER')],objects:[{code:'A',area:'WRONG'}]});assert.equal(unrelated[0].area,undefined,'another year object without matching activity must not replace metadata');
});
test('report uses same filters in both weeks and marks unfinished unassigned previous work; cancelled excluded',()=>{
 const s={activities:[a('A'),a('B',{dept:'xsx'}),a('C'),a('D',{actReport:'2026-11-28'})],entries:[e('B')],previousEntries:['A','B','C','D'].map(id=>e(id,{id:'prev-'+id,period_start:'2026-11-23',scheduled_on:'2026-11-27',...(id==='C'?{cancelled_at:'2026-11-28T01:00:00Z'}:{})})),people:[],can_edit:false};
 const r=make(s,{department:'cd'});assert.equal(r.sections.length,2);assert.equal(r.sections[0].rows.length,0);assert.deepEqual(r.sections[1].rows.map(r=>r.id),['A','D']);assert.equal(r.stats.previous,2);assert.equal(r.stats.unfinished,1);assert.equal(r.stats.unscheduled,1);assert.equal(r.sections[1].rows[0].attention,true);assert.match(r.sections[1].rows[0].cells.join(' '),/Chưa bố trí tuần này/);assert.match(r.note,/hiện tại đã lưu/);assert.match(r.filters,/Cơ điện/);
});
test('carryover checks full current board even when assigned to another person; completion does not mean VMP complete',()=>{
 const s={activities:[a('A'),a('B',{actReport:'2026-11-28'})],entries:[e('A',{assignee_id:'p2',assignee_name:'Bình'})],previousEntries:['A','B'].map(id=>e(id,{period_start:'2026-11-23',scheduled_on:'2026-11-27'})),people:[],can_edit:false};
 const r=make(s,{person:'p1'});assert.equal(r.stats.unscheduled,0);assert.equal(r.stats.unfinished,1);assert.equal(r.sections[0].rows.length,0);assert.match(r.sections[1].rows.find(r=>r.id==='A').cells.join(' '),/Đã có lịch tuần này/);assert.match(r.sections[1].rows.find(r=>r.id==='B').cells.join(' '),/VMP chưa hoàn thành/);
});
test('empty and earliest week export have explicit metadata and no invented previous rows',()=>{
 const r=make({activities:[],entries:[],previousEntries:[],people:[],can_edit:false});assert.equal(r.stats.current,0);assert.ok(r.sections.every(s=>s.rows.length===0));assert.match(r.period,/30\/11\/2026/);assert.match(r.generatedAt,/05\/12\/2026/);
 const early=report.buildPlanningReport({activities:[],entries:[],people:[],can_edit:false},{kind:'week',start:'1999-12-27',end:'2000-01-02'},filters,'2026-12-05T05:00:00Z');assert.equal(early.sections.length,1);
});

test('form export keeps all eleven source headers and coordination/sheet response separate from planned dates',()=>{
 const snapshot={activities:[a('A')],entries:[e('A',{confirmation_required:'XSX xác nhận',agreement:'Đồng ý',proposed_schedule:'08/12/2026 09:00–11:00'})],people:[],can_edit:true};
 const r=make(snapshot);
 assert.deepEqual(r.headers,['Công việc / mục tiêu','Bộ phận / khu vực','Người thực hiện','Ngày dự kiến / hạn VMP','Giai đoạn','Mục tiêu','Báo cáo / VMP','Theo dõi tiếp','Cần xác nhận của bộ phận liên quan','Đồng ý thực hiện','Lịch chính xác']);
 assert.equal(r.sections[0].rows[0].cells.length,11);
 assert.deepEqual(r.sections[0].rows[0].cells.slice(8),['XSX xác nhận','Đồng ý','08/12/2026 09:00–11:00']);
 assert.match(r.sections[0].rows[0].cells[3],/04\/12\/2026/);
 assert.equal(snapshot.entries[0].scheduled_on,'2026-12-04');
});
