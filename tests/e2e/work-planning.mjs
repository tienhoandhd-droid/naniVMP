import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,readdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ExcelJS from 'exceljs';
import {PDFDocument} from 'pdf-lib';
import puppeteer from 'puppeteer-core';
import {CHROME,CHROME_GL_ARGS} from './chrome-path.mjs';
import {caiGiaLap,nhetPhien} from './gia-lap-supabase.mjs';
const root=process.env.VMP_E2E_URL||'http://127.0.0.1:4178/';
const sb=readFileSync(new URL('../../.env.local',import.meta.url),'utf8').match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1].trim().replace(/^['"]|['"]$/g,'');
const browser=await puppeteer.launch({executablePath:CHROME,headless:true,args:['--no-sandbox',...CHROME_GL_ARGS]});
const now=Date.UTC(2026,11,process.env.PLANNING_SATURDAY ? 5 : 3,5);
const activities=[
 {id:'OLD/2025-PQ',code:'OLD/2025-PQ',obj:'OLD',name:'Việc trôi năm trước',year:2025,state:'active',st:'over',type:'PQ',owner:'QA A',support:'QA B',dlVmp:'2025-12-31',_raw:{status_protocol:'completed',status_validation:'not_started'}},
 {id:'NEW/2026-PQ',code:'NEW/2026-PQ',obj:'NEW',name:'Mục tiêu tháng này',year:2026,state:'active',st:'todo',type:'PQ',owner:'QA A',dlVmp:'2026-12-25',_raw:{status_protocol:'completed'}},
 {id:'UNDATED/2026',code:'UNDATED/2026',obj:'UNDATED',name:'Chưa lên lịch',year:2026,state:'active',st:'plan',type:'PQ',owner:'Chưa phân công',dlVmp:null,_raw:{}},
 {id:'DONE/2025',code:'DONE/2025',obj:'DONE',name:'Hồ sơ đã xong',year:2025,state:'active',st:'done',type:'PQ',dlVmp:'2025-11-01',_raw:{status_vmp:'completed'}},
];
const people=[{id:'81000000-0000-4000-8000-000000000001',name:'QA A'}];
const previousEntries=[{id:'previous-done',plan_item_id:'DONE/2025',period_kind:'week',period_start:'2026-11-23',scheduled_on:'2026-11-27',stage:'report',objective:'Chốt báo cáo tuần trước',assignee_id:people[0].id,assignee_name:'QA A',version:1},{id:'previous-open',plan_item_id:'OLD/2025-PQ',period_kind:'week',period_start:'2026-11-23',scheduled_on:'2026-11-26',stage:'report',objective:'Báo cáo còn thiếu',assignee_id:people[0].id,assignee_name:'QA A',version:1}];
activities[3].actReport='2026-11-27';
activities.forEach(a=>{a._raw.owner_person_id=people[0].id;if(process.env.PLANNING_EXPORT){a.dept=a.id==='DONE/2025'?'qc':'cd';a.depts=[a.dept];a.area=a.id==='DONE/2025'?'C2':'C1';}});
let failCancel=false, conflictCancel=false;
let sheetStatus={enabled:!!process.env.PLANNING_STATUS,last_success_at:process.env.PLANNING_STATUS?'2026-12-03T04:50:00Z':null,last_error:null,pending:false},failSheetStatus=false,statusReads=0,planningReads=0;
let entries=[], failSave=false, failRead=false, conflict=false, rightsRevoked=false, failYearRead=false;
const click=async(p,text)=>{const ok=await p.evaluate(t=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===t);if(b){b.click();return true;}return false;},text);assert.ok(ok,`button ${text}`);};
const text=async p=>p.$eval('[data-planning-page]',el=>el.textContent);
async function open(readonly=false){
 const p=await browser.newPage();await p.setViewport({width:1280,height:900});
 await p.evaluateOnNewDocument(instant=>{const NativeDate=Date;globalThis.__planningClock=instant;globalThis.Date=class extends NativeDate {constructor(...args){super(...(args.length?args:[globalThis.__planningClock]));}static now(){return globalThis.__planningClock;}};},now);
 if(process.env.PLANNING_STATUS)await p.evaluateOnNewDocument(()=>{const interval=window.setInterval.bind(window),clear=window.clearInterval.bind(window),timers=new Map();let next=-1;window.__planningStatusIntervals=timers;window.__planningVisibility='visible';Object.defineProperty(document,'visibilityState',{get:()=>window.__planningVisibility});window.setInterval=(fn,ms,...args)=>{if(ms!==30000)return interval(fn,ms,...args);const id=next--;timers.set(id,()=>fn(...args));return id;};window.clearInterval=id=>{if(timers.has(id))timers.delete(id);else clear(id);};window.__pollPlanningStatus=()=>{for(const tick of timers.values())tick();};});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await caiGiaLap(p,{supabaseUrl:sb,nowMs:now,previewOrigin:root,mangNghiemNgat:true,suaKho:k=>{
  k.rpc_my_ui_access.screens.planning={can_view:true,data_scope:'all',actions:readonly?['view']:['view','edit']};
  if(readonly)k.rpc_my_ui_access.business_role='qa_staff';
  const watermark=k.rpc_get_vmp_watermark;
  k.rpc_get_vmp_watermark=()=>({...watermark,authorization_revision:rightsRevoked?8:7});
  const access=k.rpc_my_ui_access;
  k.rpc_my_ui_access=()=>rightsRevoked?{...access,screens:{...access.screens,planning:{...access.screens.planning,actions:['view']}}}:access;
  const dash=k.rpc_get_vmp_dashboard_v2;
  const fields=k.rpc_my_editable_progress_rights.rights[0].editable_fields;
  k.rpc_my_editable_progress_rights.rights.push({validation_code:'OLD/2025-PQ',editable_fields:fields,view_reason:'Planning old year fixture'});
  const rightsPayload=k.rpc_my_editable_progress_rights;
  k.rpc_my_editable_progress_rights=()=>rightsRevoked?{ok:true,rights:[]}:rightsPayload;
  const canonicalOld={...dash.activities[0],...activities[0],version:7,canonical_deadline:'2025-12-31',days_left:-337,status_as_of:'2026-12-03',_raw:{...dash.activities[0]._raw,...activities[0]._raw,version:7,tt_de_cuong:'not_started',tt_tham_dinh:'not_started',tt_bao_cao:'not_started',tt_vmp:'not_started',ngay_de_cuong:null,ngay_tham_dinh:null,ngay_bao_cao:null,ngay_vmp:null}};
  k.rpc_get_vmp_dashboard_v2=args=>args.p_year===2025&&failYearRead?null:{...dash,...(process.env.PLANNING_EXPORT?{objects:activities.map(a=>({code:a.obj,dept:a.dept,area:a.area,name:a.name}))}:{}),year:args.p_year,authorization_revision:rightsRevoked?'8':'7',activities:activities.filter(a=>a.year===args.p_year).map(a=>({...dash.activities[0],...a,...(a.id==='OLD/2025-PQ'?canonicalOld:{}),group:a.id==='UNDATED/2026'?null:'Hệ thống'}))};
  k.rpc_update_progress=args=>{
   assert.equal(args.p_validation_code,'OLD/2025-PQ');
   if(args.p_expected_version!==canonicalOld.version)return {ok:false,code:'version_conflict',error:'Phiên bản đã thay đổi'};
   assert.ok(args.p_reason);canonicalOld.version++;canonicalOld._raw.version=canonicalOld.version;
   if(args.p_patch.status_protocol)canonicalOld._raw.tt_de_cuong=args.p_patch.status_protocol;
   if(process.env.PLANNING_READBACK_FAIL)failYearRead=true;
   return {ok:true,version:canonicalOld.version};
  };
  k.rpc_work_plan_sheet_status=()=>{statusReads++;return failSheetStatus?{ok:false,error:'private provider credential detail'}:{ok:true,...sheetStatus};};
  k.rpc_get_work_planning=args=>{planningReads++;return failRead?{ok:false,error:'Không tải được kế hoạch thử nghiệm'}:{ok:true,can_edit:!readonly&&!rightsRevoked,activities,entries:args.p_anchor==='2026-11-29'?previousEntries:entries,people:readonly?[]:people};};
  k.rpc_cancel_work_plan=a=>{
   if(failCancel)return {ok:false,error:'Không bỏ được kế hoạch thử nghiệm'};
   if(conflictCancel)return {ok:false,error_code:'CONFLICT',error:'Kế hoạch đã thay đổi. Tải lại trước khi bỏ công việc.'};
   const old=entries.find(e=>e.id===a.p_plan_id);assert.ok(old);assert.equal(a.p_expected_version,old.version);assert.ok(a.p_reason.trim());
   const entry={...old,cancelled_at:'2026-12-03T06:00:00Z',version:old.version+1};entries=entries.map(e=>e.id===old.id?entry:e);return {ok:true,entry};
  };
  k.rpc_save_work_plan=a=>{
   assert.equal('p_confirmation_required' in a,false);assert.equal('p_agreement' in a,false);
   if(failSave)return {ok:false,error:'Chưa lưu được kế hoạch thử nghiệm'};
   if(conflict)return {ok:false,error_code:'CONFLICT',error:'Kế hoạch đã thay đổi. Tải lại để xem bản mới trước khi sửa.'};
   const d=new Date(a.p_anchor+'T00:00:00Z');if(a.p_kind==='month')d.setUTCDate(1);else d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
   const start=d.toISOString().slice(0,10);
   const old=entries.find(e=>e.plan_item_id===a.p_plan_item_id&&e.period_kind===a.p_kind&&e.period_start===start);
   if(a.p_expected_version!==(old?.version??0))return {ok:false,error_code:'CONFLICT',error:'Kế hoạch đã thay đổi. Tải lại để xem bản mới trước khi sửa.'};assert.ok(a.p_reason.trim());
   const entry={confirmation_required:old?.confirmation_required??'',agreement:old?.agreement??'',proposed_schedule:old?.proposed_schedule??'',cancelled_at:null,id:old?.id??`plan-${entries.length}`,plan_item_id:a.p_plan_item_id,period_kind:a.p_kind,period_start:start,scheduled_on:a.p_scheduled_on,stage:a.p_stage,objective:a.p_objective,assignee_id:a.p_assignee_id,assignee_name:'QA A',version:(old?.version??0)+1};
   entries=entries.filter(e=>e.id!==entry.id).concat(entry);return {ok:true,entry};
  };
 }});await nhetPhien(p,{supabaseUrl:sb,nowMs:now});await p.goto(root+'#v=planning',{waitUntil:'networkidle0'});
 await p.waitForSelector('[data-planning-page]',{timeout:12000});return {p,errors};
}
async function fill(p){
 await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');
 await p.select('#planning-stage','vmp');await p.select('#planning-assignee',people[0].id);
 await p.focus('#planning-objective');await p.keyboard.sendCharacter('Hoàn tất VMP tồn năm trước');
 await p.$eval('#planning-day',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-04');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
 await p.type('#planning-reason','Ưu tiên hoàn thành VMP');
}
try{
 const {p,errors}=await open();
 const checkSheetLink=async page=>{const link=await page.$eval('[data-planning-sheet-link]',e=>({href:e.href,target:e.target,rel:e.rel,text:e.textContent}));assert.equal(link.href,'https://docs.google.com/spreadsheets/d/1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE/edit');assert.equal(link.target,'_blank');assert.match(link.rel,/noopener/);assert.match(link.rel,/noreferrer/);assert.equal(link.text,'Mở Google Sheets kế hoạch');};
 await checkSheetLink(p);
 if(process.env.PLANNING_STATUS){
  entries=[{id:'status-week',plan_item_id:'NEW/2026-PQ',period_kind:'week',period_start:'2026-11-30',scheduled_on:'2026-12-04',stage:'report',objective:'Kế hoạch đang đồng bộ',assignee_id:people[0].id,assignee_name:'QA A',version:1,confirmation_required:'XSX xác nhận',agreement:'Chờ phản hồi',proposed_schedule:'04/12 buổi sáng'}];
  await p.waitForSelector('[data-planning-sheet-status]',{timeout:5000});await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-saved-plans] tbody tr');await p.waitForNetworkIdle({idleTime:100});
  const poll=async()=>{await p.evaluate(()=>window.__pollPlanningStatus());await p.waitForNetworkIdle({idleTime:100});};
  const before=planningReads,statusBefore=statusReads;await poll();await poll();assert.equal(planningReads,before,'unchanged status does not refetch planning');assert.ok(statusReads>statusBefore,'status itself is polled');
  await p.evaluate(()=>{window.__planBlanked=false;new MutationObserver(()=>{if(!document.querySelector('[data-saved-plans]'))window.__planBlanked=true;}).observe(document.querySelector('[data-planning-page]'),{childList:true,subtree:true});});
  entries[0].proposed_schedule='04/12/2026 10:00–12:00';sheetStatus={...sheetStatus,last_success_at:'2026-12-03T04:52:00Z'};await poll();await p.waitForFunction(()=>document.querySelector('[data-saved-plans] tbody tr td:last-child')?.textContent==='04/12/2026 10:00–12:00');assert.ok(planningReads>before,'new sync refreshes the actual planning data');assert.equal(await p.evaluate(()=>window.__planBlanked),false,'background refresh keeps the table on screen');
  const dir=mkdtempSync(join(tmpdir(),'vmp-planning-sync-')),cdp=await p.createCDPSession();await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});await click(p,'Xuất Excel');let filename;for(let i=0;i<100;i++){filename=readdirSync(dir).find(f=>f.endsWith('.xlsx'));if(filename)break;await new Promise(r=>setTimeout(r,50));}assert.ok(filename,'updated schedule XLSX downloaded');const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(join(dir,filename));assert.equal(wb.getWorksheet('Kế hoạch tuần').getCell('K7').value,'04/12/2026 10:00–12:00');
  await p.click('[data-saved-plans] [data-edit-plan]');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');await p.keyboard.press('End');await p.keyboard.sendCharacter(' · bản đang soạn');const draft=await p.$eval('#planning-objective',e=>e.value),readsWithDraft=planningReads;
  entries[0].proposed_schedule='05/12 buổi chiều';sheetStatus={...sheetStatus,last_success_at:'2026-12-03T04:54:00Z'};await poll();assert.ok(await p.$('#planning-objective'),'new sync must not close an open edit form');assert.equal(await p.$eval('#planning-objective',e=>e.value),draft);assert.equal(planningReads,readsWithDraft,'dirty form defers planning reload');
  await click(p,'Hủy');await p.waitForSelector('#planning-objective',{hidden:true});await poll();await p.waitForFunction(()=>document.querySelector('[data-saved-plans] tbody tr td:last-child')?.textContent==='05/12 buổi chiều');
  await p.click('[data-saved-plans] [data-cancel-plan]');await p.waitForSelector('#planning-cancel-reason');await p.type('#planning-cancel-reason','Lý do đang soạn');const readsWithCancel=planningReads;entries[0].proposed_schedule='06/12 buổi sáng';sheetStatus={...sheetStatus,last_success_at:'2026-12-03T04:56:00Z'};await poll();assert.equal(await p.$eval('#planning-cancel-reason',e=>e.value),'Lý do đang soạn');assert.equal(planningReads,readsWithCancel,'sync does not close cancellation draft');await click(p,'Giữ công việc');await poll();await p.waitForFunction(()=>document.querySelector('[data-saved-plans] tbody tr td:last-child')?.textContent==='06/12 buổi sáng');
  entries[0].proposed_schedule='07/12 buổi tối';sheetStatus={...sheetStatus,last_success_at:'2026-12-03T04:58:00Z'};const readsBeforeHiding=planningReads;await p.evaluate(()=>{window.__pollPlanningStatus();window.__planningVisibility='hidden';});await p.waitForNetworkIdle({idleTime:100});assert.equal(planningReads,readsBeforeHiding,'status finishing after page hides must defer the planning read');await p.evaluate(()=>{window.__planningVisibility='visible';document.dispatchEvent(new Event('visibilitychange'));});await p.waitForFunction(()=>document.querySelector('[data-saved-plans] tbody tr td:last-child')?.textContent==='07/12 buổi tối');
  failSheetStatus=true;await poll();assert.match(await p.$eval('[data-planning-sheet-status]',e=>e.textContent),/Chưa kiểm tra được đồng bộ/);assert.match(await p.$eval('[data-planning-sheet-status]',e=>e.textContent),/Lần thành công gần nhất/);assert.doesNotMatch(await text(p),/private provider credential/);failSheetStatus=false;
  sheetStatus={...sheetStatus,pending:true};await poll();assert.match(await p.$eval('[data-planning-sheet-status]',e=>e.textContent),/Đang chờ cập nhật/);sheetStatus={...sheetStatus,pending:false};
  sheetStatus={...sheetStatus,last_error:'uncertain provider details',needs_review:true};await poll();assert.match(await p.$eval('[data-planning-sheet-status]',e=>e.textContent),/cần được kiểm tra trước khi tiếp tục/);assert.doesNotMatch(await p.$eval('[data-planning-sheet-status]',e=>e.textContent),/sẽ thử lại|uncertain provider/);assert.equal(await p.$eval('[data-planning-sheet-status]',e=>e.getAttribute('role')+' '+e.className),'alert kp-warning','stopped sync is prominent');sheetStatus={...sheetStatus,last_error:null,needs_review:false};
  await poll();assert.equal(await p.$eval('[data-planning-sheet-status]',e=>e.getAttribute('role')),'status');
  failYearRead=true;await click(p,'Cập nhật');await p.waitForSelector('[data-planning-metadata-warning]');assert.ok(await p.$('[data-saved-plans] tbody tr'),'metadata failure keeps the plan');assert.equal(await p.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Xuất Excel')),false,'no export with incomplete metadata');
  failYearRead=false;await click(p,'Thử lại');await p.waitForSelector('[data-planning-metadata-warning]',{hidden:true});await p.waitForNetworkIdle({idleTime:100});
  await p.evaluate(()=>{window.__planningVisibility='hidden';});const hiddenReads=statusReads;await poll();assert.equal(statusReads,hiddenReads,'hidden page does not poll');await p.evaluate(()=>{window.__planningVisibility='visible';document.dispatchEvent(new Event('visibilitychange'));});await p.waitForNetworkIdle({idleTime:100});assert.ok(statusReads>hiddenReads,'visible page resumes status check');
  await p.evaluate(()=>{window.location.hash='#v=today';});await p.waitForSelector('[data-planning-page]',{hidden:true});const unmountedReads=statusReads;await poll();assert.equal(statusReads,unmountedReads,'unmounted planning status stops polling');
  const ro=await open(true);await checkSheetLink(ro.p);await ro.p.waitForSelector('[data-planning-sheet-status]');assert.equal(await ro.p.$$eval('[data-edit-plan]',es=>es.length),0);await ro.p.close();assert.deepEqual(errors,[]);console.log('PASS planning sync status: changed-only readback/XLSX, draft deferral, visibility/unmount cleanup and readonly');await p.close();
 }else if(process.env.PLANNING_FORM){
  entries=[{id:'response-week',plan_item_id:'NEW/2026-PQ',period_kind:'week',period_start:'2026-11-30',scheduled_on:'2026-12-04',stage:'report',objective:'Kế hoạch phối hợp',assignee_id:people[0].id,assignee_name:'QA A',version:1,confirmation_required:'XSX xác nhận',agreement:'Chờ phản hồi',proposed_schedule:'08/12/2026 09:00–11:00'}];
  await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-saved-plans] tbody tr');
  const headers=['Công việc / mục tiêu','Bộ phận / khu vực','Người thực hiện','Ngày dự kiến / hạn VMP','Giai đoạn','Mục tiêu','Báo cáo / VMP','Theo dõi tiếp','Cần xác nhận của bộ phận liên quan','Đồng ý thực hiện','Lịch chính xác'];
  assert.deepEqual(await p.$$eval('[data-saved-plans] thead th',es=>es.map(e=>e.textContent)),headers);
  assert.equal(await p.$$eval('[data-saved-plans] tbody tr:first-child td',es=>es.length),11);
  const checkFormReadability=async()=>{const layout=await p.$eval('[data-saved-plans] table',table=>({widths:[...table.querySelectorAll('thead th')].map(cell=>cell.getBoundingClientRect().width),headerHeight:table.querySelector('thead').getBoundingClientRect().height}));assert.ok(layout.widths.every(width=>width>=120),'each form column has readable width: '+JSON.stringify(layout.widths));assert.ok(layout.headerHeight<=130,'eleven-column header does not wrap into single letters: '+layout.headerHeight);return layout;};
  await p.setViewport({width:1440,height:1000});const desktopLayout=await checkFormReadability();assert.equal(await p.$$eval('.kp-backlog thead th',es=>es.length),6,'candidate table retains six columns');
  assert.equal(await p.$eval('[data-saved-plans] tbody tr:first-child td:last-child',e=>e.textContent),'08/12/2026 09:00–11:00');
  await p.click('[data-saved-plans] [data-edit-plan]');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');
  assert.equal(await p.$eval('#planning-confirmation',e=>e.value),'XSX xác nhận');
  assert.equal(await p.$eval('#planning-agreement',e=>e.value),'Chờ phản hồi');
  assert.equal(await p.$eval('#planning-proposed',e=>e.readOnly),true);
  assert.equal(await p.$eval('#planning-confirmation',e=>e.readOnly),true);assert.equal(await p.$eval('#planning-agreement',e=>e.readOnly),true);
  entries[0].confirmation_required='QC phản hồi mới';entries[0].agreement='Đã phản hồi';entries[0].proposed_schedule='09/12/2026 10:00';await p.keyboard.press('End');await p.keyboard.sendCharacter(' điều chỉnh trên web');
  await p.type('#planning-reason','Cập nhật xác nhận phối hợp');await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
  assert.equal(entries[0].confirmation_required,'QC phản hồi mới');assert.equal(entries[0].agreement,'Đã phản hồi');assert.equal(entries[0].scheduled_on,'2026-12-04');assert.equal(entries[0].proposed_schedule,'09/12/2026 10:00');assert.match(entries[0].objective,/điều chỉnh trên web/);
  await p.reload({waitUntil:'networkidle0'});await p.waitForSelector('[data-saved-plans]');await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-saved-plans] tbody tr');assert.match(await text(p),/QC phản hồi mới/);
  await p.setViewport({width:390,height:844});const mobileLayout=await checkFormReadability();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.equal(await p.$eval('[data-saved-plans] .kp-table-scroll',e=>e.scrollWidth>e.clientWidth&&e.tabIndex===0),true,'mobile form scrolls inside the focusable table region');
  const ro=await open(true);await checkSheetLink(ro.p);await click(ro.p,'Kế hoạch tuần');await ro.p.waitForSelector('[data-saved-plans] tbody tr');assert.equal(await ro.p.$$eval('[data-edit-plan]',es=>es.length),0);await ro.p.close();
  assert.deepEqual(errors,[]);console.log('PASS planning form eleven columns, coordination save/readback, Sheets schedule read-only, readonly/mobile',JSON.stringify({desktopLayout,mobileLayout}));await p.close();
 }else if(process.env.PLANNING_EXPORT){
  const dir=mkdtempSync(join(tmpdir(),'vmp-planning-export-'));const cdp=await p.createCDPSession();await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
  const download=async(ext,action)=>{for(const f of readdirSync(dir).filter(f=>f.endsWith(ext)))unlinkSync(join(dir,f));const before=new Set(readdirSync(dir));await action();for(let i=0;i<200;i++){const file=readdirSync(dir).find(f=>f.endsWith(ext)&&!before.has(f));if(file)return join(dir,file);await new Promise(r=>setTimeout(r,50));}throw Error('No '+ext+' download');};
  entries=[{id:'this-week',plan_item_id:'NEW/2026-PQ',period_kind:'week',period_start:'2026-11-30',scheduled_on:'2026-12-04',stage:'report',objective:'Kế hoạch gửi Cơ điện',confirmation_required:'XSX xác nhận',agreement:'Đồng ý',proposed_schedule:'08/12/2026 09:00–11:00',assignee_id:people[0].id,assignee_name:'QA A',version:1}];
  await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-previous-week]');
  await p.select('[aria-label="Lọc bộ phận"]','cd');await p.select('[aria-label="Lọc khu vực"]','C1');
  const file=await download('.xlsx',()=>click(p,'Xuất Excel'));const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);assert.deepEqual(wb.worksheets.map(s=>s.name),['Tổng quan','Kế hoạch tuần','Kết quả tuần trước']);assert.match(wb.getWorksheet('Kế hoạch tuần').getCell('A7').value,/NEW\/2026-PQ/);assert.match(wb.getWorksheet('Kết quả tuần trước').getCell('A7').value,/OLD\/2025-PQ/);assert.equal(wb.getWorksheet('Kết quả tuần trước').getCell('H7').value,'Chưa bố trí tuần này');assert.doesNotMatch(JSON.stringify(wb.model),/Hồ sơ đã xong/);assert.equal(wb.getWorksheet('Tổng quan').getCell('B8').value,1);assert.equal(wb.getWorksheet('Kế hoạch tuần').getCell('I7').value,'XSX xác nhận');assert.equal(wb.getWorksheet('Kế hoạch tuần').getCell('J7').value,'Đồng ý');assert.equal(wb.getWorksheet('Kế hoạch tuần').getCell('K7').value,'08/12/2026 09:00–11:00');assert.equal(wb.getWorksheet('Kế hoạch tuần').autoFilter,'A6:K7');
  await p.evaluate(()=>{const original=window.fetch;window.fetch=(...args)=>String(args[0]).includes('VMPExport-Regular')?Promise.reject(Error('font temporarily unavailable')):original(...args);window.__restoreExportFetch=()=>{window.fetch=original;};});
  await click(p,'Xuất PDF');await p.waitForFunction(()=>document.querySelector('[data-export-error]'));assert.equal(readdirSync(dir).some(f=>f.endsWith('.pdf')),false);await p.evaluate(()=>window.__restoreExportFetch());
  const pdf=await download('.pdf',()=>click(p,'Xuất PDF'));const document=await PDFDocument.load(readFileSync(pdf));assert.equal(document.getPageCount(),2);assert.match(document.getTitle(),/30\/11\/2026/);
  for(const f of readdirSync(dir).filter(f=>f.endsWith('.pdf')))unlinkSync(join(dir,f));
  await p.evaluate(()=>{const original=window.fetch;window.__releaseExport=null;window.fetch=(...args)=>String(args[0]).includes('VMPExport-Regular')?new Promise((resolve,reject)=>{window.__releaseExport=()=>original(...args).then(resolve,reject);}):original(...args);window.__restoreExportFetch=()=>{window.fetch=original;};});
  await click(p,'Xuất PDF');await p.waitForFunction(()=>!!window.__releaseExport);await p.select('[aria-label="Lọc khu vực"]','C2');await p.evaluate(()=>{window.__releaseExport();delete window.__releaseExport;window.__restoreExportFetch();});await new Promise(r=>setTimeout(r,600));assert.equal(readdirSync(dir).some(f=>f.endsWith('.pdf')),false,'changing scope cancels stale export download');await p.select('[aria-label="Lọc khu vực"]','C1');
  await p.evaluate(()=>{const original=window.fetch;window.__releaseExport=null;window.fetch=(...args)=>String(args[0]).includes('VMPExport-Regular')?new Promise((resolve,reject)=>{window.__releaseExport=()=>original(...args).then(resolve,reject);}):original(...args);window.__restoreExportFetch=()=>{window.fetch=original;};});
  await click(p,'Xuất PDF');await p.waitForFunction(()=>!!document.querySelector('.kp-export[aria-busy="true"]'));assert.equal(await p.$$eval('.kp-export button',es=>es.every(e=>e.disabled)),true,'both actions disabled during generation');await p.waitForFunction(()=>!!window.__releaseExport);await click(p,'Kế hoạch tháng');await p.waitForSelector('.kp-export',{hidden:true});await p.evaluate(()=>{window.__releaseExport();delete window.__releaseExport;window.__restoreExportFetch();});await new Promise(r=>setTimeout(r,600));assert.equal(readdirSync(dir).some(f=>f.endsWith('.pdf')),false,'unmount cancels stale export download');await click(p,'Kế hoạch tuần');await p.waitForSelector('.kp-export');
  await p.type('[aria-label="Tìm công việc"]','không tồn tại');const emptyFile=await download('.xlsx',()=>click(p,'Xuất Excel'));const empty=new ExcelJS.Workbook();await empty.xlsx.readFile(emptyFile);assert.match(empty.getWorksheet('Kết quả tuần trước').getCell('A7').value,/Không có công việc/);
  await click(p,'Xóa bộ lọc');await p.setViewport({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.ok(await p.$('[aria-label="Lọc bộ phận"]'));
  const {p:read}=await open(true);await click(read,'Kế hoạch tuần');await read.waitForSelector('[data-previous-week]');await click(read,'Xuất Excel');await read.waitForFunction(()=>document.body.textContent.includes('Đã xuất Excel'));assert.equal(await read.$$eval('[data-edit-plan]',es=>es.length),0);await read.close();
  assert.deepEqual(errors,[]);console.log('PASS planning export: scoped department/area Excel+PDF downloads, previous completion/carryover, font failure/retry, empty, readonly/mobile');await p.close();
 }else if(process.env.PLANNING_PICK_TARGET){
  entries=[{id:'existing-target',plan_item_id:'OLD/2025-PQ',period_kind:'week',period_start:'2026-12-14',scheduled_on:'2026-12-16',stage:'report',objective:'Giữ kế hoạch tuần cũ',assignee_id:people[0].id,assignee_name:'QA A',version:4}];
  await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-month-plans]');
  await p.click('[data-planning-item="OLD/2025-PQ"] [data-add-plan]');await p.waitForSelector('#planning-objective');await fill(p);
  await p.$eval('[aria-label="Tuần thực hiện công việc"]',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-16');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.deepEqual(await p.$eval('#planning-day',e=>({value:e.value,min:e.min,max:e.max})),{value:'2026-12-14',min:'2026-12-14',max:'2026-12-20'});
  await click(p,'Lưu kế hoạch');await p.waitForFunction(()=>document.body.textContent.includes('Kế hoạch đã thay đổi'));
  assert.equal(entries.length,1);assert.equal(entries[0].version,4);assert.equal(entries[0].objective,'Giữ kế hoạch tuần cũ');
  assert.equal(await p.$eval('#planning-objective',e=>e.value),'Hoàn tất VMP tồn năm trước','collision retains draft');
  await p.$eval('[aria-label="Tuần thực hiện công việc"]',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-09');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
  await p.waitForFunction(()=>document.querySelector('.kp-scope')?.textContent.includes('07/12/2026'));
  await p.waitForSelector('[data-saved-plans] tbody tr');
  assert.equal(entries.length,2);assert.equal(entries.find(e=>e.id==='existing-target').version,4);
  const saved=entries.find(e=>e.id!=='existing-target');assert.equal(saved.period_start,'2026-12-07');assert.equal(saved.scheduled_on,'2026-12-07');assert.equal(saved.version,1);
  assert.match(await p.$eval('[data-saved-plans]',e=>e.textContent),/Hoàn tất VMP tồn năm trước/);
  await p.reload({waitUntil:'networkidle0'});await p.waitForSelector('[data-saved-plans]');await click(p,'Kế hoạch tuần');
  await p.$eval('[aria-label="Tuần thực hiện"]',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-09');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.waitForFunction(()=>document.querySelector('[data-saved-plans]')?.textContent.includes('Hoàn tất VMP tồn năm trước'));
  await p.click('[data-saved-plans] [data-edit-plan]');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');
  await p.type('#planning-objective',' (điều chỉnh)');await p.type('#planning-reason','Sửa đúng tuần đã lưu');await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
  assert.equal(entries.find(e=>e.id===saved.id).version,2,'same-week edit uses existing version');
  const beforeCopy=structuredClone(entries.find(e=>e.id===saved.id));
  await p.click('[data-saved-plans] [data-edit-plan]');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');
  await p.$eval('[aria-label="Tuần thực hiện công việc"]',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-23');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.match(await p.$eval('[role=dialog]',e=>e.textContent),/Kế hoạch tuần cũ giữ nguyên/);
  await p.type('#planning-reason','Lập thêm cho tuần khác');await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
  await p.waitForFunction(()=>document.querySelector('.kp-scope')?.textContent.includes('21/12/2026'));
  await p.waitForSelector('[data-saved-plans] tbody tr');
  assert.equal(entries.length,3);assert.deepEqual(entries.find(e=>e.id===saved.id),beforeCopy,'another-week creation preserves original plan byte-for-byte');
  assert.equal(entries.find(e=>e.period_start==='2026-12-21').version,1);
  assert.deepEqual(errors,[]);console.log('PASS target-week selection/collision/draft/readback/reload, same-week versioned edit, other-week creation preserves source');await p.close();
 }else if(process.env.PLANNING_CANCEL_REVOKE){
  await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-month-plans]');
  await p.click('[data-planning-item="OLD/2025-PQ"] [data-add-plan]');await p.waitForSelector('#planning-objective');await fill(p);await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
  await p.click('[data-saved-plans] [data-cancel-plan]');await p.waitForSelector('#planning-cancel-reason');
  await p.type('#planning-cancel-reason','Chưa gửi yêu cầu');rightsRevoked=true;await p.evaluate(()=>{window.__planningClock+=2000;window.dispatchEvent(new Event('focus'));});
  await p.waitForSelector('#planning-cancel-reason',{hidden:true,timeout:15000});
  assert.equal(entries[0].version,1,'revoked cancellation dialog does not send mutation');
  assert.equal(await p.$$eval('[data-add-plan],[data-edit-plan],[data-cancel-plan],[data-restore-plan]',es=>es.length),0);
  console.log('PASS cancellation dialog closes on edit permission revoke without mutation');await p.close();
 }else if(process.env.PLANNING_SATURDAY){
  await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-previous-week]');
  assert.match(await p.$eval('.kp-scope',e=>e.textContent),/07\/12\/2026.*13\/12\/2026/,'Saturday prepares next Monday–Sunday');
  assert.equal(await p.$eval('[aria-label="Tuần thực hiện"]',e=>e.value),'2026-12-07');
  assert.match(await p.$eval('#planning-week-info',e=>e.textContent),/05\/12\/2026/,'derived Saturday send date');
  await p.click('[data-planning-item="OLD/2025-PQ"] [data-add-plan]');await p.waitForSelector('#planning-day');
  assert.deepEqual(await p.$eval('#planning-day',e=>({value:e.value,min:e.min,max:e.max})),{value:'2026-12-07',min:'2026-12-07',max:'2026-12-13'});
  await click(p,'Hủy');
  await p.$eval('[aria-label="Tuần thực hiện"]',e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-12-16');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.waitForFunction(()=>document.querySelector('.kp-scope').textContent.includes('14/12/2026'));
  assert.match(await p.$eval('#planning-week-info',e=>e.textContent),/12\/12\/2026/);
  await click(p,'Kế hoạch tháng');await p.select('[aria-label="Tháng kế hoạch"]','1');await click(p,'Kế hoạch tuần');
  assert.match(await p.$eval('.kp-scope',e=>e.textContent),/14\/12\/2026.*20\/12\/2026/,'independent month state');
  console.log('PASS Saturday preparation, direct work-week selection, derived send date and independent month state');await p.close();
 }else if(process.env.PLANNING_LINK_ONLY){
  if(process.env.PLANNING_PREVIOUS_LINK){await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-previous-week]');}
  await p.click(process.env.PLANNING_PREVIOUS_LINK ? '[data-previous-week] tbody tr:first-child button:last-child' : '[data-planning-item="OLD/2025-PQ"] button:last-child');
  await p.waitForFunction(()=>[...document.querySelectorAll('[role=dialog]')].some(e=>e.textContent.includes('OLD/2025-PQ')),{timeout:10000});
  if(process.env.PLANNING_SAVE_TWICE){
   await p.waitForSelector('#pem-tt_de_cuong');await p.select('#pem-tt_de_cuong','Đang thực hiện');await p.type('#pem-ly-do','Cập nhật công việc tồn');await click(p,'Lưu 1 thay đổi');await p.waitForSelector('[role=dialog]',{hidden:true});await p.waitForNetworkIdle({idleTime:1200,timeout:15000});
   if(process.env.PLANNING_READBACK_FAIL){
    await p.waitForFunction(()=>document.body.textContent.includes('Đã lưu tiến độ nhưng chưa tải lại được hồ sơ'));
    assert.equal(await p.$$eval('[data-progress-item="OLD/2025-PQ"]',e=>e.length),0,'failed readback clears stale older item');
   }else{
   await p.click('[data-progress-item="OLD/2025-PQ"] button[title="Cập nhật tiến độ"]');await p.waitForSelector('#pem-tt_de_cuong');
   assert.equal(await p.$eval('#pem-tt_de_cuong',e=>e.value),'Đang thực hiện','old-year progress readback after save');
   await p.select('#pem-tt_de_cuong','Chưa hoàn thành');await p.type('#pem-ly-do','Điều chỉnh theo bản mới');await click(p,'Lưu 1 thay đổi');await p.waitForSelector('[role=dialog]',{hidden:true});await p.waitForNetworkIdle({idleTime:1200,timeout:15000});
   await p.click('[data-progress-item="OLD/2025-PQ"] button[title="Cập nhật tiến độ"]');await p.waitForSelector('#pem-tt_de_cuong');
   assert.equal(await p.$eval('#pem-tt_de_cuong',e=>e.value),'Chưa hoàn thành','second save used fresh expected version');
   }
  }
  rightsRevoked=true;await p.evaluate(()=>{window.__planningClock+=2000;window.dispatchEvent(new Event('focus'));});await p.waitForSelector('[role=dialog]',{hidden:true});
  console.log('PASS prior year planner opens canonical progress form and closes on rights revoke');await p.close();process.exitCode=0;
 }else{
 assert.ok(await p.$('.kp-backlog table'),'review work is a semantic table');
 assert.match(await text(p),/Việc trôi năm trước/);assert.match(await text(p),/Chưa lên lịch/);
 assert.doesNotMatch(await text(p),/Hồ sơ đã xong/);
 await p.click('[data-planning-item="OLD/2025-PQ"] [data-add-plan]');await p.waitForSelector('#planning-objective');await fill(p);
 failSave=true;await click(p,'Lưu kế hoạch');await p.waitForFunction(()=>document.body.textContent.includes('Chưa lưu được kế hoạch thử nghiệm'));
 assert.equal(await p.$eval('#planning-objective',e=>e.value),'Hoàn tất VMP tồn năm trước');
 failSave=false;await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
 assert.match(await p.$eval('[data-saved-plans]',e=>e.textContent),/Hoàn tất VMP tồn năm trước/);
 const stats=()=>p.$$eval('.kp-stats strong',es=>es.map(e=>e.textContent));
 assert.equal(await p.$$eval('[data-backlog-scheduled] [data-planning-item="OLD/2025-PQ"]',es=>es.length),1,'scheduled work moves out of the unscheduled backlog');
 assert.deepEqual(await stats(),['1','0/1','0/1','1']);
 await p.type('[aria-label="Tìm công việc"]','không có việc này');assert.deepEqual(await stats(),['0','0/0','0/0','0'],'statistics follow the filters');await click(p,'Xóa bộ lọc');
 await p.reload({waitUntil:'networkidle0'});await p.waitForSelector('[data-saved-plans]');
 assert.match(await p.$eval('[data-saved-plans]',e=>e.textContent),/Hoàn tất VMP tồn năm trước/);
 await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-month-plans]');
 assert.match(await p.$eval('[data-month-plans]',e=>e.textContent),/Hoàn tất VMP tồn năm trước/);
 await p.click('[data-planning-item="OLD/2025-PQ"] [data-add-plan]');await p.waitForSelector('#planning-objective');await fill(p);await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-objective',{hidden:true});
 assert.ok(await p.$('[data-saved-plans] table'),'weekly plan is a semantic table');
 assert.equal(await p.$$eval('[data-previous-week] tbody tr',es=>es.length),2,'previous week includes completed and incomplete entries');
 assert.match(await p.$eval('[data-previous-week]',e=>e.textContent),/Chốt báo cáo tuần trước/);
 assert.match(await p.$eval('[data-previous-week] .kp-result',e=>e.textContent),/1\/2 mục tiêu đã đạt · 1\/2 báo cáo đã hoàn thành · 1\/2 VMP đã hoàn thành/);
 assert.match(await p.$eval('[data-previous-week] tbody tr:first-child',e=>e.textContent),/Báo cáo chưa hoàn thành/);
 assert.match(await p.$eval('[data-previous-week] tbody tr:last-child',e=>e.textContent),/Báo cáo đã hoàn thành/);
 assert.equal(await p.$$eval('[data-previous-week] [data-edit-plan]',es=>es.length),0);
 await p.select('[aria-label="Lọc nhóm việc"]','Hệ thống');
 await p.select('[aria-label="Lọc người thực hiện"]',people[0].id);
 await p.type('[aria-label="Tìm công việc"]','Chốt báo cáo');
 assert.equal(await p.$$eval('[data-previous-week] tbody tr',es=>es.length),1,'combined filters apply to previous results');
 assert.equal(await p.$$eval('[data-saved-plans] tbody tr',es=>es.length),0,'search excludes nonmatching current tasks');
 await click(p,'Xóa bộ lọc');
 assert.equal(await p.$$eval('[data-previous-week] tbody tr',es=>es.length),2,'reset restores rows');
 await p.select('[aria-label="Lọc nhóm việc"]','Chưa phân nhóm');
 assert.equal(await p.$$eval('.kp-backlog tbody tr',es=>es.length),1,'ungrouped filter uses canonical dashboard group');
 await click(p,'Xóa bộ lọc');
 await p.click('[data-saved-plans] [data-cancel-plan]');await p.waitForSelector('#planning-cancel-reason');
 await click(p,'Giữ công việc');assert.equal(entries.find(e=>e.period_kind==='week').version,1,'dismiss does not cancel');
 await p.click('[data-saved-plans] [data-cancel-plan]');await p.waitForSelector('#planning-cancel-reason');
 await p.type('#planning-cancel-reason','Chọn nhầm công việc');failCancel=true;await click(p,'Xác nhận bỏ');
 await p.waitForFunction(()=>document.body.textContent.includes('Không bỏ được kế hoạch thử nghiệm'));
 assert.equal(entries.find(e=>e.period_kind==='week').version,1,'failed cancel leaves server row unchanged');
 failCancel=false;conflictCancel=true;await click(p,'Xác nhận bỏ');
 await p.waitForFunction(()=>document.body.textContent.includes('Kế hoạch đã thay đổi. Tải lại trước khi bỏ công việc.'));
 conflictCancel=false;await click(p,'Xác nhận bỏ');await p.waitForSelector('#planning-cancel-reason',{hidden:true});
 assert.equal(await p.$$eval('[data-saved-plans] tbody tr',es=>es.length),0,'removed work leaves active plans');
 assert.equal(await p.$$eval('[data-cancelled-plans] tbody tr',es=>es.length),1,'removed work stays in archive');
 await p.reload({waitUntil:'networkidle0'});await p.waitForSelector('[data-saved-plans]');await click(p,'Kế hoạch tuần');await p.waitForSelector('[data-cancelled-plans]');
 await p.$eval('[data-cancelled-plans]',e=>e.open=true);await p.click('[data-cancelled-plans] [data-restore-plan]');
 await p.waitForSelector('#planning-reason');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');await p.type('#planning-reason','Đưa lại công việc đúng');await click(p,'Lưu kế hoạch');await p.waitForSelector('#planning-reason',{hidden:true});
 assert.equal(entries.find(e=>e.period_kind==='week').version,3,'restore uses cancellation version');
 assert.equal(entries.find(e=>e.period_kind==='week').cancelled_at,null,'restored on same row');
 assert.equal(await p.$$eval('[data-saved-plans] tbody tr',es=>es.length),1);
 assert.equal(entries.length,2,'month + week stored independently');
 assert.equal(entries[1].scheduled_on,'2026-12-04','chosen day persisted');
 await p.$eval('[data-other-items]',e=>{e.open=true;});
 await p.click('[data-other-items] [data-planning-item="NEW/2026-PQ"] [data-add-plan]');
 await p.waitForSelector('#planning-objective');assert.match(await p.$eval('[role=dialog]',e=>e.textContent),/Mục tiêu tháng này/);await click(p,'Hủy');

 await p.click('[data-saved-plans] [data-edit-plan]');await p.waitForSelector('#planning-objective');await p.waitForFunction(()=>document.activeElement?.id==='planning-objective');conflict=true;
 await p.type('#planning-reason','Xung đột thử nghiệm');await click(p,'Lưu kế hoạch');await p.waitForFunction(()=>document.body.textContent.includes('Kế hoạch đã thay đổi'));
 assert.ok(await p.$('#planning-objective'),'conflict retains form');conflict=false;await click(p,'Hủy');
 await p.setViewport({width:375,height:812});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile no page overflow');
 assert.ok(await p.$eval('[data-previous-week] .kp-table-scroll',e=>e.scrollWidth>e.clientWidth && e.tabIndex===0),'table scrolls locally and is keyboard focusable');
 await p.$eval('[data-planning-page]',e=>e.scrollIntoView({block:'start'}));
 assert.deepEqual(errors,[]);
 await p.screenshot({path:'/home/admin1/VMP/.cpc1/planning-repair-20261230/mobile.png',fullPage:true});
 await p.setViewport({width:1440,height:1000});await p.$eval('[data-planning-page]',e=>e.scrollIntoView({block:'start'}));await p.screenshot({path:'/home/admin1/VMP/.cpc1/planning-repair-20261230/desktop.png',fullPage:true});await p.close();
 const ro=await open(true);await checkSheetLink(ro.p);assert.equal(await ro.p.$$eval('[data-add-plan],[data-edit-plan],[data-cancel-plan],[data-restore-plan]',e=>e.length),0,'read-only has no write controls');await ro.p.close();
 failRead=true;const er=await open();await er.p.waitForFunction(()=>document.body.textContent.includes('Không tải được kế hoạch'));assert.equal(await er.p.$$eval('[data-add-plan]',e=>e.length),0,'error does not show stale tasks');await er.p.close();
 console.log('PASS planning browser month/week/backlog/save/reload/error/conflict/readonly/mobile (synthetic auth + API fixture)');
 }
}catch(e){for(const p of await browser.pages()){console.error('FORM_STATE',JSON.stringify(await p.evaluate(()=>({active:document.activeElement?.id,fields:[...document.querySelectorAll('form input,form textarea,form select')].map(e=>({id:e.id,valueLength:e.value.length,valid:e.validity.valid}))}))));console.error((await p.evaluate(()=>document.body.innerText)).slice(-8000));}throw e;}finally{await browser.close();}
