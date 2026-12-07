import {buildPlanningReport} from '../src/features/planning/planningExportModel.ts';
import {getPlanningPeriod} from '../src/features/planning/planningModel.ts';

const MAX_ENTRIES=5000, MAX_TABS=200, MAX_GRID_ROWS=50000, MAX_REQUEST_BYTES=8*1024*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROTECTION='VMP kế hoạch · chỉ điền phản hồi (cột I–K)';
const LEGACY_PROTECTION='VMP kế hoạch · chỉ điền Lịch chính xác (cột K)';
const widths=[48,25,23,17,18,16,27,30.57,18.57,27.14,27.43];
const navy={red:23/255,green:56/255,blue:77/255},teal={red:20/255,green:108/255,blue:100/255};
const white={red:1,green:1,blue:1};
const assert=(condition,code)=>{if(!condition)throw new Error(code);};
const textCell=text=>({userEnteredValue:{stringValue:String(text)}});
const firstLine=text=>text.split(/\r?\n/,1)[0].trim();
function text(cell){
  if(!cell)return '';
  if(typeof cell.formattedValue==='string')return cell.formattedValue;
  const value=cell.userEnteredValue;
  if(value?.stringValue!==undefined)return String(value.stringValue);
  if(value?.numberValue!==undefined)return String(value.numberValue);
  if(value?.boolValue!==undefined)return String(value.boolValue);
  return '';
}
function tabTitle(period){return `${period.start.slice(8)}.${period.start.slice(5,7)}–${period.end.slice(8)}.${period.end.slice(5,7)}.${period.end.slice(0,4)}`;}
function deterministicId(key,used){
  let hash=2166136261;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
  let id=(hash>>>0)&0x7fffffff;
  while(used.has(id))id=id===0x7fffffff?0:id+1;
  used.add(id);return id;
}
function readRows(sheet){
  const rows=new Map();let count=0;
  for(const block of sheet.data??[]){
    const start=block.startRow??0,column=block.startColumn??0;
    assert(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(column)&&column>=0,'GRID_BOUNDS_INVALID');
    for(const [offset,row] of (block.rowData??[]).entries()){
      const index=start+offset;count++;
      assert(index<sheet.properties.gridProperties.rowCount,'GRID_BOUNDS_INVALID');
      const values=rows.get(index)??[];
      for(const [ci,cell] of (row.values??[]).entries()){
        if(column+ci>11)break;
        assert(values[column+ci]===undefined,'GRID_BLOCKS_OVERLAP');
        values[column+ci]=cell;
      }
      rows.set(index,values);
    }
  }
  return {rows,count};
}
const normalizedWeek=day=>getPlanningPeriod('week',day<'2000-01-01'?'2000-01-01':day);
function sourceWeeks(start){
  assert(Array.isArray(start.entries)&&start.entries.length<=MAX_ENTRIES,'ENTRY_LIMIT_OR_SHAPE_INVALID');
  assert(Array.isArray(start.snapshots)&&start.snapshots.length<=MAX_TABS,'WEEK_LIMIT_OR_SHAPE_INVALID');
  assert(typeof start.generated_at==='string'&&Number.isFinite(Date.parse(start.generated_at)),'GENERATED_AT_INVALID');
  const ids=new Map(),keys=new Set(),weeks=new Map();
  for(const entry of start.entries){
    assert(UUID.test(entry.id??'')&&Number.isSafeInteger(entry.version)&&entry.version>0,'SOURCE_UUID_OR_VERSION_INVALID');
    assert(typeof entry.code==='string'&&entry.code.trim()===entry.code&&entry.code.length>0&&!/[\r\n]/.test(entry.code),'SOURCE_CODE_INVALID');
    assert(entry.period_kind==='week'&&normalizedWeek(entry.period_start).start===entry.period_start,'SOURCE_WEEK_INVALID');
    const key=entry.period_start+'\0'+entry.code;
    assert(!ids.has(entry.id)&&!keys.has(key),'SOURCE_DUPLICATE_IDENTITY');
    ids.set(entry.id,entry);keys.add(key);
  }
  for(const item of start.snapshots){
    const {period,snapshot}=item;
    assert(period?.kind==='week'&&normalizedWeek(period.start).start===period.start&&normalizedWeek(period.start).end===period.end,'SOURCE_WEEK_INVALID');
    assert(!weeks.has(period.start),'SOURCE_DUPLICATE_WEEK');
    assert(Array.isArray(snapshot?.activities)&&Array.isArray(snapshot?.entries),'SNAPSHOT_SHAPE_INVALID');
    const entries=start.entries.filter(e=>e.period_start===period.start);
    const snapshotEntries=new Map(snapshot.entries.map(e=>[e.id,e]));
    assert(snapshotEntries.size===snapshot.entries.length,'SNAPSHOT_DUPLICATE_IDENTITY');
    for(const entry of entries){
      const nested=snapshotEntries.get(entry.id);
      assert(nested?.version===entry.version&&nested.plan_item_id===entry.plan_item_id&&nested.period_start===entry.period_start,'SNAPSHOT_IDENTITY_MISMATCH');
    }
    // The shared exporter supplies every A:J cell, including saved progress semantics.
    // Temporarily include cancelled plans solely to publish their immutable row with a dropped label.
    const report=buildPlanningReport({...snapshot,entries:entries.map(e=>({...e,cancelled_at:null}))},period,{group:'',person:'',search:''},start.generated_at);
    const reports=new Map(report.sections[0].rows.map(r=>[r.id,r]));
    const cells=new Map();
    for(const entry of entries){
      const row=reports.get(entry.plan_item_id);
      assert(row&&firstLine(row.cells[0])===entry.code,'SOURCE_REPORT_IDENTITY_MISMATCH');
      const values=row.cells.slice(0,10);
      if(entry.cancelled_at)values[7]='Đã bỏ khỏi kế hoạch';
      cells.set(entry.id,values);
    }
    weeks.set(period.start,{period,entries,report,cells,title:tabTitle(period)});
  }
  for(const entry of ids.values())assert(weeks.has(entry.period_start),'SOURCE_WEEK_SNAPSHOT_MISSING');
  return {ids,weeks};
}
function valueWrites(requests,sheetId,rows,columnIndex,select){
  const sorted=[...rows].sort((a,b)=>a[0]-b[0]);let group=[];
  const flush=()=>{if(group.length)requests.push({updateCells:{start:{sheetId,rowIndex:group[0][0],columnIndex},rows:group.map(([,entry])=>({values:select(entry).map(textCell)})),fields:'userEnteredValue'}});group=[];};
  for(const row of sorted){if(group.length&&row[0]!==group.at(-1)[0]+1)flush();group.push(row);}flush();
}
function styleRequests(requests,sheet,usedEnd,report){
  const sheetId=sheet.properties.sheetId,range={sheetId,startRowIndex:0,endRowIndex:usedEnd,startColumnIndex:0,endColumnIndex:12};
  requests.push({updateSheetProperties:{properties:{sheetId,gridProperties:{frozenRowCount:6}},fields:'gridProperties.frozenRowCount'}},
    {unmergeCells:{range:{sheetId,startRowIndex:0,endRowIndex:5}}},
    {mergeCells:{range:{sheetId,startRowIndex:0,endRowIndex:5,startColumnIndex:0,endColumnIndex:10},mergeType:'MERGE_ROWS'}},
    {repeatCell:{range,cell:{userEnteredFormat:{verticalAlignment:'TOP',wrapStrategy:'WRAP',textFormat:{fontFamily:'Calibri',fontSize:11,foregroundColor:navy}}},fields:'userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy,userEnteredFormat.textFormat'}},
    {repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:11},cell:{userEnteredFormat:{backgroundColor:navy,textFormat:{fontFamily:'Calibri',fontSize:17,bold:true,foregroundColor:white}}},fields:'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat'}},
    {repeatCell:{range:{sheetId,startRowIndex:5,endRowIndex:6,startColumnIndex:0,endColumnIndex:11},cell:{userEnteredFormat:{backgroundColor:teal,textFormat:{fontFamily:'Calibri',fontSize:11,bold:true,foregroundColor:white},verticalAlignment:'MIDDLE'}},fields:'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat,userEnteredFormat.verticalAlignment'}},
    {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:11,endIndex:12},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
    {setBasicFilter:{filter:{range:{sheetId,startRowIndex:5,endRowIndex:usedEnd,startColumnIndex:0,endColumnIndex:12}}}});
  widths.forEach((width,i)=>requests.push({updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize:Math.round(width*7+5)},fields:'pixelSize'}}));
  const own=(sheet.protectedRanges??[]).filter(p=>p.description===PROTECTION||p.description===LEGACY_PROTECTION);
  assert(own.length<=1,'DUPLICATE_OWN_PROTECTION');
  const protection={range:{sheetId},description:PROTECTION,warningOnly:false,unprotectedRanges:[{sheetId,startRowIndex:6,startColumnIndex:8,endColumnIndex:11}]};
  // Updating only these fields preserves the existing protection's editor list.
  if(own.length){assert(Number.isInteger(own[0].protectedRangeId),'PROTECTION_ID_INVALID');requests.push({updateProtectedRange:{protectedRange:{...protection,protectedRangeId:own[0].protectedRangeId},fields:'range,description,warningOnly,unprotectedRanges'}});}
  else requests.push({addProtectedRange:{protectedRange:protection}});
  const top=['VMP · KẾ HOẠCH TUẦN',report.period,`Cập nhật: ${report.generatedAt} (UTC+7) · Thứ Bảy gửi: ${report.sendDate}`,report.filters,report.note];
  valueWrites(requests,sheetId,new Map(top.map((t,i)=>[i,[t]])),0,values=>values);
  valueWrites(requests,sheetId,new Map([[5,report.headers.slice(0,10)]]),0,values=>values);
  // K6 is a label, never an editable response. Existing response data stays untouched.
  valueWrites(requests,sheetId,new Map([[5,[report.headers[10]]]]),10,values=>values);
  valueWrites(requests,sheetId,new Map([[5,['__vmp_plan_id']]]),11,values=>values);
}
/** Pure, bounded reconciliation; execute requests only after the caller validates the run lease. */
export function reconcilePlanningSheet(start,google){
  assert(start&&typeof start.spreadsheet_id==='string'&&google?.spreadsheetId===start.spreadsheet_id,'WORKBOOK_MISMATCH');
  assert(Array.isArray(google.sheets)&&google.sheets.length<=MAX_TABS,'SHEET_LIMIT_OR_SHAPE_INVALID');
  const {ids,weeks}=sourceWeeks(start),requests=[],inbound=[],warnings=[],identityChecks=[],titles=new Map(),sheetIds=new Set(),grids=new Map(),seenIds=new Set();
  let gridRows=0;
  for(const sheet of google.sheets){
    const p=sheet.properties;
    assert(p&&Number.isInteger(p.sheetId)&&p.sheetId>=0&&typeof p.title==='string'&&p.gridProperties?.rowCount>=7&&p.gridProperties?.columnCount>=1,'SHEET_PROPERTIES_INVALID');
    assert(!titles.has(p.title)&&!sheetIds.has(p.sheetId),'DUPLICATE_SHEET_IDENTITY');
    titles.set(p.title,sheet);sheetIds.add(p.sheetId);
    const grid=readRows(sheet);gridRows+=grid.count;assert(gridRows<=MAX_GRID_ROWS,'GRID_ROW_LIMIT');grids.set(p.sheetId,grid.rows);
    for(const [index,cells] of grid.rows){
      if(index<6)continue;assert(!cells[0]?.userEnteredValue?.formulaValue&&!cells[11]?.userEnteredValue?.formulaValue,'SHEET_IDENTITY_FORMULA');const id=text(cells[11]).trim();if(!id)continue;
      assert(UUID.test(id),'SHEET_UUID_INVALID');assert(!seenIds.has(id),'DUPLICATE_SHEET_UUID');seenIds.add(id);
      const entry=ids.get(id);
      if(entry)assert(weeks.get(entry.period_start).title===p.title,'SHEET_WEEK_IDENTITY_MISMATCH');
    }
  }
  for(const week of weeks.values()){
    if(!week.entries.length)continue;
    for(const other of google.sheets)if(text(grids.get(other.properties.sheetId).get(1)?.[0]).trim()===week.report.period){
      assert(other.properties.title===week.title,'WEEK_TAB_AMBIGUOUS');
    }
    let sheet=titles.get(week.title),rows,created=false;
    if(!sheet){
      const sheetId=deterministicId(start.spreadsheet_id+'\0'+week.period.start,sheetIds);
      assert(sheetIds.size<=MAX_TABS,'SHEET_LIMIT');
      sheet={properties:{sheetId,title:week.title,gridProperties:{rowCount:Math.max(100,week.entries.length+6),columnCount:12,frozenRowCount:6}}};
      requests.push({addSheet:{properties:sheet.properties}});rows=new Map();created=true;
    }else rows=grids.get(sheet.properties.sheetId);
    const sheetId=sheet.properties.sheetId,byCode=new Map(week.entries.map(e=>[e.code,e])),matched=new Map(),bindings=new Map();
    let lastRow=5;
    for(const [index,cells] of [...rows].sort((a,b)=>a[0]-b[0])){
      if(index<6||!cells.some(c=>text(c)!==''||c?.userEnteredValue?.formulaValue))continue;
      lastRow=Math.max(lastRow,index);const id=text(cells[11]).trim(),code=firstLine(text(cells[0]));let entry;
      if(id){
        entry=ids.get(id);
        if(entry)assert(entry.period_start===week.period.start&&entry.code===code,'SHEET_CODE_IDENTITY_MISMATCH');
        else warnings.push(`UNKNOWN_KEY:${week.title}:${index+1}`);
      }else{
        entry=byCode.get(code);
        if(!entry)warnings.push(`UNMATCHED_ROW:${week.title}:${index+1}`);
      }
      if(!entry)continue;
      assert(!matched.has(entry.id),'DUPLICATE_OR_AMBIGUOUS_CODE');matched.set(entry.id,index);bindings.set(index,entry);
      const responseCells=cells.slice(8,11),values=[text(cells[8]),text(cells[9]),text(cells[10])];
      const stored=[entry.confirmation_required??'',entry.agreement??'',entry.proposed_schedule??''];
      if(!id)assert(!values.some((v,i)=>!v&&stored[i]),'BOOTSTRAP_RESPONSE_AMBIGUOUS');
      // A first-time binding cannot be made safely while a user can move unkeyed rows.
      // Initial template binding requires a separate controlled operation.
      assert(id,'UNBOUND_EXISTING_ROW_AMBIGUOUS');
      if(!entry.cancelled_at){
        if(responseCells.some(c=>c?.userEnteredValue?.formulaValue))warnings.push(`FORMULA_RESPONSE:${week.title}:${index+1}`);
        else if(values.some(v=>Array.from(v).length>500))warnings.push(`RESPONSE_TOO_LONG:${week.title}:${index+1}`);
        else if(values.some((v,i)=>v!==stored[i]))inbound.push({id:entry.id,code:entry.code,week:entry.period_start,value:values[2],version:entry.version,confirmation_required:values[0],agreement:values[1]});
      }
    }
    const appendStart=lastRow+1,appended=new Map();
    for(const entry of week.entries)if(!matched.has(entry.id)){lastRow++;matched.set(entry.id,lastRow);bindings.set(lastRow,entry);appended.set(lastRow,entry);}
    const usedEnd=Math.max(7,lastRow+1),grid=sheet.properties.gridProperties;
    if(!created&&appended.size){
      if(usedEnd>grid.rowCount)requests.push({appendDimension:{sheetId,dimension:'ROWS',length:usedEnd-grid.rowCount}});
      // Reserve blank rows in the same atomic batch as their IDs and feedback.
      // Existing data moved into these coordinates after the read is shifted, never overwritten.
      requests.push({insertDimension:{range:{sheetId,dimension:'ROWS',startIndex:appendStart,endIndex:usedEnd},inheritFromBefore:true}});
    }
    if(!created&&grid.columnCount<12)requests.push({appendDimension:{sheetId,dimension:'COLUMNS',length:12-grid.columnCount}});
    styleRequests(requests,sheet,usedEnd,week.report);
    valueWrites(requests,sheetId,bindings,0,entry=>week.cells.get(entry.id).slice(0,8));
    // Seed feedback once for rows appended after the original last used row.
    // Existing I/J/K values are always Sheet-owned, including edits made mid-run.
    valueWrites(requests,sheetId,appended,8,entry=>[entry.confirmation_required??'',entry.agreement??'',entry.proposed_schedule??'']);
    valueWrites(requests,sheetId,appended,11,entry=>[entry.id]);
    for(const [rowIndex,entry] of bindings)identityChecks.push({sheetId,rowIndex,id:entry.id,code:entry.code});
    requests.push({autoResizeDimensions:{dimensions:{sheetId,dimension:'ROWS',startIndex:0,endIndex:usedEnd}}});
  }
  let requestBytes=0;for(const char of JSON.stringify(requests)){const cp=char.codePointAt(0);requestBytes+=cp<128?1:cp<2048?2:cp<65536?3:4;}
  assert(requestBytes<=MAX_REQUEST_BYTES,'REQUEST_SIZE_LIMIT');
  return {requests,inbound,warnings,identityChecks};
}
