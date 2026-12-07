\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
do $$begin assert current_database()='vmp_planning_sheet_20261207','disposable clone only';end $$;
create temp table f as select p.id,p.validation_code code,f.id person,f.user_id actor
from public.vmp_plan_items p cross join lateral(select id,user_id from public.vmp_performers
where is_active and public.vmp_business_role(user_id)='admin' and public.vmp_is_active_session(user_id) order by id limit 1)f
where p.is_active and p.item_state='active' order by p.id limit 1;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from f),'role','authenticated')::text,true);
select public.rpc_save_work_plan(id,'week','2098-05-12','2098-05-12','report','Gate fixture',person,0,'Clone-only gate') from f;
insert into public.vmp_planning_sheet_config(singleton,spreadsheet_id,actor_id,enabled)
select true,'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE',actor,true from f;
create temp table run as select public.vmp_planning_sheet_start() d;
do $$declare r jsonb;begin
 update public.vmp_plan_items set is_active=false where id=(select id from f);
 r:=public.vmp_planning_sheet_ingest((select(d->>'run_id')::uuid from run),(select d->>'spreadsheet_id'from run),'[]');
 assert r->>'error_code'='CONFLICT','empty inbound cannot authorize retired/out-of-scope outbound: '||r::text;
 update public.vmp_plan_items set is_active=true where id=(select id from f);
 perform public.vmp_planning_sheet_finish((select(d->>'run_id')::uuid from run),false);
end $$;
-- Preserve the existing supported boundary weeks, including dates across year boundaries.
select public.rpc_save_work_plan(id,'week','2000-01-01','1999-12-31','report','Earliest week',person,0,'Clone boundary')from f;
select public.rpc_save_work_plan(id,'week','2200-12-31','2201-01-01','report','Latest week',person,0,'Clone boundary')from f;
update run set d=(select public.vmp_planning_sheet_start());
do $$begin
 assert exists(select 1 from run,jsonb_array_elements(d->'snapshots')x where x->'period'->>'start'='1999-12-27'),'first supported week included';
 assert exists(select 1 from run,jsonb_array_elements(d->'snapshots')x where x->'period'->>'start'='2200-12-29'),'last supported week included';
 raise notice 'PASS all-outbound scope gate and supported boundary weeks';
end $$;
rollback;
