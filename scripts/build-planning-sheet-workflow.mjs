import {build} from 'esbuild';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function buildGoogleGridRead(start,metadata,requireAll=false){
 if(!start||typeof start.spreadsheet_id!=='string'||!/^[A-Za-z0-9_-]+$/.test(start.spreadsheet_id)||metadata?.spreadsheetId!==start.spreadsheet_id)throw Error('READ_WORKBOOK_MISMATCH');
 if(!Array.isArray(start.snapshots)||start.snapshots.length>200||!Array.isArray(metadata.sheets)||metadata.sheets.length>200)throw Error('READ_SHAPE_INVALID');
 const titles=new Set(start.snapshots.map(({period})=>`${period.start.slice(8)}.${period.start.slice(5,7)}–${period.end.slice(8)}.${period.end.slice(5,7)}.${period.end.slice(0,4)}`));
 const dataFilters=[],ids=new Set(),sheetTitles=new Set();
 let rows=0;
 for(const {properties:p} of metadata.sheets){
  if(!p||!Number.isSafeInteger(p.sheetId)||p.sheetId<0||typeof p.title!=='string'||ids.has(p.sheetId)||sheetTitles.has(p.title))throw Error('READ_SHEET_IDENTITY_INVALID');
  ids.add(p.sheetId);sheetTitles.add(p.title);
  const {rowCount,columnCount}=p.gridProperties??{};
  if(!Number.isSafeInteger(rowCount)||rowCount<7||(rows+=rowCount)>50000)throw Error('READ_ROW_LIMIT');
  if(!Number.isSafeInteger(columnCount)||columnCount<1)throw Error('READ_COLUMN_LIMIT');
  const addRange=(startColumnIndex,endColumnIndex)=>{
   dataFilters.push({gridRange:{sheetId:p.sheetId,startRowIndex:0,endRowIndex:rowCount,startColumnIndex,endColumnIndex}});
  };
  if(titles.delete(p.title))addRange(0,Math.min(12,columnCount));
  else {
   // Renamed weekly tabs can still contain their period marker or stable IDs.
   addRange(0,1);
   if(columnCount>=12)addRange(11,12);
  }
 }
 if(requireAll&&titles.size)throw Error('READBACK_MANAGED_TAB_MISSING');
 if(!dataFilters.length)throw Error('READ_GRID_MISSING');
 const fields='spreadsheetId,sheets(properties(sheetId,title,gridProperties),protectedRanges(protectedRangeId,description),data(startRow,startColumn,rowData(values(formattedValue,userEnteredValue))))';
 return {url:'https://sheets.googleapis.com/v4/spreadsheets/'+start.spreadsheet_id+':getByDataFilter?fields='+encodeURIComponent(fields),body:{dataFilters,includeGridData:true}};
}

export function mergeGoogleGrid(metadata,data,read){
 if(!metadata||data?.spreadsheetId!==metadata.spreadsheetId)throw Error('MERGE_WORKBOOK_MISMATCH');
 if(!Array.isArray(data.sheets))throw Error('MERGE_GRID_MISSING');
 const byId=new Map(data.sheets.map(s=>[s.properties?.sheetId,s]));
 if(byId.size!==data.sheets.length)throw Error('MERGE_DUPLICATE_SHEET');
 if(byId.size!==metadata.sheets.length)throw Error('MERGE_SHEET_SET_CHANGED_OR_MISSING');
 const ranges=new Map();
 for(const {gridRange} of read.body.dataFilters){
  const byColumn=ranges.get(gridRange.sheetId)??new Map();
  byColumn.set(gridRange.startColumnIndex,gridRange);
  ranges.set(gridRange.sheetId,byColumn);
 }
 const sheets=metadata.sheets.map(sheet=>{
  const {sheetId,title,gridProperties}=sheet.properties;
  const current=byId.get(sheetId);
  if(!current)throw Error('MERGE_SHEET_MISSING');
  const props=current.properties;
  if(props.title!==title||props.gridProperties?.rowCount!==gridProperties.rowCount||props.gridProperties?.columnCount!==gridProperties.columnCount)throw Error('MERGE_SHEET_CHANGED');
  const pending=new Map(ranges.get(sheetId));
  for(const block of current.data??[]){
   const column=block.startColumn??0;
   const range=pending.get(column);
   if(!range||(block.startRow??0)!==0||(block.rowData?.length??0)>range.endRowIndex)throw Error('MERGE_UNEXPECTED_GRID');
   if(block.rowData?.some(row=>(row.values?.length??0)>range.endColumnIndex-column))throw Error('MERGE_UNEXPECTED_GRID');
   pending.delete(column);
  }
  if(pending.size)throw Error('MERGE_GRID_MISSING');
  return {...sheet,data:current.data??[]};
 });
 return {...metadata,sheets};
}

export function verifyGoogleReadback(requests,google,identityChecks){
 const actual=new Map();
 for(const sheet of google.sheets??[])for(const block of sheet.data??[]){
  for(const [ri,row] of (block.rowData??[]).entries())for(const [ci,cell] of (row.values??[]).entries()){
   const key=[sheet.properties.sheetId,(block.startRow??0)+ri,(block.startColumn??0)+ci].join(':');
   if(actual.has(key))throw Error('READBACK_OVERLAPPING_GRID');actual.set(key,cell);
  }
 }
 if(!Array.isArray(identityChecks))throw Error('READBACK_IDENTITY_CHECKS_MISSING');
 const verifiedRows=new Set();
 for(const {sheetId,rowIndex,id,code} of identityChecks){
  const rowKey=sheetId+':'+rowIndex;
  const marker=actual.get(rowKey+':11')?.userEnteredValue?.stringValue;
  const firstLine=actual.get(rowKey+':0')?.userEnteredValue?.stringValue?.split(/\r?\n/,1)[0].trim();
  if(marker!==id||firstLine!==code)throw Error('READBACK_IDENTITY_MISMATCH:'+rowKey);
  verifiedRows.add(rowKey);
 }
 for(const q of requests){
  const u=q.updateCells;if(!u||!u.fields.split(',').some(f=>f.trim()==='userEnteredValue'))continue;
  if(!u.start||!Array.isArray(u.rows))throw Error('READBACK_UNSUPPORTED_UPDATE');
  for(const [ri,row] of u.rows.entries())for(const [ci,cell] of row.values.entries()){
   const r=(u.start.rowIndex??0)+ri,c=(u.start.columnIndex??0)+ci;
   const rowKey=u.start.sheetId+':'+r;
   // A user can edit a newly seeded response as soon as its row appears.
   if(r>=6&&c>=8&&c<=10&&verifiedRows.has(rowKey))continue;
   const key=rowKey+':'+c;const got=actual.get(key)?.userEnteredValue;
   const expected=cell.userEnteredValue?.stringValue;
   if(typeof expected!=='string'||(got==null?expected!=='':Object.keys(got).length!==1||got.stringValue!==expected))throw Error('READBACK_VALUE_MISMATCH:'+key);
  }
 }
 return true;
}

/** Chỉ ghi Google khi nội dung đổi: mỗi lần ghi thừa là một lần có thể treo và khóa đồng bộ. */
export function planningSheetChanged(requests,google){
 if(requests.some(q=>q.addSheet||q.insertDimension||q.appendDimension||q.addProtectedRange))return true;
 const actual=new Map();
 for(const sheet of google.sheets??[])for(const block of sheet.data??[])for(const [ri,row] of (block.rowData??[]).entries())for(const [ci,cell] of (row.values??[]).entries())
  actual.set([sheet.properties.sheetId,(block.startRow??0)+ri,(block.startColumn??0)+ci].join(':'),cell.userEnteredValue);
 return requests.some(({updateCells:u})=>u?.rows.some((row,ri)=>row.values.some((cell,ci)=>{
  const r=(u.start.rowIndex??0)+ri,c=(u.start.columnIndex??0)+ci;
  if(r===2&&c===0)return false; // dòng giờ "Cập nhật" luôn khác
  const got=actual.get([u.start.sheetId,r,c].join(':')),want=cell.userEnteredValue.stringValue;
  return got==null?want!=='':got.stringValue!==want;
 })));
}

const names={start:'Lấy lượt đồng bộ',metadata:'Đọc cấu trúc bảng tính',prepare:'Chuẩn bị vùng đọc',read:'Đọc bảng tuần',reconcile:'Đối chiếu kế hoạch',ingest:'Lưu lịch phản hồi',gate:'Kiểm tra nhận lịch',dispatch:'Giữ lượt ghi bảng tuần',dispatchGate:'Kiểm tra lượt ghi bảng tuần',write:'Cập nhật bảng tuần',readbackMeta:'Đọc cấu trúc sau cập nhật',prepareReadback:'Chuẩn bị kiểm tra lại',readback:'Đọc lại bảng tuần',verify:'Xác minh bảng đã cập nhật',finish:'Hoàn tất đồng bộ',finishNoop:'Hoàn tất lượt không có dữ liệu'};
const expression=s=>'={{ '+s+' }}';
const metadataFields='spreadsheetId,sheets(properties(sheetId,title,gridProperties),protectedRanges(protectedRangeId,description))';
const googleCredential={googleApi:{id:'uqbMxdAY6BDmg4Ez',name:'kết nối google'}};
const postgresCredential={postgres:{id:'gUbJq0xGJ2sJMjXx',name:'VMP Supabase Postgres'}};
const ref=name=>"$('"+name+"').item.json";
const metadataUrl=expression("'https://sheets.googleapis.com/v4/spreadsheets/' + "+ref(names.start)+".payload.spreadsheet_id + '?fields="+encodeURIComponent(metadataFields)+"'");
function sdkValue(value){
 if(typeof value==='string'&&value.startsWith('={{'))return 'expr('+JSON.stringify(value.slice(1))+')';
 if(Array.isArray(value))return '['+value.map(sdkValue).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.entries(value).map(([k,v])=>JSON.stringify(k)+':'+(k==='credentials'?'{'+Object.entries(v).map(([type,c])=>JSON.stringify(type)+':newCredential('+JSON.stringify(c.name)+')').join(',')+'}':sdkValue(v))).join(',')+'}';
 return JSON.stringify(value);
}
function codeNode(name,jsCode){return {name,type:'n8n-nodes-base.code',typeVersion:2,parameters:{mode:'runOnceForAllItems',language:'javaScript',jsCode}};}
function sqlNode(name,query,queryReplacement){return {name,type:'n8n-nodes-base.postgres',typeVersion:2.7,credentials:postgresCredential,parameters:{operation:'executeQuery',query,options:{...(queryReplacement?{queryReplacement}:{}),queryBatching:'single'}}};}
const googleTimeoutMs=60_000;
function httpNode(name,method,url,extra={}){return {name,type:'n8n-nodes-base.httpRequest',typeVersion:4.5,credentials:googleCredential,parameters:{method,url,authentication:'predefinedCredentialType',nodeCredentialType:'googleApi',options:{timeout:googleTimeoutMs,response:{response:{responseFormat:'json'}}},...extra}};}

function gridReadNode(name,prepare){
 const prepared=ref(prepare);
 return httpNode(name,'POST',expression(prepared+'.url'),{sendBody:true,contentType:'json',specifyBody:'json',jsonBody:expression('JSON.stringify('+prepared+'.body)')});
}

export async function buildPlanningSheetWorkflow(){
 const bundled=await build({stdin:{contents:'import {reconcilePlanningSheet} from "./planning-sheet-sync.mjs";PlanningSheet={reconcilePlanningSheet};',resolveDir:fileURLToPath(new URL('.',import.meta.url)),sourcefile:'planning-sheet-runtime.mjs'},bundle:true,write:false,format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},target:'es2022',minify:true});
 // Use a plain binding: the Code sandbox does not preserve accessor-based module exports.
 const runtime='var PlanningSheet;\n'+bundled.outputFiles[0].text;
 const helpers=buildGoogleGridRead.toString()+'\n'+mergeGoogleGrid.toString()+'\n'+verifyGoogleReadback.toString();
 const steps={
  timer:{name:'Mỗi 10 phút',type:'n8n-nodes-base.scheduleTrigger',typeVersion:1.4,parameters:{rule:{interval:[{field:'minutes',minutesInterval:10}]}}},
  start:sqlNode(names.start,'select public.vmp_planning_sheet_start() as payload;'),
  readMeta:httpNode(names.metadata,'GET',metadataUrl),
  prepareRead:codeNode(names.prepare,helpers+'\nreturn [{json:buildGoogleGridRead('+ref(names.start)+'.payload,$input.first().json)}];'),
  readData:gridReadNode(names.read,names.prepare),
  reconcile:codeNode(names.reconcile,runtime+'\n'+helpers+'\nconst start='+ref(names.start)+'.payload; const google=mergeGoogleGrid('+ref(names.metadata)+',$input.first().json,'+ref(names.prepare)+'); const plan=PlanningSheet.reconcilePlanningSheet(start,google); if(plan.warnings.length)throw Error("SHEET_INPUT_REJECTED"); return [{json:plan}];'),
  ingest:sqlNode(names.ingest,'select public.vmp_planning_sheet_ingest($1::uuid,$2,$3::jsonb) as result;',expression('[ '+ref(names.start)+'.payload.run_id, '+ref(names.start)+'.payload.spreadsheet_id, JSON.stringify('+ref(names.reconcile)+'.inbound) ]')),
  acceptIngest:codeNode(names.gate,planningSheetChanged.toString()+`
const result=$input.first().json.result;
if(result?.ok!==true)throw Error('INGEST_REJECTED');
const remaining=Date.parse(${ref(names.start)}.payload.expires_at)-Date.now();
const needed=${ref(names.reconcile)}.requests.length?${googleTimeoutMs}:0;
if(!Number.isFinite(remaining)||remaining<=needed)throw Error('SYNC_LEASE_TOO_SHORT');
return [{json:{accepted:true,changed:planningSheetChanged(${ref(names.reconcile)}.requests,${ref(names.read)})}}];`),
  hasWrites:{name:'Có cập nhật bảng tuần',type:'n8n-nodes-base.if',typeVersion:2.3,parameters:{conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict'},conditions:[{leftValue:expression('$json.changed'),rightValue:true,operator:{type:'boolean',operation:'equals'}}],combinator:'and'}}},
  dispatch:sqlNode(names.dispatch,'select public.vmp_planning_sheet_dispatch($1::uuid,$2,$3::jsonb) as result;',expression('[ '+ref(names.start)+'.payload.run_id, '+ref(names.start)+'.payload.spreadsheet_id, JSON.stringify('+ref(names.reconcile)+'.requests) ]')),
  confirmDispatch:codeNode(names.dispatchGate,`if($input.first().json.result?.ok!==true)throw Error('DISPATCH_REJECTED');
const start=${ref(names.start)}.payload;
if(!/^[A-Za-z0-9_-]+$/.test(start.spreadsheet_id))throw Error('DISPATCH_WORKBOOK_INVALID');
if(!(Date.parse(start.expires_at)>Date.now()))throw Error('DISPATCH_LEASE_EXPIRED');
return [{json:{url:'https://sheets.googleapis.com/v4/spreadsheets/'+start.spreadsheet_id+':batchUpdate'}}];`),
  writeSheet:{...httpNode(names.write,'POST',expression(`(() => {
  if(!(Date.parse(${ref(names.start)}.payload.expires_at)>Date.now()))throw new Error('DISPATCH_LEASE_EXPIRED');
  return $json.url;
 })()`),{sendBody:true,contentType:'json',specifyBody:'json',jsonBody:expression('JSON.stringify({requests:'+ref(names.reconcile)+'.requests})')}),retryOnFail:false},
  readbackMeta:httpNode(names.readbackMeta,'GET',metadataUrl),
  prepareReadback:codeNode(names.prepareReadback,helpers+'\nreturn [{json:buildGoogleGridRead('+ref(names.start)+'.payload,$input.first().json,true)}];'),
  readbackData:gridReadNode(names.readback,names.prepareReadback),
  verifyReadback:codeNode(names.verify,helpers+'\nconst google=mergeGoogleGrid('+ref(names.readbackMeta)+',$input.first().json,'+ref(names.prepareReadback)+'); verifyGoogleReadback('+ref(names.reconcile)+'.requests,google,'+ref(names.reconcile)+'.identityChecks); return [{json:{verified:true}}];'),
  finish:sqlNode(names.finish,'select public.vmp_planning_sheet_finish($1::uuid,true) as result;',expression('[ '+ref(names.start)+'.payload.run_id ]')),
  finishNoop:sqlNode(names.finishNoop,'select public.vmp_planning_sheet_finish($1::uuid,true) as result;',expression('[ '+ref(names.start)+'.payload.run_id ]')),
  confirmFinish:codeNode('Kiểm tra hoàn tất',"const result=$input.first().json.result; if(!result||result.ok!==true)throw Error('SYNC_FINISH_REJECTED'); return [{json:{ok:true}}];"),
  recordFailure:sqlNode('Ghi trạng thái đồng bộ lỗi','select public.vmp_planning_sheet_finish($1::uuid,false) as result;',expression("[ $('"+names.start+"').first().json.payload.run_id ]")),
  raiseFailure:codeNode('Báo lượt đồng bộ chưa thành công',"throw Error($input.first().json.result?.ok===true?'SYNC_FAILED_RECORDED':'SYNC_FAILURE_NOT_RECORDED');"),
 };
 const definitionsByName=Object.entries(steps);
 const routedSteps=definitionsByName.filter(([name])=>!['timer','start','recordFailure','raiseFailure'].includes(name));
 for(const [,step] of routedSteps)step.onError='continueErrorOutput';
 const sampleStart={run_id:'90000000-0000-4000-8000-000000000001',spreadsheet_id:'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE',entries:[],snapshots:[],expires_at:'2026-12-07T04:10:00Z'};
 const samples={start:{payload:sampleStart},prepareRead:{url:'https://sheets.googleapis.com/v4/spreadsheets/'+sampleStart.spreadsheet_id,body:{dataFilters:[],includeGridData:true}},prepareReadback:{url:'https://sheets.googleapis.com/v4/spreadsheets/'+sampleStart.spreadsheet_id,body:{dataFilters:[],includeGridData:true}},reconcile:{requests:[],inbound:[],warnings:[],identityChecks:[]},ingest:{result:{ok:true,updated:0}},dispatch:{result:{ok:true}},confirmDispatch:{url:'https://sheets.googleapis.com/v4/spreadsheets/'+sampleStart.spreadsheet_id+':batchUpdate'},finish:{result:{ok:true}},finishNoop:{result:{ok:true}}};
 const definitions=definitionsByName.map(([variable,n],i)=>{
  const {type,typeVersion,name,...rest}=n;
  const config={name,position:[(i%8)*240,Math.floor(i/8)*300],...rest};
  return 'const '+variable+' = '+(i===0?'trigger':n.type==='n8n-nodes-base.if'?'ifElse':'node')+'('+sdkValue({...(n.type==='n8n-nodes-base.if'?{}:{type}),version:typeVersion,config,output:[samples[variable]??{}]})+');';
 });
 const failurePaths=routedSteps.map(([v])=>'.add('+v+'.onError(recordFailure))').join('');
 const code="import {workflow,node,trigger,ifElse,newCredential,expr} from '@n8n/workflow-sdk';\n"+definitions.join('\n')+"\nexport default workflow('vmp-planning-sheet-sync','VMP — Kế hoạch tuần và lịch phản hồi Sheets').add(timer).to(start).to(readMeta).to(prepareRead).to(readData).to(reconcile).to(ingest).to(acceptIngest).to(hasWrites.onTrue(dispatch.to(confirmDispatch.to(writeSheet.to(readbackMeta.to(prepareReadback.to(readbackData.to(verifyReadback.to(finish.to(confirmFinish))))))))).onFalse(finishNoop.to(confirmFinish)))"+failurePaths+".add(recordFailure).to(raiseFailure);\n";
 return {code,nodes:Object.values(steps)};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const out=process.argv[2];if(!out)throw Error('Usage: node scripts/build-planning-sheet-workflow.mjs /absolute/output.json');
 const result=await buildPlanningSheetWorkflow();await writeFile(out,JSON.stringify(result,null,2)+'\n');console.log('Generated '+result.nodes.length+' nodes; draft only');
}
