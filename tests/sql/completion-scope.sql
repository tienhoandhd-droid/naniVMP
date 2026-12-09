\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
do $$ begin assert current_database()='vmp_completion_scope_20261209','clone only';
 assert exists(select 1 from information_schema.columns where table_schema='public' and table_name='vmp_plan_items' and column_name='completion_scope'),'missing completion scope storage'; end $$;
create temp table scope_fixture as select p.validation_code,p.id,
 (select id from public.profiles where public.vmp_business_role(id)='admin' and public.vmp_is_active_session(id) limit 1) actor
 from public.vmp_plan_items p where p.validation_code='PX-TD-002/2026.01-PV';
update public.vmp_plan_items set status_protocol='completed',actual_protocol_date='2026-11-01',
 status_validation='not_started',actual_validation_date=null,status_report='not_started',actual_report_date=null,
 status_vmp='in_progress',status_vmp_text='Hoàn thành',actual_vmp_date=null where id=(select id from scope_fixture);
update public.vmp_plan_items set status_vmp_text='Hoàn thành' where id=(select id from scope_fixture);
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from scope_fixture),'role','authenticated','aal','aal2')::text,true);
do $test$
declare c text; v int; r jsonb; s jsonb; original jsonb; denied boolean; audit_count int;
begin
 select validation_code into c from scope_fixture;
 select version into v from public.vmp_plan_items where validation_code=c;
 s:='{"confirmed":true,"rows":[{"id":"A","area":"B2","line":"1","excluded_reason":"","validation_date":"2026-11-02","report_date":"2026-11-03","vmp_date":"2026-11-04"},{"id":"B","area":"B3","line":"2","excluded_reason":"","validation_date":null,"report_date":null,"vmp_date":null}]}';
 r:=public.rpc_save_completion_scope(c,s,v,'Xác nhận đủ B2/B3; B2 đã xong');
 assert r->>'ok'='true','create scope: '||r::text;
 select version into v from public.vmp_plan_items where validation_code=c;
 assert (select actual_vmp_date is null and status_vmp<>'completed' from public.vmp_plan_items where validation_code=c),'1/2 must not finish';
 assert (select status_vmp_text<>'Hoàn thành' from public.vmp_plan_items where validation_code=c),'stale legacy text normalized even when enum unchanged';
 assert public.rpc_get_completion_scope(c)->'scope'=s,'readback';
 original:=(select to_jsonb(p) from public.vmp_plan_items p where validation_code=c);
 r:=public.rpc_save_completion_scope(c,s,v-1,'stale'); assert r->>'code'='version_conflict','stale overwrite';
 r:=public.rpc_save_completion_scope(c,s,v,' '); assert r->>'ok'='false','reason required';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,vmp_date}','"2026-11-05"'),v,'Thiếu bước trước');
 assert r->>'ok'='false','date chain';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,0,validation_date}','"2026-02-30"'),v,'invalid');
 assert r->>'ok'='false','invalid calendar';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,0,vmp_date}','"2099-01-01"'),v,'future');
 assert r->>'ok'='false','future rejected';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,excluded_reason}',to_jsonb(E'\t\n'::text)),v,'whitespace exclusion');
 assert r->>'ok'='false','whitespace cannot exclude incomplete site';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,excluded_reason}',to_jsonb(chr(160))),v,'NBSP exclusion');
 assert r->>'ok'='false','NBSP cannot exclude incomplete site';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,id}','"A"'),v,'duplicate');
 assert r->>'ok'='false','duplicate id rejected';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows}',jsonb_build_array(s->'rows'->0)),v,'remove incomplete');
 assert r->>'ok'='false','cannot remove scope';
 assert original=(select to_jsonb(p) from public.vmp_plan_items p where validation_code=c),'failed writes changed item';
 r:=public.rpc_update_progress(c,'{"status_vmp":"completed","actual_vmp_date":"2026-11-04"}','bypass',null,v);
 assert r->>'ok'='false','direct completion blocked';
 assert original=(select to_jsonb(p) from public.vmp_plan_items p where validation_code=c),'bypass changed item';
 s:=jsonb_set(s,'{rows,1,validation_date}','"2026-11-03"');
 s:=jsonb_set(s,'{rows,1,report_date}','"2026-11-04"');
 s:=jsonb_set(s,'{rows,1,vmp_date}','"2026-11-05"');
 r:=public.rpc_save_completion_scope(c,s,v,'B3 đã hoàn thành đủ'); assert r->>'ok'='true','complete: '||r::text;
 assert (select status_vmp='completed' and actual_vmp_date='2026-11-05' from public.vmp_plan_items where validation_code=c),'all dates aggregate max';
 select version into v from public.vmp_plan_items where validation_code=c;
 s:=jsonb_set(s,'{rows,1,excluded_reason}','"Không áp dụng theo QA"');
 r:=public.rpc_save_completion_scope(c,s,v,'Xác nhận ngoại lệ B3'); assert r->>'ok'='true','exclude: '||r::text;
 assert (select actual_vmp_date='2026-11-04' from public.vmp_plan_items where validation_code=c),'excluded does not drive max';
 select version into v from public.vmp_plan_items where validation_code=c;
 s:=jsonb_set(s,'{rows,0,excluded_reason}','"Không áp dụng theo QA"');
 r:=public.rpc_save_completion_scope(c,s,v,'Xác nhận cả hai không áp dụng'); assert r->>'ok'='true','all excluded save';
 assert (select status_vmp<>'completed' and actual_vmp_date is null from public.vmp_plan_items where validation_code=c),'zero required is not complete';
 assert exists(select 1 from public.audit_logs where table_name='vmp_plan_items' and validation_code=c and 'completion_scope'=any(changed_fields) and change_reason='B3 đã hoàn thành đủ' and old_data->'completion_scope' is distinct from new_data->'completion_scope'),'scope audited';
 -- Caller with missing/inactive session cannot read/write or obtain scope.
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 denied:=false; begin perform public.rpc_get_completion_scope(c); exception when insufficient_privilege then denied:=true; end;
 assert denied,'missing session read';
 r:=public.rpc_save_completion_scope(c,s,v,'missing session'); assert r->>'ok'='false','missing session write';
 raise notice 'PASS scope aggregation, dates, stale, audit, bypass, session';
end $test$;
do $$ begin
 assert not has_function_privilege('anon','public.rpc_get_completion_scope(text)','execute'),'anon read';
 assert not has_function_privilege('anon','public.rpc_save_completion_scope(text,jsonb,integer,text)','execute'),'anon write';
 assert not exists(select 1 from public.vmp_unfiltered_security_definer_item_readers() where signature in('rpc_get_completion_scope(text)','rpc_save_completion_scope(text,jsonb,integer,text)')),'inventory';
end $$;
-- Real authenticated role: workshop date-only edit, no roster/report writes.
create temp table scope_staff as
select f.id person_id,f.user_id actor,s.* from public.vmp_performers f
cross join public.vmp_source_objects s
where public.vmp_business_role(f.user_id)='workshop_staff' and f.is_active
and s.object_code='PX-TD-002' and s.is_active limit 1;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from scope_fixture),'role','authenticated','aal','aal2')::text,true);
update public.vmp_source_workshop_scope_grants set is_active=false where performer_id=(select person_id from scope_staff);
insert into public.vmp_source_workshop_scope_grants(performer_id,department,department_key,area_code,area_key,line,line_key,valid_from,is_active,version,change_reason)
select person_id,department,public.vmp_source_scope_key(department),area_code,public.vmp_source_scope_key(area_code),line,public.vmp_source_scope_key(line),now(),true,1,'Scope rollback fixture' from scope_staff;
insert into public.vmp_item_assignments(validation_code,performer_id,user_id,staff_name,assignment_kind,source,assignment_role,is_active,change_reason)
select sf.validation_code,ss.person_id,ss.actor,'Scope workshop fixture','equipment_department','equipment_manager',null,true,'Scope fixture'
from scope_fixture sf cross join scope_staff ss where not exists(select 1 from public.vmp_item_assignments a where a.performer_id=ss.person_id and a.validation_code=sf.validation_code and a.is_active and a.assignment_kind='equipment_department');
update public.vmp_plan_items set completion_scope='{"confirmed":true,"rows":[{"id":"A","area":"B2","line":"1","excluded_reason":"","validation_date":"2026-11-02","report_date":"2026-11-03","vmp_date":"2026-11-04"},{"id":"B","area":"B3","line":"2","excluded_reason":"","validation_date":null,"report_date":null,"vmp_date":null}]}'
where id=(select id from scope_fixture);
grant select on scope_staff,scope_fixture to authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select actor from scope_staff),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $staff$
declare c text; d jsonb; s jsonb; r jsonb; v int;
begin
 select validation_code into c from scope_fixture;
 d:=public.rpc_get_completion_scope(c); s:=d->'scope';v:=(d->>'version')::int;
 assert d->'editable_fields'='["actual_validation_date"]'::jsonb,'workshop exact date-only grant';
 assert d->>'can_configure'='false','workshop cannot configure';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,validation_date}','"2026-11-03"'),v,'Nhập ngày đo B3');
 assert r->>'ok'='true','workshop scoped date: '||r::text;
 s:=r->'scope';v:=(r->>'version')::int;
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,report_date}','"2026-11-04"'),v,'Forbidden report');
 assert r->>'code'='forbidden','workshop cannot edit report';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,excluded_reason}','"Bypass missing VMP"'),v,'Forbidden exclusion');
 assert r->>'code'='forbidden','workshop cannot exclude';
 r:=public.rpc_save_completion_scope(c,jsonb_set(s,'{rows,1,area}','"Another place"'),v,'Forbidden roster');
 assert r->>'code'='forbidden','workshop cannot rename';
 assert public.rpc_get_completion_scope(c)->'scope'=s,'forbidden edits atomic';
 raise notice 'PASS authenticated workshop date-only, report/exclusion/roster denial';
end $staff$;
reset role;
update public.vmp_source_workshop_scope_grants set is_active=false where performer_id=(select person_id from scope_staff);
set local role authenticated;
do $revoked$
declare denied boolean:=false; c text; r jsonb;
begin
 select validation_code into c from scope_fixture;
 begin perform public.rpc_get_completion_scope(c); exception when insufficient_privilege then denied:=true; end;
 assert denied,'revoked scope read denied';
 r:=public.rpc_save_completion_scope(c,'{}',1,'Revoked write');
 assert r->>'code'='forbidden','revoked scope write denied';
 raise notice 'PASS revoked scope read/write';
end $revoked$;
reset role;
rollback;
