import {useEffect,useRef,useState} from 'react';
import {fetchPlanningSheetStatus} from './planningApi.ts';
import type {PlanningSheetStatus as Status} from './planningApi.ts';

const timeLabel=(value:string)=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Bangkok',hour12:false,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
/** Lightweight status polling; full planning is refreshed only after a new successful sync. */
export default function PlanningSheetStatus({paused,onUpdated}:{paused:boolean;onUpdated:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[failed,setFailed]=useState(false),[deferred,setDeferred]=useState(false);
  const latest=useRef({paused,onUpdated}),previous=useRef<string|null|undefined>(undefined),pending=useRef(false);
  latest.current={paused,onUpdated};
  useEffect(()=>{
    let active=true,busy=false;
    const flush=()=>{if(pending.current&&!latest.current.paused&&document.visibilityState!=='hidden'){pending.current=false;setDeferred(false);latest.current.onUpdated();}};
    const poll=async()=>{
      if(!active||busy||document.visibilityState==='hidden')return;
      busy=true;
      try{
        const next=await fetchPlanningSheetStatus();
        if(!active)return;
        setStatus(next);setFailed(false);
        if(previous.current!==undefined&&next.enabled&&next.last_success_at&&next.last_success_at!==previous.current){pending.current=true;setDeferred(true);}
        previous.current=next.last_success_at;
        flush();
      }catch{if(active)setFailed(true);}
      finally{busy=false;}
    };
    void poll();const timer=window.setInterval(()=>void poll(),30000);
    const visible=()=>{if(document.visibilityState!=='hidden')void poll();};
    document.addEventListener('visibilitychange',visible);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[]);
  useEffect(()=>{
    if(!paused&&pending.current&&document.visibilityState!=='hidden'){
      pending.current=false;setDeferred(false);latest.current.onUpdated();
    }
  },[paused]);
  let message='Đang kiểm tra đồng bộ Google Sheets…';
  if(failed)message='Chưa kiểm tra được đồng bộ.';
  else if(status){
    if(!status.enabled)message='Đồng bộ Google Sheets chưa bật.';
    else if(status.needs_review)message='Đồng bộ cần được kiểm tra trước khi tiếp tục.';
    else if(status.last_error)message='Đồng bộ chưa hoàn tất; hệ thống sẽ thử lại.';
    else if(status.pending)message='Đang chờ cập nhật Google Sheets.';
    else if(status.last_success_at)message=`Đã đồng bộ lúc ${timeLabel(status.last_success_at)} (UTC+7).`;
    else message='Chưa có lượt đồng bộ Google Sheets thành công.';
  }
  return <p className="kp-muted" data-planning-sheet-status role="status">{message}{status?.last_success_at&&(failed||status.last_error||status.pending)&&<> Lần thành công gần nhất: {timeLabel(status.last_success_at)} (UTC+7).</>}{deferred&&paused&&<> Có phản hồi mới; bảng sẽ cập nhật sau khi đóng phiếu.</>}</p>;
}
