import {useEffect,useRef,useState} from 'react';
import type {PlanningFilters,PlanningPeriod,PlanningSnapshot} from './planningModel.ts';
export default function PlanningExportActions({snapshot,period,filters}:{snapshot:PlanningSnapshot;period:PlanningPeriod;filters:PlanningFilters}){
 const [busy,setBusy]=useState<'xlsx'|'pdf'|null>(null),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const running=useRef<AbortController|null>(null);
 useEffect(()=>{setBusy(null);setError('');setSuccess('');return()=>{running.current?.abort();};},[snapshot,period.start,filters.department,filters.area,filters.group,filters.person,filters.search]);
 async function exportFile(format:'xlsx'|'pdf'){
  if(running.current&&!running.current.signal.aborted)return;
  const controller=new AbortController();running.current=controller;setBusy(format);setError('');setSuccess('');
  try{
   const [{buildPlanningReport},{createPlanningExport}]=await Promise.all([import('./planningExportModel.ts'),import('./planningDownload.ts')]);
   const report=buildPlanningReport(snapshot,period,filters,new Date().toISOString());
   const blob=await createPlanningExport(format,report,controller.signal);controller.signal.throwIfAborted();
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`KeHoachTuan_VMP_${period.start}.${format}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setSuccess(`Đã xuất ${format==='xlsx'?'Excel':'PDF'} theo bộ lọc, kèm kết quả tuần trước.`);
  }catch{if(!controller.signal.aborted)setError('Chưa xuất được file. Kiểm tra kết nối và thử lại.');}
  finally{if(!controller.signal.aborted){setBusy(null);running.current=null;}}
 }
 return <div className="kp-export" aria-busy={!!busy}><div className="kp-toolbar"><button className="kp-button" type="button" disabled={!!busy} onClick={()=>void exportFile('xlsx')}>{busy==='xlsx'?'Đang tạo Excel…':'Xuất Excel'}</button><button className="kp-button" type="button" disabled={!!busy} onClick={()=>void exportFile('pdf')}>{busy==='pdf'?'Đang tạo PDF…':'Xuất PDF'}</button><span className="kp-muted">Theo bộ lọc · Kèm kết quả tuần trước và việc chưa bố trí lại</span></div>{busy&&<p className="kp-muted" role="status">Đang tạo file theo bộ lọc…</p>}{error&&<p data-export-error role="alert" className="kp-error">{error}</p>}{success&&<p role="status" className="kp-success">{success}</p>}</div>;
}
