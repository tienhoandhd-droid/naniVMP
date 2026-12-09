import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import puppeteer from 'puppeteer-core';
import {CHROME} from './chrome-path.mjs';
import {caiGiaLap,nhetPhien} from './gia-lap-supabase.mjs';
const ROOT=process.env.VMP_E2E_URL||'http://127.0.0.1:4189/';
const SB=readFileSync(new URL('../../.env.local',import.meta.url),'utf8').match(/^VITE_SUPABASE_URL=(.+)$/m)[1].trim();
const EVIDENCE=process.env.VMP_COMPLETION_EVIDENCE_DIR||fileURLToPath(new URL('../../test-results/completion-scope/',import.meta.url));
mkdirSync(EVIDENCE,{recursive:true});
const NOW=Date.parse('2026-12-09T03:00:00.000Z');
const CODE='PX-TD-002/2026.01-PV';
const fields=['actual_protocol_date','status_protocol','actual_validation_date','status_validation','actual_report_date','status_report','actual_vmp_date','status_vmp','scheduled_at'];
const row=(id,done)=>({id,area:id,line:'',excluded_reason:'',validation_date:done?'2026-11-02':null,report_date:done?'2026-11-03':null,vmp_date:done?'2026-11-04':null});
const initial={confirmed:true,rows:[row('B2',true),row('B3',false)]};
const browser=await puppeteer.launch({executablePath:CHROME,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function setup({readonly=false,failRead=false,unscoped=false,saveDelay=0}={}){
 const page=await browser.newPage();
 await page.evaluateOnNewDocument(instant=>{const NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[instant]));}static now(){return instant;}};},NOW);
 await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);page.on('pageerror',e=>console.error('PAGE ERROR',e.message));page.on('console',m=>{if(m.type()==='error'){console.error('CONSOLE',m.text());for(const a of m.args())a.evaluate(x=>x?.stack).then(s=>{if(s)console.error(s)}).catch(()=>{});}});let scope=unscoped?null:structuredClone(initial),version=1,saves=[];
 const activity={id:CODE,code:'PX-TD-002',validation_code:CODE,name:'Đề cương vệ sinh cá nhân',vtype:'PV',dept:'qa',owner:'QA',state:'active',st:'prog',target:'2026-12-31',version,
 _raw:{ma:'PX-TD-002',version,completion_scope:scope,tt_de_cuong:'completed',ngay_de_cuong:'2026-11-01',tt_tham_dinh:'in_progress',tt_bao_cao:'in_progress',tt_vmp:'in_progress'}};
 const {chanNgoai}=await caiGiaLap(page,{supabaseUrl:SB,kichBan:'day',nowMs:NOW,doTre:saveDelay?{rpc_save_completion_scope:saveDelay}:undefined,suaKho(store){
  store.vmp_performers=[{id:'00000000-0000-4000-8000-000000000001',performer_name:'QA',email:'qa@example.test',department:'qa',is_active:true}];
  store.rpc_errors={...store.rpc_errors,rpc_get_vmp_dashboard_v2:{status:404,code:'PGRST202',message:'Could not find the function public.rpc_get_vmp_dashboard_v2 in the schema cache'}};
  store.rpc_get_vmp_dashboard={...store.rpc_get_vmp_dashboard,activities:[activity],year:2026};
  store.rpc_my_editable_progress_rights={ok:true,rights:[{validation_code:CODE,editable_fields:fields,view_reason:'fixture'}]};
  store.vmp_my_item_rights=[{can_view:true,editable_fields:fields,view_reason:'fixture',assignment_sources:[],scope_match:true,area_match:true}];
  store.rpc_get_completion_scope=()=>{
   if(failRead)return null;
   return {scope,version,editable_fields:readonly?[]:fields,can_configure:!readonly,protocol_date:'2026-11-01'};
  };
  store.rpc_save_completion_scope=body=>{saves.push(body);scope=body.p_scope;version++;activity._raw={...activity._raw,completion_scope:scope,version};return {ok:true,scope,version};};
 }});
 await nhetPhien(page,{supabaseUrl:SB,nowMs:NOW});await page.setViewport({width:1000,height:1000});
 await page.goto(`${ROOT}#v=progress`,{waitUntil:'domcontentloaded'});
 await page.waitForSelector(`[data-progress-item="${CODE}"] .pr-nut-chinh`,{timeout:15000});
 await page.click(`[data-progress-item="${CODE}"] .pr-nut-chinh`);
 try { await page.waitForSelector('[data-completion-scope]',{timeout:10000}); } catch(e) { console.error((await page.$eval('body',el=>el.innerText)).slice(-7000)); throw e; }
 return {page,saves,chanNgoai};
}
async function input(page,selector,value){await page.$eval(selector,(el,v)=>{const p=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},value);}
try{
 let {page,saves,chanNgoai}=await setup();
 await page.waitForFunction(()=>document.querySelector('[data-completion-scope]')?.textContent.includes('Đã lưu: hoàn thành 1/2'));
 assert.equal(await page.$('#pem-ngay_vmp'),null,'parent VMP direct date must be absent');
 for(const [stage,date]of [['validation','2026-11-03'],['report','2026-11-04'],['vmp','2026-11-05']])await input(page,`[data-scope-row="B3"] [data-scope-stage="${stage}"]`,date);
 await input(page,'[data-completion-scope] textarea','B3 hoàn thành theo hồ sơ thực tế');
 assert.equal(await page.$eval('[data-save-completion-scope]',el=>el.disabled),true,'confirmation required');
 // Parent permission revalidation on focus must preserve the scoped draft.
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForFunction(()=>document.querySelector('[data-scope-row="B3"] [data-scope-stage="vmp"]')?.value==='2026-11-05');
 await page.click('.completion-scope-confirm input');await page.click('[data-save-completion-scope]');
 await page.waitForFunction(()=>!document.querySelector('[data-completion-scope]'));
 assert.equal(saves.length,1);assert.equal(saves[0].p_validation_code,CODE);assert.equal(saves[0].p_expected_version,1);
 await page.waitForFunction(code=>document.querySelector(`[data-progress-rights-state="ready"] [data-progress-item="${code}"]`)?.textContent.includes('2/2'),{},CODE);
 await page.$eval(`[data-progress-item="${CODE}"] .pr-nut-chinh`,el=>el.click());
 await page.waitForFunction(()=>document.querySelector('[data-completion-scope]')?.textContent.includes('Đã lưu: hoàn thành 2/2'));
 assert.equal(chanNgoai.length,0);await page.$eval('[data-completion-scope]',el=>el.scrollIntoView({block:'start'}));await page.evaluate(()=>document.getAnimations().forEach(a=>{try{a.finish()}catch{}}));await page.screenshot({path:join(EVIDENCE,'scope-desktop.png')});await page.close();
 ({page,saves}=await setup({saveDelay:1200}));
 await page.waitForSelector('[data-scope-row]');
 await input(page,'[data-scope-row="B3"] [data-scope-stage="validation"]','2026-11-03');
 await input(page,'[data-completion-scope] textarea','Lưu trong lúc kiểm tra lại quyền');
 await page.click('.completion-scope-confirm input');
 const saveRequest=page.waitForRequest(req=>req.url().includes('/rpc/rpc_save_completion_scope'));
 const saveResponse=page.waitForResponse(res=>res.url().includes('/rpc/rpc_save_completion_scope'));
 await page.click('[data-save-completion-scope]');await saveRequest;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForFunction(()=>!document.querySelector('[data-completion-scope]'));
 // It must stay closed once both rights refresh and the delayed save have finished.
 await saveResponse;
 await page.waitForFunction(()=>!document.querySelector('[data-completion-scope]'));
 assert.equal(saves.length,1);await page.close();
 ({page,saves}=await setup({unscoped:true}));
 await page.waitForFunction(()=>[...document.querySelectorAll('[data-completion-scope] button')].some(el=>el.textContent.includes('Khai báo')));
 await page.evaluate(()=>[...document.querySelectorAll('[data-completion-scope] button')].find(el=>el.textContent.includes('Khai báo')).click());
 await page.waitForSelector('[data-scope-row]');
 await input(page,'[data-scope-row] input','B2');
 await page.evaluate(()=>[...document.querySelectorAll('[data-completion-scope] button')].find(el=>el.textContent.includes('Thêm khu vực')).click());
 await page.waitForFunction(()=>document.querySelectorAll('[data-scope-row]').length===2);
 await input(page,'[data-scope-row]:nth-of-type(2) input','B3');
 await input(page,'[data-completion-scope] textarea','Xác nhận đủ khu vực B2 và B3');
 await page.click('.completion-scope-confirm input');await page.click('[data-save-completion-scope]');
 await page.waitForFunction(()=>!document.querySelector('[data-completion-scope]'));
 assert.equal(saves.length,1);assert.equal(saves[0].p_scope.rows.length,2);assert.equal(saves[0].p_scope.confirmed,true);await page.close();
 ({page}=await setup({readonly:true}));
 await page.waitForSelector('[data-scope-row]');await page.setViewport({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'mobile must fit');
 await page.$eval('[data-completion-scope]',el=>el.scrollIntoView({block:'start'}));await page.evaluate(()=>document.getAnimations().forEach(a=>{try{a.finish()}catch{}}));await page.screenshot({path:join(EVIDENCE,'scope-mobile.png')});assert.equal(await page.$('[data-save-completion-scope]'),null);
 assert.equal(await page.$eval('[data-scope-stage="validation"]',el=>el.disabled),true);await page.close();
 ({page}=await setup({failRead:true}));
 await page.waitForSelector('[data-completion-scope] [role="alert"]');assert.equal(await page.$('#pem-ngay_vmp'),null,'failed scope read keeps direct completion closed');await page.close();
 console.log('PASS scoped 1/2 -> save -> readback2/2; new roster; exact code/version; focus draft; delayed-save focus; readonly; mobile390; failed-read lock; isolated network');
}finally{await browser.close();}
