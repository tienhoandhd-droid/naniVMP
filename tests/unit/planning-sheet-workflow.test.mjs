import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../../scripts/build-planning-sheet-workflow.mjs';
const BOOK='1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE';
const source=()=>({spreadsheet_id:BOOK,snapshots:[{period:{kind:'week',start:'2026-12-07',end:'2026-12-13'}}]});
const meta=()=>({spreadsheetId:BOOK,sheets:[{properties:{sheetId:7,title:'07.12–13.12.2026',gridProperties:{rowCount:1000,columnCount:26}}},{properties:{sheetId:9,title:'Private tab',gridProperties:{rowCount:100,columnCount:26}}}]});
const read=(start=source(),metadata=meta(),requireAll=false)=>api.buildGoogleGridRead(start,metadata,requireAll);
test('grid reads use numeric IDs and minimal identity columns on noncanonical tabs',()=>{
 const planned=read();
 const url=new URL(planned.url);
 assert.equal(url.origin,'https://sheets.googleapis.com');
 assert.equal(url.pathname,'/v4/spreadsheets/'+BOOK+':getByDataFilter');
 assert.match(url.searchParams.get('fields'),/userEnteredValue/);
 assert.deepEqual(planned.body.dataFilters,[
  {gridRange:{sheetId:7,startRowIndex:0,endRowIndex:1000,startColumnIndex:0,endColumnIndex:12}},
  {gridRange:{sheetId:9,startRowIndex:0,endRowIndex:100,startColumnIndex:0,endColumnIndex:1}},
  {gridRange:{sheetId:9,startRowIndex:0,endRowIndex:100,startColumnIndex:11,endColumnIndex:12}}
 ]);
});
test('readback requires managed weeks to exist and rejects unbounded or foreign resources',()=>{
 assert.throws(()=>read(source(),{...meta(),spreadsheetId:'foreign'}),/WORKBOOK/);
 const g=meta();g.sheets[0].properties.gridProperties.rowCount=50001;
 assert.throws(()=>read(source(),g),/ROW_LIMIT/);
 assert.throws(()=>read(source(),{spreadsheetId:BOOK,sheets:[]},true),/MISSING/);
});
function response(metadata,planned=read(source(),metadata)) {
 return {
  spreadsheetId:metadata.spreadsheetId,
  sheets:metadata.sheets.map(sheet=>({
   properties:sheet.properties,
   data:planned.body.dataFilters.filter(({gridRange})=>gridRange.sheetId===sheet.properties.sheetId)
    .map(({gridRange})=>({startColumn:gridRange.startColumnIndex,rowData:[]}))
  }))
 };
}
test('grid responses preserve protections and reject missing ranges or changed sheet properties',()=>{
 const g=meta();
 g.sheets[0].protectedRanges=[{protectedRangeId:6}];
 const plan=read(source(),g);
 const data=response(g,plan);
 data.sheets[0].data[0].rowData=[{values:[{formattedValue:'A'}]}];
 const merged=api.mergeGoogleGrid(g,data,plan);
 assert.equal(merged.sheets.length,2);
 assert.equal(merged.sheets[0].data[0].rowData[0].values[0].formattedValue,'A');
 assert.equal(merged.sheets[0].protectedRanges[0].protectedRangeId,6);
 assert.equal(g.sheets[0].data,undefined);
 assert.throws(()=>api.mergeGoogleGrid(g,{...data,spreadsheetId:'foreign'},plan),/WORKBOOK/);
 assert.throws(()=>api.mergeGoogleGrid(g,{...data,sheets:data.sheets.slice(0,1)},plan),/MISSING/);
 data.sheets[1].data.pop();
 assert.throws(()=>api.mergeGoogleGrid(g,data,plan),/MISSING/);
 const changed=structuredClone(g);changed.sheets[0].properties.title='Renamed';
 assert.throws(()=>api.mergeGoogleGrid(g,response(changed,plan),plan),/CHANGED/);
});
const request=()=>({updateCells:{start:{sheetId:7,rowIndex:6,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:'source A'}}]}],fields:'userEnteredValue'}});
test('readback verifies actual updated values and ignores legitimate concurrent edits to K',()=>{
 const g=meta();g.sheets[0].data=[{startRow:6,startColumn:0,rowData:[{values:[{userEnteredValue:{stringValue:'source A'}},...Array.from({length:9},()=>({})),{userEnteredValue:{stringValue:'K changed concurrently'}}]}]}];
 assert.equal(api.verifyGoogleReadback([request()],g,[]),true);
 g.sheets[0].data[0].rowData[0].values[0].userEnteredValue.stringValue='stale';assert.throws(()=>api.verifyGoogleReadback([request()],g,[]),/READBACK/);
});
test('missing row identity or truncated returned data never passes verification',()=>{
 const r={updateCells:{start:{sheetId:7,rowIndex:6,columnIndex:11},rows:[{values:[{userEnteredValue:{stringValue:'uuid'}}]}],fields:'userEnteredValue'}};
 assert.throws(()=>api.verifyGoogleReadback([r],meta(),[]),/READBACK/);
});
test('readback verifies response-column writes on rows without a matching managed identity',()=>{
 const q={updateCells:{start:{sheetId:7,rowIndex:7,columnIndex:8},rows:[{values:['QC','Đồng ý','08:00'].map(stringValue=>({userEnteredValue:{stringValue}}))}],fields:'userEnteredValue'}};
 const g=meta();g.sheets[0].data=[{startRow:7,startColumn:8,rowData:[{values:['QC','Đồng ý','08:00'].map(stringValue=>({userEnteredValue:{stringValue}}))}]}];
 assert.equal(api.verifyGoogleReadback([q],g,[]),true);g.sheets[0].data[0].rowData[0].values[2].userEnteredValue.stringValue='stale';assert.throws(()=>api.verifyGoogleReadback([q],g,[]),/READBACK/);
});
test('readback accepts edits to newly seeded response cells when the managed row identity still matches',()=>{
 const id='90000000-0000-4000-8000-000000000001';
 const checks=[{sheetId:7,rowIndex:6,id,code:'A'}];
 const q={updateCells:{start:{sheetId:7,rowIndex:6,columnIndex:8},rows:[{values:['QC','Đồng ý','08:00'].map(cell)}],fields:'userEnteredValue'}};
 const g=meta();
 g.sheets[0].data=[{startRow:6,rowData:[{values:[
  cell('A\nCông việc A'),...Array.from({length:7},()=>({})),cell('QA'),cell('Chờ'),cell('09:30'),cell(id)
 ]}]}];
 assert.equal(api.verifyGoogleReadback([q],g,checks),true);
 g.sheets[0].data[0].rowData[0].values[11]=cell('different-id');
 assert.throws(()=>api.verifyGoogleReadback([q],g,checks),/READBACK_IDENTITY_MISMATCH/);
});
test('response headers and same-index rows on other sheets still require exact readback',()=>{
 const id='90000000-0000-4000-8000-000000000001';
 const g=meta();
 g.sheets[0].data=[{startRow:5,rowData:[{values:[...Array.from({length:8},()=>({})),cell('changed header')]},{values:boundRow({code:'A',id})}]}];
 g.sheets[1].data=[{startRow:6,startColumn:8,rowData:[{values:[cell('other sheet cell')]}]}];
 const checks=[{sheetId:7,rowIndex:6,id,code:'A'}];
 for(const [sheetId,rowIndex] of [[7,5],[9,6]]){
  const q={updateCells:{start:{sheetId,rowIndex,columnIndex:8},rows:[{values:[cell('written')] }],fields:'userEnteredValue'}};
  assert.throws(()=>api.verifyGoogleReadback([q],g,checks),/READBACK_VALUE_MISMATCH/);
 }
});

// Evaluate the generated builder calls and execute the Code nodes without
// credentials or network requests. n8n runs the actual transport and storage.
function workflowGraph(code) {
 const edges=new Map();
 const connect=(node,port,target)=>{
  const key=node.name+':'+port;
  assert.ok(!edges.has(key),key);
  edges.set(key,target);
 };
 const create=({config})=>{
  const n={name:config.name,
   to(target){connect(n,'main',target);return n;},
   onTrue(target){connect(n,'true',target);return n;},
   onFalse(target){connect(n,'false',target);return n;},
   onError(target){assert.equal(config.onError,'continueErrorOutput',n.name);connect(n,'error',target);return n;}
  };
  return n;
 };
 const workflow=()=>{
  let previous;
  return {
   add(next){previous=next;return this;},
   to(next){connect(previous,'main',next);previous=next;return this;}
  };
 };
 new Function('workflow','node','trigger','ifElse','newCredential','expr',
  code.replace(/^import[^\n]+\n/,'').replace('export default ','return ')
 )(workflow,create,create,create,name=>name,value=>value);
 return (from,port='main')=>edges.get(from+':'+port)?.name;
}
const draft=api.buildPlanningSheetWorkflow();
async function runCode(name,input,upstream={}) {
 const w=await draft;
 const n=w.nodes.find(node=>node.name===name);
 const item=json=>({json});
 return new Function('$input','$',n.parameters.jsCode)(
  {first:()=>item(input)}, ref=>({item:item(upstream[ref]),first:()=>item(upstream[ref])})
 );
}
function fixture(periods=[source().snapshots[0].period]){
 const start=source();
 start.generated_at='2026-12-07T04:00:00Z';
 start.entries=periods.map((period,i)=>({
  id:'90000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
  code:'A'+i,plan_item_id:'A'+i,period_kind:'week',period_start:period.start,
  scheduled_on:period.start,stage:'report',version:3
 }));
 start.snapshots=periods.map((period,i)=>{
  const entry=start.entries[i];
  const activity={id:entry.code,code:entry.code,obj:entry.code,name:'Công việc '+entry.code,year:2026,state:'active',st:'todo',type:'PQ',dept:'xsx',area:'C1'};
  return {period,snapshot:{activities:[activity],entries:[entry],people:[],can_edit:false}};
 });
 return start;
}
const cell=stringValue=>({userEnteredValue:{stringValue}});
const rowData=(index,row)=>Array.from({length:index+1},(_,i)=>i===index?{values:row}:{});
const boundRow=(entry,schedule='')=>[cell(entry.code),...Array.from({length:9},()=>({})),cell(schedule),cell(entry.id)];
async function prepare(start,metadata){
 const [planned]=await runCode('Chuẩn bị vùng đọc',metadata,{'Lấy lượt đồng bộ':{payload:start}});
 return {
  data:response(metadata,planned.json),
  upstream:{'Lấy lượt đồng bộ':{payload:start},'Đọc cấu trúc bảng tính':metadata,'Chuẩn bị vùng đọc':planned.json}
 };
}
test('the generated reconcile step aborts before ingest when a row is unmatched',async()=>{
 const start=fixture();
 const {data,upstream}=await prepare(start,meta());
 data.sheets[0].data[0].rowData=rowData(6,[cell('UNKNOWN')]);
 await assert.rejects(()=>runCode('Đối chiếu kế hoạch',data,upstream),/^Error: SHEET_INPUT_REJECTED$/);
 data.sheets[0].data[0].rowData=rowData(6,boundRow(start.entries[0]));
 const [planned]=await runCode('Đối chiếu kế hoạch',data,upstream);
 assert.ok(planned.json.requests.length>0);
 assert.deepEqual(planned.json.warnings,[]);
});
test('the generated workflow rejects a renamed week containing a scoped UUID',async()=>{
 const start=fixture();
 const metadata=meta();
 metadata.sheets[0].properties.title='Renamed';
 const {data,upstream}=await prepare(start,metadata);
 const identity=data.sheets[0].data.find(block=>block.startColumn===11);
 identity.rowData=rowData(6,[cell(start.entries[0].id)]);
 await assert.rejects(()=>runCode('Đối chiếu kế hoạch',data,upstream),/SHEET_WEEK_IDENTITY_MISMATCH/);
});
test('workflow creates a 51st sparse week and reads back all week rows',async()=>{
 const periods=Array.from({length:51},(_,i)=>{
  const day=offset=>new Date(Date.UTC(2025,0,6+i*7+offset)).toISOString().slice(0,10);
  return {kind:'week',start:day(0),end:day(6)};
 });
 const start=fixture(periods);
 const title=({start,end})=>start.slice(8)+'.'+start.slice(5,7)+'–'+end.slice(8)+'.'+end.slice(5,7)+'.'+end.slice(0,4);
 const metadata={spreadsheetId:BOOK,sheets:periods.slice(0,-1).map((p,sheetId)=>({
  properties:{sheetId,title:title(p),gridProperties:{rowCount:100,columnCount:12}}
 }))};
 const {data,upstream}=await prepare(start,metadata);
 for(const [i,sheet] of data.sheets.entries())sheet.data[0].rowData=rowData(6,boundRow(start.entries[i]));
 const [planned]=await runCode('Đối chiếu kế hoạch',data,upstream);
 const {requests,identityChecks}=planned.json;
 const created=requests.filter(q=>q.addSheet);
 assert.equal(created.length,1);
 assert.equal(created[0].addSheet.properties.gridProperties.rowCount,100);
 assert.equal(identityChecks.length,51);
 const after=structuredClone(metadata);
 after.sheets.push(created[0].addSheet);
 const verifiedUpstream={...upstream,'Đọc cấu trúc sau cập nhật':after,'Đối chiếu kế hoạch':planned.json};
 const [readback]=await runCode('Chuẩn bị kiểm tra lại',after,verifiedUpstream);
 verifiedUpstream['Chuẩn bị kiểm tra lại']=readback.json;
 const returned=response(after,readback.json);
 for(const [i,sheet] of returned.sheets.entries())sheet.data[0].rowData=rowData(6,boundRow(start.entries[i]));
 for(const {updateCells:u} of requests){
  if(!u)continue;
  const grid=returned.sheets.find(s=>s.properties.sheetId===u.start.sheetId).data[0];
  for(const [ri,row] of u.rows.entries()){
   const values=(grid.rowData[u.start.rowIndex+ri]??={}).values??=[];
   for(const [ci,value] of row.values.entries()){
    const column=u.start.columnIndex+ci;
    while(values.length<=column)values.push({});
    values[column]=value;
   }
  }
 }
 assert.deepEqual(await runCode('Xác minh bảng đã cập nhật',returned,verifiedUpstream),[{json:{verified:true}}]);
});
test('post-start node failures route to the token-only failure recorder',async()=>{
 const w=await draft;const next=workflowGraph(w.code);
 for(const name of ['Đọc cấu trúc bảng tính','Chuẩn bị vùng đọc','Đọc bảng tuần','Đối chiếu kế hoạch','Lưu lịch phản hồi','Kiểm tra nhận lịch','Có cập nhật bảng tuần','Giữ lượt ghi bảng tuần','Kiểm tra lượt ghi bảng tuần','Cập nhật bảng tuần','Đọc cấu trúc sau cập nhật','Chuẩn bị kiểm tra lại','Đọc lại bảng tuần','Xác minh bảng đã cập nhật','Hoàn tất đồng bộ','Hoàn tất lượt không có dữ liệu','Kiểm tra hoàn tất']){
  assert.equal(next(name,'error'),'Ghi trạng thái đồng bộ lỗi',name);
 }
 const record=w.nodes.find(n=>n.name==='Ghi trạng thái đồng bộ lỗi');
 assert.match(record.parameters.query,/vmp_planning_sheet_finish\(\$1::uuid,false\)/);
 assert.doesNotMatch(record.parameters.options.queryReplacement,/error|message/);
 assert.equal(next(record.name),'Báo lượt đồng bộ chưa thành công');
});
test('failure termination reports whether the failure recorder accepted the token',async()=>{
 await assert.rejects(()=>runCode('Báo lượt đồng bộ chưa thành công',{result:{ok:true}}),/^Error: SYNC_FAILED_RECORDED$/);
 await assert.rejects(()=>runCode('Báo lượt đồng bộ chưa thành công',{result:{ok:false}}),/^Error: SYNC_FAILURE_NOT_RECORDED$/);
});
test('workflow is scheduled and outbound is gated on ingest acceptance and lease time',async()=>{
 const w=await draft;const next=workflowGraph(w.code);
 assert.equal(w.nodes.filter(n=>n.type.toLowerCase().includes('trigger')).length,1);
 assert.equal(w.nodes[0].type,'n8n-nodes-base.scheduleTrigger');
 assert.deepEqual(w.nodes[0].parameters.rule.interval,[{field:'minutes',minutesInterval:10}]);
 assert.ok(w.nodes.every(n=>!n.alwaysOutputData));
 const ingest=w.nodes.find(n=>n.name==='Lưu lịch phản hồi');
 assert.match(ingest.parameters.query,/vmp_planning_sheet_ingest\(\$1::uuid,\$2,\$3::jsonb\)/);
 assert.equal(next(ingest.name),'Kiểm tra nhận lịch');
 assert.equal(next('Kiểm tra nhận lịch'),'Có cập nhật bảng tuần');
 const good={result:{ok:true}};
 const references=ms=>({
  'Lấy lượt đồng bộ':{payload:{expires_at:new Date(Date.now()+ms).toISOString()}},
  'Đối chiếu kế hoạch':{requests:[request()]},
  'Đọc bảng tuần':{sheets:[]}
 });
 await assert.rejects(()=>runCode('Kiểm tra nhận lịch',{result:{ok:false}},references(120_000)),/INGEST_REJECTED/);
 await assert.rejects(()=>runCode('Kiểm tra nhận lịch',good,references(1_000)),/SYNC_LEASE_TOO_SHORT/);
 assert.deepEqual(await runCode('Kiểm tra nhận lịch',good,references(120_000)),[{json:{accepted:true,changed:true}}]);
 assert.match(JSON.stringify(w.nodes.find(n=>n.name==='Có cập nhật bảng tuần').parameters),/\$json\.changed/);
});
test('both completion paths require a positive finish response and writes require readback',async()=>{
 const next=workflowGraph((await draft).code);
 const branch='Có cập nhật bảng tuần';
 const writePath=['Giữ lượt ghi bảng tuần','Kiểm tra lượt ghi bảng tuần','Cập nhật bảng tuần','Đọc cấu trúc sau cập nhật','Chuẩn bị kiểm tra lại','Đọc lại bảng tuần','Xác minh bảng đã cập nhật','Hoàn tất đồng bộ','Kiểm tra hoàn tất'];
 assert.equal(next(branch,'true'),writePath[0]);
 for(const [index,name] of writePath.slice(0,-1).entries())assert.equal(next(name),writePath[index+1]);
 assert.equal(next(branch,'false'),'Hoàn tất lượt không có dữ liệu');
 assert.equal(next('Hoàn tất lượt không có dữ liệu'),'Kiểm tra hoàn tất');
 await assert.rejects(()=>runCode('Kiểm tra hoàn tất',{result:{ok:false}}),/SYNC_FINISH_REJECTED/);
 await assert.rejects(()=>runCode('Kiểm tra hoàn tất',{}),/SYNC_FINISH_REJECTED/);
 assert.deepEqual(await runCode('Kiểm tra hoàn tất',{result:{ok:true}}),[{json:{ok:true}}]);
});
test('readback for a cleared cell rejects a remaining numeric or boolean value',()=>{
 const r=request();r.updateCells.rows[0].values[0].userEnteredValue.stringValue='';
 for(const userEnteredValue of [{numberValue:0},{boolValue:false},{formulaValue:'=""'}]){
  const g=meta();g.sheets[0].data=[{startRow:6,rowData:[{values:[{userEnteredValue}]}]}];
  assert.throws(()=>api.verifyGoogleReadback([r],g,[]),/READBACK_VALUE_MISMATCH/);
 }
});
test('all external writes use paired registered ids, no dynamic secrets or retry on Google writes',async()=>{
 const w=await draft;const write=w.nodes.find(n=>n.name==='Cập nhật bảng tuần');assert.match(write.parameters.url,/Lấy lượt đồng bộ/);assert.match(write.parameters.jsonBody,/Đối chiếu kế hoạch/);assert.equal(write.retryOnFail,false);
 assert.equal(write.credentials.googleApi?.id,'uqbMxdAY6BDmg4Ez');
 for(const n of w.nodes.filter(n=>n.type==='n8n-nodes-base.httpRequest')){assert.equal(n.parameters.nodeCredentialType,'googleApi');assert.equal(n.credentials.googleApi?.id,'uqbMxdAY6BDmg4Ez');assert.equal(n.credentials.googleOAuth2Api,undefined);}
 assert.equal(w.nodes.find(n=>n.name==='Lấy lượt đồng bộ').credentials.postgres.id,'gUbJq0xGJ2sJMjXx');
 assert.ok(w.code.length<300000);assert.doesNotMatch(w.code,/Bearer |service_role|api_key|fetch\(/);
});

test('the Google request cannot dispatch after a rejected or expired durable write claim',async()=>{
 const w=await draft;
 const dispatch=w.nodes.find(n=>n.name==='Giữ lượt ghi bảng tuần');
 const write=w.nodes.find(n=>n.name==='Cập nhật bảng tuần');
 assert.ok(dispatch);
 assert.match(dispatch.parameters.query,/vmp_planning_sheet_dispatch\(\$1::uuid,\$2,\$3::jsonb\)/);
 const evaluate=(value,lookup)=>new Function('$','$json','return ('+value.slice(3,-2)+')')(
  name=>({item:{json:lookup[name]}}),lookup[dispatch.name]
 );
 const lease={payload:{run_id:'90000000-0000-4000-8000-000000000001',spreadsheet_id:BOOK,expires_at:new Date(Date.now()+120_000).toISOString()}};
 const requests=[request()];
 const refs={'Lấy lượt đồng bộ':lease,'Đối chiếu kế hoạch':{requests},[dispatch.name]:{result:{ok:true}}};
 assert.deepEqual(evaluate(dispatch.parameters.options.queryReplacement,refs),[lease.payload.run_id,BOOK,JSON.stringify(requests)]);
 const [authorized]=await runCode('Kiểm tra lượt ghi bảng tuần',refs[dispatch.name],refs);
 refs[dispatch.name]=authorized.json;
 assert.equal(evaluate(write.parameters.url,refs),'https://sheets.googleapis.com/v4/spreadsheets/'+BOOK+':batchUpdate');
 refs[dispatch.name]={result:{ok:false}};
 await assert.rejects(()=>runCode('Kiểm tra lượt ghi bảng tuần',refs[dispatch.name],refs),/DISPATCH_REJECTED/);
 refs[dispatch.name]=authorized.json;
 lease.payload.expires_at=new Date(Date.now()-1).toISOString();
 assert.throws(()=>evaluate(write.parameters.url,refs),/DISPATCH_LEASE_EXPIRED/);
 lease.payload.expires_at='invalid';
 assert.throws(()=>evaluate(write.parameters.url,refs),/DISPATCH_LEASE_EXPIRED/);
});
test('readback rejects a mid-flight row reorder even if each requested value was written',()=>{
 const idA='90000000-0000-4000-8000-000000000001',idB='90000000-0000-4000-8000-000000000002';
 const checks=[{sheetId:7,rowIndex:6,id:idA,code:'A'},{sheetId:7,rowIndex:7,id:idB,code:'B'}];
 const cell=stringValue=>({userEnteredValue:{stringValue}});
 const row=(code,id,schedule)=>({values:[cell(code+'\nKế hoạch'),...Array.from({length:9},()=>({})),cell(schedule),cell(id)]});
 const written={updateCells:{start:{sheetId:7,rowIndex:6,columnIndex:0},rows:[{values:[cell('A\nKế hoạch')]},{values:[cell('B\nKế hoạch')]}],fields:'userEnteredValue'}};
 const g=meta();
 g.sheets[0].data=[{startRow:6,rowData:[row('A',idA,'09:00'),row('B',idB,'11:00')]}];
 assert.equal(api.verifyGoogleReadback([written],g,checks),true);
 // A:J landed at the intended coordinates while K and L stayed sorted.
 g.sheets[0].data[0].rowData=[row('A',idB,'11:00'),row('B',idA,'09:00')];
 assert.throws(()=>api.verifyGoogleReadback([written],g,checks),/READBACK_IDENTITY_MISMATCH/);
 g.sheets[0].data[0].rowData=[row('B',idA,'09:00'),row('A',idB,'11:00')];
 assert.throws(()=>api.verifyGoogleReadback([],g,checks),/READBACK_IDENTITY_MISMATCH/);
});

test('an unchanged week is not rewritten just to refresh its timestamp',async()=>{
 const start=fixture(),{data,upstream}=await prepare(start,meta());
 data.sheets[0].data[0].rowData=rowData(6,boundRow(start.entries[0]));
 const [{json:plan}]=await runCode('Đối chiếu kế hoạch',data,upstream);
 // Dựng lại bảng đúng như Google có sau khi áp toàn bộ ô được yêu cầu.
 const rows=structuredClone(data.sheets[0].data[0].rowData);
 for(const {updateCells:u} of plan.requests)if(u)u.rows.forEach((row,r)=>row.values.forEach((c,i)=>{
  const target=rows[u.start.rowIndex+r]??={};(target.values??=[])[u.start.columnIndex+i]=structuredClone(c);
 }));
 const requests=plan.requests.filter(q=>!q.addProtectedRange);
 const grid=()=>({sheets:[{properties:data.sheets[0].properties,data:[{rowData:structuredClone(rows)}]}]});
 const same=grid();same.sheets[0].data[0].rowData[2].values[0]=cell('Cập nhật: hôm qua');
 assert.equal(api.planningSheetChanged(requests,same),false,'only the timestamp differs');
 same.sheets[0].data[0].rowData[6].values[8]=cell('XSX trả lời');
 assert.equal(api.planningSheetChanged(requests,same),false,'I-K belong to the Sheet');
 const edited=grid();edited.sheets[0].data[0].rowData[6].values[5]=cell('Bị sửa');
 assert.equal(api.planningSheetChanged(requests,edited),true,'a web-owned cell differs');
 for(const kind of ['addSheet','insertDimension','appendDimension','addProtectedRange'])
  assert.equal(api.planningSheetChanged([...requests,{[kind]:{}}],same),true,kind);
 assert.equal(api.planningSheetChanged([],same),false);
});
