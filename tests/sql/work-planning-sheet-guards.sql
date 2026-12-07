\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
do $$ begin assert current_database()='vmp_planning_sheet_20261207','disposable clone only';end $$;
create temp table f as
select p.id,p.validation_code code,f.id person,f.user_id actor,row_number()over(order by p.id) n
from public.vmp_plan_items p cross join lateral(select id,user_id from public.vmp_performers
 where is_active and public.vmp_business_role(user_id)='admin' and public.vmp_is_active_session(user_id) order by id limit 1) f
where p.is_active and p.item_state='active'
and exists(select 1 from public.vmp_can_view_item_codes(f.user_id) v where v.validation_code=p.validation_code)
order by p.id limit 2;
create temp table before_vmp as select md5(jsonb_agg(to_jsonb(p) order by id)::text) hash from public.vmp_plan_items p;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from f limit 1),'role','authenticated')::text,true);
do $$declare x record;r jsonb;begin
 for x in select * from f loop
 r:=public.rpc_save_work_plan(x.id,'week','2027-03-01','2027-03-02','report','Guard fixture',x.person,0,'Clone-only guard test');
 assert r->>'ok'='true','fixture create';end loop;
end $$;
insert into public.vmp_planning_sheet_config(singleton,spreadsheet_id,actor_id,enabled)
select true,'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE',actor,true from f limit 1;
create temp table worker_run as select public.vmp_planning_sheet_start() d;
create function pg_temp.payload(p_n integer,p_value text)returns jsonb language sql as $$
 select jsonb_build_object('id',x->>'id','code',x->>'code','week',x->>'period_start','version',x->'version','value',p_value,'confirmation_required',coalesce(x->>'confirmation_required',''),'agreement',coalesce(x->>'agreement',''))
 from worker_run,jsonb_array_elements(d->'entries') x join f on f.id=x->>'plan_item_id'
 where f.n=p_n and x->>'period_start'='2027-03-01';$$;
create function pg_temp.attempt(p_rows jsonb)returns jsonb language sql as $$
 select public.vmp_planning_sheet_ingest((d->>'run_id')::uuid,d->>'spreadsheet_id',p_rows) from worker_run;$$;
do $$declare r jsonb;body jsonb;before_count bigint;x record;begin
 select count(*) into before_count from public.audit_logs where source='google_sheets';
 r:=pg_temp.attempt('{}');assert r->>'ok'='false','object rejected';
 r:=pg_temp.attempt(null);assert r->>'ok'='false','null rejected';
 body:=jsonb_build_array(pg_temp.payload(1,'A'));
 r:=pg_temp.attempt(body||body);assert r->>'error_code'='DUPLICATE','duplicate rejected';
 r:=pg_temp.attempt(jsonb_set(body,'{0,value}','12'));assert r->>'ok'='false','number rejected';
 r:=pg_temp.attempt(jsonb_set(body,'{0,value}',to_jsonb(repeat('x',501))));assert r->>'ok'='false','length guarded';
 r:=pg_temp.attempt(jsonb_set(body,'{0,id}','"00000000-0000-4000-8000-000000000000"'));assert r->>'ok'='false','unknown id denied';
 r:=pg_temp.attempt(jsonb_set(body,'{0,code}','"WRONG"'));assert r->>'ok'='false','wrong code denied';
 r:=pg_temp.attempt(jsonb_set(body,'{0,week}','"2027-03-08"'));assert r->>'ok'='false','wrong week denied';
 r:=pg_temp.attempt(jsonb_set(body,'{0,status_vmp}','"completed"'));assert r->>'ok'='false','extra field cannot escalate to progress';
 -- A stale second row must roll back the first row and its audit event.
 select * into x from f where n=2;
 r:=public.rpc_save_work_plan(x.id,'week','2027-03-01','2027-03-03','report','New web objective',x.person,1,'Concurrent web update');
 assert r->>'ok'='true','web update';
 r:=pg_temp.attempt(body||jsonb_build_array(pg_temp.payload(2,'B')));
 assert r->>'error_code'='CONFLICT','concurrent web version rejected';
 assert not exists(select 1 from public.vmp_work_plans w join f on f.id=w.plan_item_id where period_start='2027-03-01' and proposed_schedule<>''),'atomic row rollback';
 assert (select count(*) from public.audit_logs where source='google_sheets')=before_count,'atomic audit rollback';
 r:=public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from worker_run),false);assert r->>'ok'='true','failed finish';
end $$;
update worker_run set d=(select public.vmp_planning_sheet_start());
do $$declare r jsonb;body jsonb;begin
 body:=jsonb_build_array(pg_temp.payload(1,'A'),pg_temp.payload(2,'B'));
 r:=pg_temp.attempt(body);assert r->>'updated'='2','both rows after fresh snapshot';
 r:=pg_temp.attempt(body);assert r->>'updated'='0','exact replay no-op';
 r:=pg_temp.attempt(jsonb_set(body,'{0,value}','"OLD REPLAY"'));assert r->>'error_code'='REPLAY_CHANGED','changed replay rejected';
 perform public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from worker_run),true);
end $$;
update worker_run set d=(select public.vmp_planning_sheet_start());
do $$declare r jsonb;body jsonb;new_token uuid;old_token uuid;begin
 body:=jsonb_build_array(pg_temp.payload(1,'C'));
 old_token:=(select(d->>'run_id')::uuid from worker_run);
 -- Changing the registered destination invalidates the issued lease, even if a caller submits the new destination.
 update public.vmp_planning_sheet_config set spreadsheet_id='another-sheet-123456789';
 r:=public.vmp_planning_sheet_ingest(old_token,'another-sheet-123456789',body);
 assert r->>'ok'='false','destination change invalidates leased snapshot';
 r:=public.vmp_planning_sheet_finish(old_token,true);assert r->>'ok'='false','finish cannot bless changed destination';
 update public.vmp_planning_sheet_config set spreadsheet_id=(select d->>'spreadsheet_id' from worker_run);
 update public.profiles set is_active=false where id=(select actor from f limit 1);
 r:=pg_temp.attempt(body);assert r->>'ok'='false','revoked actor denied';
 r:=public.vmp_planning_sheet_finish(old_token,true);assert r->>'ok'='false','revoked actor cannot finish';
 update public.profiles set is_active=true where id=(select actor from f limit 1);
 update public.vmp_planning_sheet_config set lease_until=now()-interval '1 second';
 r:=pg_temp.attempt(body);assert r->>'ok'='false','expired lease denied';
 select(x->>'run_id')::uuid into new_token from public.vmp_planning_sheet_start() x;
 assert new_token<>old_token,'new lease after expiry';
 r:=public.vmp_planning_sheet_finish(old_token,false);assert r->>'ok'='false','old completion cannot unlock new lease';
 assert (select lease_token from public.vmp_planning_sheet_config)=new_token,'new lease preserved';
 perform public.vmp_planning_sheet_finish(new_token,false);
end $$;
update worker_run set d=(select public.vmp_planning_sheet_start());
do $$declare r jsonb;body jsonb;plan uuid;begin
 body:=jsonb_build_array(pg_temp.payload(1,'D'));
 plan:=(body->0->>'id')::uuid;
 r:=public.rpc_cancel_work_plan(plan,(body->0->>'version')::integer,'Clone cancel');assert r->>'ok'='true','cancel fixture';
 r:=pg_temp.attempt(body);assert r->>'error_code'='CONFLICT','cancelled row cannot receive response';
 assert (select proposed_schedule from public.vmp_work_plans where id=plan)='A','cancelled keeps prior reply';
 assert (select hash from before_vmp)=(select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.vmp_plan_items p),'no VMP changes';
 assert not exists(select 1 from public.vmp_unfiltered_security_definer_item_readers() where signature like 'vmp_planning_sheet_%'),'classified owner-only worker';
 assert not has_table_privilege('authenticated','public.vmp_planning_sheet_config','SELECT'),'configuration private';
 assert not has_function_privilege('service_role','public.vmp_planning_sheet_ingest(uuid,text,jsonb)','EXECUTE'),'service JWT cannot write schedule';
 assert not has_function_privilege('anon','public.rpc_work_plan_sheet_status()','EXECUTE'),'anon cannot read status';
 raise notice 'PASS sheet guards validation/atomicity/stale/replay/destination/revocation/expiry/cancel/ACL/invariant';
end $$;
rollback;
