\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
do $$ begin assert current_database()='vmp_planning_sheet_20261207','disposable clone only'; end $$;
create temp table sheet_fixture as
select p.id item_id,p.validation_code,f.id person_id,f.user_id actor_id
from public.vmp_plan_items p cross join public.vmp_performers f
where p.is_active and p.item_state='active' and f.is_active
and public.vmp_business_role(f.user_id)='admin' and public.vmp_is_active_session(f.user_id)
and exists(select 1 from public.vmp_can_view_item_codes(f.user_id) v where v.validation_code=p.validation_code)
order by p.id,f.id limit 1;
create temp table protected_before as select md5(jsonb_agg(to_jsonb(p) order by id)::text) hash from public.vmp_plan_items p;
grant select on sheet_fixture to authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor_id from sheet_fixture),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$ declare r jsonb; f record;begin
 select * into f from sheet_fixture;
 r:=public.rpc_save_work_plan(f.item_id,'week','2027-02-01','2027-02-02','report','Mục tiêu thử',f.person_id,0,'Thử bản sao');
 assert r->>'ok'='true','details save: '||r::text;
 assert r->'entry'->>'confirmation_required'='','confirmation starts empty';
 assert r->'entry'->>'agreement'='','agreement starts empty';
 assert coalesce(r->'entry'->>'proposed_schedule','')='','schedule starts blank';
 r:=public.rpc_save_work_plan(f.item_id,'week','2027-02-01','2027-02-02','report','Mục tiêu cũ',f.person_id,0,'stale');
 assert r->>'error_code'='CONFLICT','stale rejected';
 assert not has_function_privilege('authenticated','public.vmp_planning_sheet_start()','EXECUTE'),'browser cannot start worker';
 assert not has_function_privilege('anon','public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)','EXECUTE'),'anon denied';
end $$;
reset role;
insert into public.vmp_planning_sheet_config(singleton,spreadsheet_id,actor_id,enabled)
select true,'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE',actor_id,true from sheet_fixture;
create temp table started as select public.vmp_planning_sheet_start() d;
do $$ declare r jsonb; req jsonb; e jsonb; f record; n integer;begin
 select * into f from sheet_fixture;
 assert (select count(*) from started)=1,'worker starts once';
 assert (select count(*) from public.vmp_planning_sheet_start())=0,'lease blocks overlapping worker';
 select x into e from started,jsonb_array_elements(d->'entries') x where x->>'plan_item_id'=f.item_id and x->>'period_start'='2027-02-01';
 assert e is not null,'scoped snapshot includes fixture';
 req:=jsonb_build_array(jsonb_build_object('id',e->>'id','code',e->>'code','week',e->>'period_start','value','02/02/2027 08:30–10:00','confirmation_required','XSX xác nhận','agreement','Đồng ý','version',e->'version'));
 r:=public.vmp_planning_sheet_ingest((select (d->>'run_id')::uuid from started),'wrong-sheet',req);
 assert r->>'error_code'='FORBIDDEN','wrong sheet rejected';
 r:=public.vmp_planning_sheet_ingest((select (d->>'run_id')::uuid from started),(select d->>'spreadsheet_id' from started),req);
 assert r->>'ok'='true' and r->>'updated'='1','schedule imported: '||r::text;
 r:=public.vmp_planning_sheet_ingest((select (d->>'run_id')::uuid from started),(select d->>'spreadsheet_id' from started),req);
 assert r->>'updated'='0','replay no audit duplication';
 assert (select version from public.vmp_work_plans where id=(e->>'id')::uuid)=1,'schedule does not break plan version';
 assert (select scheduled_on from public.vmp_work_plans where id=(e->>'id')::uuid)='2027-02-02','original planned date unchanged';
 req:=jsonb_set(req,'{0,code}','"WRONG"');
 r:=public.vmp_planning_sheet_ingest((select (d->>'run_id')::uuid from started),(select d->>'spreadsheet_id' from started),req);
 assert r->>'ok'='false','identity mismatch denied';
 assert (select hash from protected_before)=(select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.vmp_plan_items p),'VMP unchanged';
 assert (select count(*) from public.audit_logs where source='google_sheets' and record_id=e->>'id')=1,'one honest source audit';
 r:=public.vmp_planning_sheet_finish((select (d->>'run_id')::uuid from started),true);
 assert r->>'ok'='true','finish verified';
 assert (select last_success_at is not null from public.vmp_planning_sheet_config),'success recorded';
 r:=public.vmp_planning_sheet_ingest((select (d->>'run_id')::uuid from started),(select d->>'spreadsheet_id' from started),'[]');
 assert r->>'ok'='false','finished token rejected';
 raise notice 'PASS sheet planning save/lease/scope/identity/replay/audit/no-VMP-change';
end $$;
rollback;
