import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
const root=new URL('../..',import.meta.url).pathname,publicRoot=process.env.CPC1_REMARKS_PUBLIC_ROOT||root+'/public';
const config=JSON.parse(await readFile(root+'/tests/fixtures/qualification-config.json','utf8')).gas_settings.find(x=>x.system==='air').config;
const fixture=`
const q=new URLSearchParams(location.search),closed=q.has('closed'),run={id:'run',title:'Đợt thử nhận xét',status:closed?'closed':'open',items:[{system:'air',record_id:'record',scope:{bm01:['P.1','P2']}}],calibration_requirements:[]};
const base=${JSON.stringify(config)};base.meta_fields=[{form:'bm01',key:'remarks_bm01',type:'textarea',label:'Nhận xét · BM01'}];base.forms.forEach(f=>{if(f.kind==='measurement')f.locations=[{id:'P.1',name:'Điểm A'},{id:'P2',name:'Điểm B'}];});
const initial={system:'air',meta:{},equipment:{},forms:{bm01:{'P.1':{p05:'1',p5:'1'},P2:{p05:'2',p5:'2'}}},controls:{},trend:{}};
window.fixture={fail:false,saves:0};const data=()=>JSON.parse(sessionStorage.getItem('remarks-data')||JSON.stringify(initial));
window.CPC1Backend={mode:'cloud',capabilities:{auth:true,persistence:true},permissionsFor:()=>({can_view:true,can_enter:!closed}),canSaveActive:()=>!closed,canEvaluateActive:()=>!closed,onSessionChange(){},
list:async()=>[],report:async()=>new Blob(),signIn:async()=>{},signOut:async()=>{},getSession:async()=>({user:{id:'fixture'}}),getGasConfig:async()=>({...structuredClone(base),_run:run,_scope:run.items[0].scope}),listRuns:async()=>[run],pointHistory:async()=>[],
load:async()=>({id:'record',version:Number(sessionStorage.getItem('remarks-version')||1),data:data(),evaluation:{forms:{}}}),
save:async(d,o)=>{fixture.saves++;if(fixture.fail)throw Error('Lỗi lưu giả lập');const version=Number(sessionStorage.getItem('remarks-version')||1)+1;sessionStorage.setItem('remarks-data',JSON.stringify(d));sessionStorage.setItem('remarks-version',version);return{id:'record',version,data:structuredClone(d),evaluation:{forms:{}}};},evaluate:async()=>({forms:{}})};document.body.dataset.qualificationGate='ready';`;
const browser=await chromium.launch({channel:'chromium',headless:true}),context=await browser.newContext(),errors=[];
async function open(extra=''){
 const page=await context.newPage();page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!=='https://remarks.test')return route.abort();if(u.pathname.endsWith('/gas.js')&&process.env.CPC1_REMARKS_LEGACY_GAS)return route.fulfill({body:await readFile(process.env.CPC1_REMARKS_LEGACY_GAS),contentType:'text/javascript'});if(u.pathname.endsWith('/cloud.js'))return route.fulfill({body:fixture,contentType:'text/javascript'});if(u.pathname.endsWith('/runtime-config.js'))return route.fulfill({body:'window.CPC1_SETTINGS={};',contentType:'text/javascript'});try{await route.fulfill({body:await readFile(publicRoot+u.pathname),contentType:u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.html')?'text/html':'text/css'});}catch{await route.fulfill({status:404});}});
 await page.goto('https://remarks.test/tham-dinh-thuc-te/gas.html?system=air&form=bm01&run=run&record=record'+extra);try{await page.locator('[name="meta.remarks_bm01"]').waitFor({state:'attached'});}catch(e){console.error(JSON.stringify({errors,message:await page.locator('#message').textContent(),body:(await page.locator('#form-body').innerText()).slice(0,400)}));throw e;}return page;
}
const input=page=>page.locator('[name="meta.remarks_bm01"]');
async function edit(page,point,mode='continue'){
 const picker=page.locator('.workspace-navigation');if(!await picker.evaluate(el=>el.open))await picker.locator('summary').click();
 await page.locator('#point-list button').filter({hasText:point}).click();const button=page.locator(mode==='change'?'#entry-change':'#entry-continue');if(await button.isVisible())await button.click();await input(page).evaluate(el=>el.closest('details').open=true);
}
async function save(page,reason=false){await page.locator('#record-save').click();if(reason){await page.locator('#correction-reason').fill('Bổ sung nhận xét riêng theo điểm');await page.locator('#correction-reason-dialog button[type="submit"]').click();}await page.getByText('Đã lưu hồ sơ.',{exact:true}).waitFor();}
try{
 const page=await open();await edit(page,'P.1');assert.equal(await input(page).getAttribute('readonly'),null);await input(page).fill('Trước bộ lọc');await save(page);
 await edit(page,'P2');assert.equal(await input(page).inputValue(),'','new point must not inherit A remark');assert.equal(await input(page).getAttribute('readonly'),null);await input(page).fill('Sau bộ lọc');await save(page,true);
 await edit(page,'P.1');assert.equal(await input(page).inputValue(),'Trước bộ lọc');assert.equal(await input(page).evaluate(el=>el.readOnly),true,'continue cannot overwrite saved A note');
 await page.reload();await edit(page,'P2');assert.equal(await input(page).inputValue(),'Sau bộ lọc');await edit(page,'P.1','change');await input(page).fill('A đã sửa');await page.evaluate(()=>fixture.fail=true);await page.locator('#record-save').click();await page.locator('#correction-reason').fill('Đính chính ghi chú A');await page.locator('#correction-reason-dialog button[type="submit"]').click();await page.getByText(/Không thể lưu:/).waitFor();assert.equal(await input(page).inputValue(),'A đã sửa');await edit(page,'P2');assert.equal(await input(page).inputValue(),'Sau bộ lọc');
 const closed=await open('&closed=1');await input(closed).evaluate(el=>el.closest('details').open=true);assert.equal(await input(closed).evaluate(el=>el.readOnly),true);assert.equal(await closed.locator('#record-save').isDisabled(),true);
 const signed=await open();await edit(signed,'P.1','change');assert.equal(await input(signed).evaluate(el=>el.readOnly),false);await signed.evaluate(()=>{window.CPC1KyDuyet={khoa:true,capNhat(){}};window.CPC1RunEntry.reflect();});assert.equal(await input(signed).evaluate(el=>el.readOnly),true);assert.equal(await signed.locator('#record-save').isDisabled(),true);
 assert.deepEqual(errors,[]);console.log('PASS point remarks source/built: A/B save+reload isolated, continue/change lock, failed save retains notes, closed locked');
}finally{await browser.close();}
