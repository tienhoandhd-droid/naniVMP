\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
do $$begin assert current_database()='vmp_planning_sheet_20261207','disposable clone only';end $$;
create temp table f as select p.id,p.validation_code code,f.id person,f.user_id actor
from public.vmp_plan_items p cross join lateral(select id,user_id from public.vmp_performers
where is_active and public.vmp_business_role(user_id)='admin' and public.vmp_is_active_session(user_id) order by id limit 1)f
where p.is_active and p.item_state='active' order by p.id limit 1;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from f),'role','authenticated')::text,true);
select public.rpc_save_work_plan(id,'week','2098-05-12','2098-05-12','report','Dispatch fixture',person,0,'Clone-only dispatch') from f;
insert into public.vmp_planning_sheet_config(singleton,spreadsheet_id,actor_id,enabled)
select true,'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE',actor,true from f;
create temp table run as select public.vmp_planning_sheet_start() d;
create function pg_temp.dispatch()returns jsonb language sql as $$select public.vmp_planning_sheet_dispatch((d->>'run_id')::uuid,d->>'spreadsheet_id','[{"updateCells":{"start":{"sheetId":7,"rowIndex":6,"columnIndex":0},"rows":[{"values":[{"userEnteredValue":{"stringValue":"test"}}]}],"fields":"userEnteredValue"}}]'::jsonb)from run;$$;
do $$declare r jsonb;begin
 r:=pg_temp.dispatch();assert r->>'ok'='false','dispatch before ingest denied';
 r:=public.vmp_planning_sheet_ingest((select(d->>'run_id')::uuid from run),(select d->>'spreadsheet_id'from run),'[]');assert r->>'ok'='true','ingest fixture';
 update public.vmp_planning_sheet_config set lease_until=clock_timestamp()+interval '60 seconds';
 r:=pg_temp.dispatch();assert r->>'ok'='false','insufficient remaining lease denied';
 update public.vmp_planning_sheet_config set lease_until=clock_timestamp()+interval '10 minutes';
 update public.vmp_plan_items set is_active=false where id=(select id from f);
 r:=pg_temp.dispatch();assert r->>'ok'='false','scope rechecked at dispatch';
 update public.vmp_plan_items set is_active=true where id=(select id from f);
 r:=pg_temp.dispatch();assert r->>'ok'='true','valid dispatch accepted once: '||r;
 r:=pg_temp.dispatch();assert r->>'ok'='false','dispatch retry must never resend';
 begin
  update public.vmp_planning_sheet_config set spreadsheet_id='changed-target-123456789';
  raise exception 'mutable dispatch target';
 exception when check_violation then null;end;
 r:=public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from run),false);
 assert r->>'error_code'='DISPATCH_UNCERTAIN','ambiguous write keeps durable pending';
 r:=public.rpc_work_plan_sheet_status();assert r->>'needs_review'='true','uncertain result must not promise automatic retry';
 assert (select dispatch_at is not null and dispatch_requests is not null from public.vmp_planning_sheet_config),'payload retained for reconciliation';
 update public.vmp_planning_sheet_config set lease_until=clock_timestamp()-interval '1 second';
 assert not exists(select * from public.vmp_planning_sheet_start()),'expired dispatched run cannot be taken over';
 r:=public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from run),false);
 assert r->>'ok'='false','expired failure cannot release pending';
 assert (select lease_token=(run.d->>'run_id')::uuid from public.vmp_planning_sheet_config cross join run),'original run remains fenced';
 update public.vmp_planning_sheet_config set lease_until=clock_timestamp()+interval '10 minutes';
 r:=public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from run),true);
 assert r->>'ok'='true','verified success clears dispatch';
 assert (select dispatch_at is null and dispatch_requests is null from public.vmp_planning_sheet_config),'success clears recorded payload';
 r:=public.rpc_work_plan_sheet_status();assert r->>'needs_review'='false','verified success clears review status';
 assert not has_function_privilege('authenticated','public.vmp_planning_sheet_dispatch(uuid,text,jsonb)','EXECUTE'),'browser cannot authorize dispatch';
 assert not has_function_privilege('service_role','public.vmp_planning_sheet_dispatch(uuid,text,jsonb)','EXECUTE'),'service JWT cannot authorize dispatch';
 raise notice 'PASS dispatch authorization/stale/scope/immutable-target/single-send/uncertain-expiry-fence/success/ACL';
end $$;
rollback;
