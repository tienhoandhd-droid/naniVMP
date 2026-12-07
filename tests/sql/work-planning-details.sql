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
 assert not has_function_privilege('anon','public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)','EXECUTE'),'anon denied';
end $$;
reset role;
update public.vmp_work_plans set proposed_schedule='02/02/2027 08:30',confirmation_required='QC xác nhận',agreement='Đồng ý',schedule_updated_at=now()
where period_start='2027-02-01' and plan_item_id=(select item_id from sheet_fixture);
set local role authenticated;
do $$ declare r jsonb; f record;begin
 select * into f from sheet_fixture;
 r:=public.rpc_save_work_plan(f.item_id,'week','2027-02-01','2027-02-03','report','Mục tiêu cập nhật',f.person_id,1,'Đổi mục tiêu');
 assert r->>'ok'='true' and r->'entry'->>'version'='2','versioned update';
 assert r->'entry'->>'proposed_schedule'='02/02/2027 08:30','web save preserves schedule response';
 assert r->'entry'->>'confirmation_required'='QC xác nhận' and r->'entry'->>'agreement'='Đồng ý','web save preserves all three responses';
 r:=public.rpc_get_work_planning('week','2027-02-01');
 assert exists(select 1 from jsonb_array_elements(r->'entries') e where e->>'plan_item_id'=f.item_id and e->>'confirmation_required'='QC xác nhận' and e->>'agreement'='Đồng ý' and e->>'proposed_schedule'='02/02/2027 08:30'),'readback includes saved fields';
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 r:=public.rpc_save_work_plan(f.item_id,'week','2027-02-01','2027-02-03','report','Denied',f.person_id,2,'No session');
 assert r->>'error_code'='FORBIDDEN','no-session writer denied';
end $$;
reset role;
do $$begin
 assert (select hash from protected_before)=(select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.vmp_plan_items p),'VMP rows unchanged';
 assert to_regprocedure('public.rpc_save_work_plan_details(text,text,date,date,text,text,uuid,integer,text,text,text)') is null,'no unused public response writer';
 assert not has_table_privilege('authenticated','public.vmp_work_plans','UPDATE'),'no direct table writes';
 raise notice 'PASS coordination save/readback/stale/limits/ACL/preserve-schedule/VMP-invariant';
end $$;
rollback;
