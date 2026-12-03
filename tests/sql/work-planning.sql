\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
set local lock_timeout='5s';
-- Only run inside the disposable planning clone.
do $$ begin assert current_database()='vmp_work_planning_20261203','wrong database'; end $$;
create temp table planning_actors as
select id, row_number() over(order by id) n from public.profiles
where public.vmp_business_role(id)='admin' and is_active;
create temp table planning_item as select id,validation_code from public.vmp_plan_items
where is_active and item_state='active' order by id limit 1;
create temp table planning_audit_before as select count(*) n from public.audit_logs where table_name='vmp_work_plans';
create temp table planning_before as select md5(jsonb_agg(to_jsonb(p) order by id)::text) hash from public.vmp_plan_items p;
create temp table planning_person as select f.id from public.vmp_performers f
join planning_actors a on a.id=f.user_id where a.n=1 and f.is_active limit 1;
insert into public.departments(id,name,short_name) values('QA','Planning fixture QA','QA') on conflict do nothing;
-- Manager and staff are real session identities with consistent performer roles.
update public.profiles set role='qa_manager',department='QA' where id=(select id from planning_actors where n=2);
update public.vmp_performers set department='QA',access_class='qa_manager' where user_id=(select id from planning_actors where n=2);
update public.profiles set role='department_user',department='QA' where id=(select id from planning_actors where n=3);
update public.vmp_performers set department='QA',access_class='qa_progress_editor' where user_id=(select id from planning_actors where n=3);
grant select on planning_actors,planning_item,planning_person to authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $test$
declare r jsonb; saved jsonb; code text; person uuid; bad boolean;
begin
 select id into code from planning_item; select id into person from planning_person;
 assert code is not null and person is not null,'fixtures absent';
 r:=public.rpc_get_work_planning('month','2026-12-03');
 assert r->>'ok'='true' and r->>'can_edit'='true','admin reads/edits';
 assert jsonb_array_length(r->'activities')>0,'visible VMP returned';
 assert r->'period'->>'start'='2026-12-01' and r->'period'->>'end'='2026-12-31','month normalized';
 assert (public.rpc_my_ui_access()->'screens'->'planning'->>'can_view')::boolean,'new menu permission';
 r:=public.rpc_get_work_planning('week','2027-01-01');
 assert r->'period'->>'start'='2026-12-28' and r->'period'->>'end'='2027-01-03','week cross year';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-15','report','Hoàn thành báo cáo VMP',person,0,'Lập kế hoạch hoàn thành VMP');
 assert r->>'ok'='true','create: '||r::text;
 saved:=r->'entry'; assert saved->>'version'='1','initial version';
 -- A replay/stale create must never overwrite the existing plan.
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','vmp','Stale write',person,0,'stale duplicate');
 assert r->>'error_code'='CONFLICT','duplicate create conflicts';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','vmp','Chốt hoàn thành VMP',person,1,'Chia lại mục tiêu');
 assert r->>'ok'='true' and r->'entry'->>'version'='2','versioned update';
 r:=public.rpc_save_work_plan(code,'week','2026-12-15','2026-12-16','report','Hoàn thành báo cáo tuần',person,0,'Chia việc theo tuần');
 assert r->>'ok'='true','week alongside month';
 r:=public.rpc_get_work_planning('week','2026-12-15');
 assert jsonb_array_length(r->'entries')=2,'week includes overlapping month plan';
 r:=public.rpc_save_work_plan(code,'month','2026-11-03','2026-11-15','protocol','Mục tiêu kỳ trước chưa xong',person,0,'Kiểm việc trôi');
 assert r->>'ok'='true','past period plan';
 r:=public.rpc_get_work_planning('week','2026-12-15');
 assert exists(select 1 from jsonb_array_elements(r->'entries') e where e->>'objective'='Mục tiêu kỳ trước chưa xong'),'unresolved prior target must carry forward';
 r:=public.rpc_save_work_plan(code,'week','2000-01-01','1999-12-31','vmp','Tuần giao năm 2000',person,0,'Kiểm biên năm');
 assert r->>'ok'='true' and r->'entry'->>'period_start'='1999-12-27','earliest supported week can save';

 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2027-01-01','vmp','Invalid period',person,2,'ngoài kỳ');
 assert r->>'error_code'='INVALID_INPUT','outside period rejected';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','bad','invalid stage',person,2,'sai giai đoạn');
 assert r->>'error_code'='INVALID_INPUT','stage rejected';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','vmp',' ',person,2,'empty objective');
 assert r->>'error_code'='INVALID_INPUT','objective required';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','vmp','Good',null,2,'missing person');
 assert r->>'error_code'='INVALID_INPUT','person required';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-16','vmp','Good',person,2,' ');
 assert r->>'error_code'='INVALID_INPUT','reason required';
 r:=public.rpc_save_work_plan('DOES-NOT-EXIST','month','2026-12-03','2026-12-16','vmp','Good',person,0,'bad item');
 assert r->>'error_code'='FORBIDDEN','unknown item does not leak';
 -- QA manager may plan; QA staff and workshop roles cannot write, even by direct RPC.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=2),'role','authenticated','aal','aal2')::text,true);
 assert public.rpc_get_work_planning('month','2026-12-03')->>'can_edit'='true','manager may coordinate';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-17','vmp','Mục tiêu quản lý',person,2,'Quản lý điều phối');
 assert r->>'ok'='true','manager writes: '||r::text;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=3),'role','authenticated','aal','aal2')::text,true);
 assert public.rpc_get_work_planning('month','2026-12-03')->>'can_edit'='false','staff read only';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Denied',person,3,'staff direct call');
 assert r->>'error_code'='FORBIDDEN','staff denied';
 bad:=false;
 begin perform count(*) from public.vmp_work_plans; exception when insufficient_privilege then bad:=true; end;
 assert bad,'no direct table reads';
 bad:=false;
 begin update public.vmp_work_plans set objective='BYPASS'; exception when insufficient_privilege then bad:=true; end;
 assert bad,'no direct table writes';
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 bad:=false; begin perform public.rpc_get_work_planning('month','2026-12-03'); exception when insufficient_privilege then bad:=true; end;
 assert bad,'missing session denied';
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Denied',person,3,'no session');
 assert r->>'error_code'='FORBIDDEN','no session write denied';
 raise notice 'PASS planning create/update/period/conflict/role/ACL cases';
end $test$;
reset role;
do $$ begin
 assert (select hash from planning_before)=(select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.vmp_plan_items p),'VMP rows changed';
 assert (select count(*) from public.audit_logs where table_name='vmp_work_plans')-(select n from planning_audit_before)=6,'each successful write audited exactly once';
 assert exists(select 1 from public.audit_logs where table_name='vmp_work_plans' and old_data->>'version'='1' and new_data->>'version'='2' and change_reason='Chia lại mục tiêu'),'audit before/after/reason';
 assert not has_function_privilege('anon','public.rpc_get_work_planning(text,date)','EXECUTE'),'anon cannot read';
 assert not has_function_privilege('anon','public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)','EXECUTE'),'anon cannot write';
 assert not exists(select 1 from public.vmp_unfiltered_security_definer_item_readers() where signature in
 ('rpc_get_work_planning(text,date)','rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)')),
 'new RPCs must have reviewed reader classifications';
 raise notice 'PASS planning unchanged VMP/audit/anon/inventory';
end $$;
-- Real scoped identities: compare the entire returned set against canonical visibility.
do $scope$
declare actor record; r jsonb; actual text[]; expected text[]; person uuid; code text; rev bigint;
begin
 select id into person from planning_person; select id into code from planning_item;
 for actor in select id,public.vmp_business_role(id) role_name from public.profiles
  where public.vmp_business_role(id) in ('workshop_manager','workshop_staff','qa_staff') loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor.id,'role','authenticated','aal','aal2')::text,true);
  r:=public.rpc_get_work_planning('month','2026-12-03');
  select coalesce(array_agg(x->>'id' order by x->>'id'),'{}') into actual from jsonb_array_elements(r->'activities') x;
  select coalesce(array_agg(p.id order by p.id),'{}') into expected from public.vmp_plan_items p
   join public.vmp_can_view_item_codes(actor.id) v on v.validation_code=p.validation_code
   where p.is_active and p.item_state='active';
  assert actual=expected,'scope mismatch for '||actor.role_name;
  assert r->>'can_edit'='false' and r->'people'='[]'::jsonb,'read-only privacy';
  r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Denied',person,3,'direct write');
  assert r->>'error_code'='FORBIDDEN','non-coordinator writes';
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
 -- An active but out-of-scope assignee cannot be given the task.
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Out of scope',
   (select id from public.vmp_performers where user_id=(select id from planning_actors where n=3) and is_active limit 1),3,'outscope');
 assert r->>'error_code'='INVALID_INPUT','out-of-scope assignee denied';
 update public.profiles set is_active=false where id=(select id from planning_actors where n=4);
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Inactive',
  (select id from public.vmp_performers where user_id=(select id from planning_actors where n=4) limit 1),3,'inactive assignee');
 assert r->>'error_code'='INVALID_INPUT','inactive assignee denied';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=4),'role','authenticated','aal','aal2')::text,true);
 begin perform public.rpc_get_work_planning('month','2026-12-03'); assert false,'inactive read allowed'; exception when insufficient_privilege then null; end;
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Inactive',person,3,'inactive caller');
 assert r->>'error_code'='FORBIDDEN','inactive caller denied';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
 perform set_config('vmp.authorization_revision_touched','0',true);
 select revision into rev from public.vmp_authorization_revision where singleton;
 update public.vmp_screen_permissions set can_view=false,data_scope='none',actions='{}' where business_role='admin' and screen_id='planning';
 assert (select revision from public.vmp_authorization_revision where singleton)>rev,'planning revoke must invalidate UI cache';
 begin perform public.rpc_get_work_planning('month','2026-12-03'); assert false,'revoked screen read allowed'; exception when insufficient_privilege then null; end;
 r:=public.rpc_save_work_plan(code,'month','2026-12-03','2026-12-18','vmp','Revoked',person,3,'revoked screen');
 assert r->>'error_code'='FORBIDDEN','screen revoke denies writes';
 raise notice 'PASS full scoped role matrix, inactive/outscope assignee, revoked screen and revision';
end $scope$;
rollback;
