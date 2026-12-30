import {useEffect,useRef,useState} from 'react';
import {fetchPlanningSheetStatus} from './planningApi.ts';
import type {PlanningSheetStatus as Status} from './planningApi.ts';
import {planningSheetNotice} from './planningSheetNotice.ts';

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
  const {message,stopped}=planningSheetNotice(status,failed,Date.now());
  return <p className={stopped?'kp-warning':'kp-muted'} data-planning-sheet-status role={stopped?'alert':'status'}>{message}{deferred&&paused&&<> Có phản hồi mới; bảng sẽ cập nhật sau khi đóng phiếu.</>}</p>;
}
