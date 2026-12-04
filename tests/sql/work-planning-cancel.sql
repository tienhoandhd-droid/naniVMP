\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
set local lock_timeout='5s';

-- Only run inside the disposable planning clone.
do $$ begin assert current_database()='vmp_planning_cancel_20261204','wrong database'; end $$;

insert into public.vmp_email_cho_phep(email,ghi_chu) select 'planning-cancel-'||i||'@example.test','Rollback-only cancellation test' from generate_series(1,7)i;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('00000001-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'authenticated','authenticated','planning-cancel-'||i||'@example.test','not-used',now(),'{}','{}',now(),now()from generate_series(1,7)i;
update public.profiles set role='admin',is_active=true where id::text like '00000001-0000-4000-8000-%';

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
declare r jsonb; saved jsonb; item text; person uuid; bad boolean;
begin
 select id into item from planning_item;select id into person from planning_person;
 r:=public.rpc_save_work_plan(item,'week','2026-12-07','2026-12-09','report','Báo cáo tuần',person,0,'Lập kế hoạch thử');
 assert r->>'ok'='true','setup save'; saved:=r->'entry';perform set_config('vmp.cancel_test_id',saved->>'id',true);
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,1,' ');
 assert r->>'error_code'='INVALID_INPUT','reason mandatory';
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,2,'Stale');
 assert r->>'error_code'='CONFLICT','stale cancel rejected';
 r:=public.rpc_save_work_plan(item,'week','2026-12-07','2026-12-10','report','Báo cáo sửa',person,1,'Sửa trước khi bỏ');
 assert r->'entry'->>'version'='2','updated version';
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,1,'Stale after edit');
 assert r->>'error_code'='CONFLICT','cancel cannot discard newer edit';
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,2,'Chọn nhầm việc');
 assert r->>'ok'='true' and r->'entry'->>'version'='3' and r->'entry'->>'cancelled_at' is not null,'cancel preserves versioned row';
 assert r->'entry'->>'cancelled_by'=(select id::text from planning_actors where n=1),'actor preserved';
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,3,'Repeat');
 assert r->>'ok'='true' and r->'entry'->>'version'='3','already cancelled no duplicate audit';
 r:=public.rpc_get_work_planning('week','2026-12-07');
 assert exists(select 1 from jsonb_array_elements(r->'entries')e where e->>'id'=saved->>'id' and e->>'cancelled_at' is not null),'current archive returned';
 r:=public.rpc_get_work_planning('week','2026-12-14');
 assert not exists(select 1 from jsonb_array_elements(r->'entries')e where e->>'id'=saved->>'id'),'cancelled goal does not carry forward';
 r:=public.rpc_save_work_plan(item,'week','2026-12-07','2026-12-10','report','Stale restore',person,2,'Stale restore');
 assert r->>'error_code'='CONFLICT','stale restore rejected';
 r:=public.rpc_save_work_plan(item,'week','2026-12-07','2026-12-10','report','Đưa lại',person,3,'Đưa lại theo yêu cầu');
 assert r->>'ok'='true' and r->'entry'->>'version'='4' and r->'entry'->>'cancelled_at' is null and r->'entry'->>'cancelled_by' is null,'restore same key clears cancellation';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=2),'role','authenticated','aal','aal2')::text,true);
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,4,'Quản lý bỏ');
 assert r->>'ok'='true' and r->'entry'->>'version'='5','manager cancels';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=3),'role','authenticated','aal','aal2')::text,true);
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,5,'Staff attempt');
 assert r->>'error_code'='FORBIDDEN','staff cannot cancel';
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 r:=public.rpc_cancel_work_plan((saved->>'id')::uuid,5,'No session');
 assert r->>'error_code'='FORBIDDEN','missing session denied';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
 r:=public.rpc_cancel_work_plan('00000000-0000-4000-8000-000000000000',1,'Missing');
 assert r->>'error_code'='FORBIDDEN','unknown row concealed';
 bad:=false;begin delete from public.vmp_work_plans;exception when insufficient_privilege then bad:=true;end;assert bad,'table bypass denied';
 raise notice 'PASS cancel/update/restore/version/roles/reason/carryover';
end $test$;
reset role;
do $$begin
 assert (select hash from planning_before)=(select md5(jsonb_agg(to_jsonb(p)order by id)::text)from public.vmp_plan_items p),'VMP unchanged';
 assert (select count(*)from public.audit_logs where table_name='vmp_work_plans')-(select n from planning_audit_before)=5,'one audit per effective write';
 assert exists(select 1 from public.audit_logs where table_name='vmp_work_plans' and old_data->>'version'='2' and new_data->>'version'='3' and new_data->>'cancelled_at' is not null and change_reason='Chọn nhầm việc'),'cancel audited with before/after/reason';
 assert not has_function_privilege('anon','public.rpc_cancel_work_plan(uuid,integer,text)','EXECUTE'),'anon denied';
 assert not has_function_privilege('public','public.rpc_cancel_work_plan(uuid,integer,text)','EXECUTE'),'public denied';
 raise notice 'PASS cancel audit/ACL/VMP protection';
end $$;

-- Each changed fixture is rolled back to preserve all triggers and VMP rows exactly.
savepoint inactive;
update public.profiles set is_active=false where id=(select id from planning_actors where n=1);
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;begin
 r:=public.rpc_cancel_work_plan(current_setting('vmp.cancel_test_id')::uuid,5,'inactive');
 assert r->>'error_code'='FORBIDDEN','inactive caller must not cancel: '||r::text;
 raise notice 'PASS cancellation inactive denied';
end $$;
reset role;
rollback to inactive;release savepoint inactive;
savepoint edit_revoked;
update public.vmp_screen_permissions set actions=array_remove(actions,'edit')where business_role='admin'and screen_id='planning';
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;begin
 r:=public.rpc_cancel_work_plan(current_setting('vmp.cancel_test_id')::uuid,5,'edit_revoked');
 assert r->>'error_code'='FORBIDDEN','edit_revoked caller must not cancel: '||r::text;
 raise notice 'PASS cancellation edit_revoked denied';
end $$;
reset role;
rollback to edit_revoked;release savepoint edit_revoked;
savepoint view_revoked;
update public.vmp_screen_permissions set can_view=false,data_scope='none',actions='{}' where business_role='admin'and screen_id='planning';
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;begin
 r:=public.rpc_cancel_work_plan(current_setting('vmp.cancel_test_id')::uuid,5,'view_revoked');
 assert r->>'error_code'='FORBIDDEN','view_revoked caller must not cancel: '||r::text;
 raise notice 'PASS cancellation view_revoked denied';
end $$;
reset role;
rollback to view_revoked;release savepoint view_revoked;
savepoint retired;
update public.vmp_plan_items set is_active=false where id=(select id from planning_item);
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;begin
 r:=public.rpc_cancel_work_plan(current_setting('vmp.cancel_test_id')::uuid,5,'retired');
 assert r->>'error_code'='FORBIDDEN','retired caller must not cancel: '||r::text;
 raise notice 'PASS cancellation retired denied';
end $$;
reset role;
rollback to retired;release savepoint retired;
savepoint outscope;
update public.vmp_screen_permissions set actions=array_remove(actions,'manage_qa_assignment')where business_role='qa_manager'and screen_id='source';
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from planning_actors where n=2),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;begin
 r:=public.rpc_cancel_work_plan(current_setting('vmp.cancel_test_id')::uuid,5,'outscope');
 assert r->>'error_code'='FORBIDDEN','outscope caller must not cancel: '||r::text;
 raise notice 'PASS cancellation outscope denied';
end $$;
reset role;
rollback to outscope;release savepoint outscope;
do $$begin
 assert (select hash from planning_before)=(select md5(jsonb_agg(to_jsonb(p)order by id)::text)from public.vmp_plan_items p),'guard tests preserve VMP after rollback';
 assert (select count(*)from public.audit_logs where table_name='vmp_work_plans')-(select n from planning_audit_before)=5,'denials add no audit';
end $$;
rollback;
