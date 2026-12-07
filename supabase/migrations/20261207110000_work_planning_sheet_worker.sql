-- Dedicated privileged bridge: web owns plans, Google Sheets owns schedule replies only.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$ begin
 if md5(pg_get_functiondef('public.vmp_unfiltered_security_definer_item_readers()'::regprocedure))<>'859db717531fa70bfb2e7e02e3904111' then
  raise exception 'PLANNING_SHEET_INVENTORY_CHANGED';
 end if;
 if to_regclass('public.vmp_planning_sheet_config') is not null then
  raise exception 'PLANNING_SHEET_WORKER_ALREADY_PRESENT: do not replay';
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public'
   and table_name='vmp_work_plans' and column_name='proposed_schedule') then
  raise exception 'PLANNING_SHEET_FIELDS_MISSING';
 end if;
end $$;
create table public.vmp_planning_sheet_config (
 singleton boolean primary key default true check(singleton),
 spreadsheet_id text not null check(spreadsheet_id ~ '^[A-Za-z0-9_-]{15,120}$'),
 actor_id uuid not null references public.profiles(id),
 enabled boolean not null default false,
 lease_token uuid,
 lease_until timestamptz,
 snapshot jsonb not null default '{}'::jsonb,
 ingest_hash text,
 ingest_rows jsonb,
 dispatch_at timestamptz,
 dispatch_requests jsonb,
 last_attempt_at timestamptz,
 last_success_at timestamptz,
 last_error text,
 check ((lease_token is null)=(lease_until is null)),
 check ((dispatch_at is null)=(dispatch_requests is null)),
 check (dispatch_at is null or (lease_token is not null
   and spreadsheet_id=snapshot->>'spreadsheet_id' and actor_id::text=snapshot->>'actor_id'))
);
alter table public.vmp_planning_sheet_config enable row level security;
revoke all on public.vmp_planning_sheet_config from public,anon,authenticated,service_role;

create function public.vmp_planning_sheet_actor_allowed(p_actor uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.vmp_is_active_session(p_actor)
 and public.vmp_business_role(p_actor) in ('admin','qa_manager')
 and exists(select 1 from public.vmp_screen_permissions
   where screen_id='planning' and business_role=public.vmp_business_role(p_actor)
   and can_view and 'edit'=any(actions));
$$;

create function public.vmp_planning_sheet_start()
returns setof jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.vmp_planning_sheet_config;token uuid:=gen_random_uuid();day date;d jsonb;
 snaps jsonb:='[]';all_entries jsonb:='[]';rows jsonb;acts jsonb;outbound jsonb;
 old_claims text:=current_setting('request.jwt.claims',true);
begin
 select * into c from public.vmp_planning_sheet_config where singleton for update skip locked;
 if not found or not c.enabled or c.dispatch_at is not null or c.lease_until>clock_timestamp() then return;end if;
 if not public.vmp_planning_sheet_actor_allowed(c.actor_id) then
  update public.vmp_planning_sheet_config set last_error='Tài khoản kết nối không còn quyền điều phối kế hoạch.',last_attempt_at=now() where singleton;
  return;
 end if;
 if (select count(*) from public.vmp_work_plans w join public.vmp_plan_items p on p.id=w.plan_item_id
     join public.vmp_can_view_item_codes(c.actor_id) v on v.validation_code=p.validation_code
     where w.period_kind='week' and p.is_active and p.item_state='active')>5000 then
  raise exception 'PLANNING_SHEET_ROW_LIMIT';
 end if;
 -- The service acts for a configured principal; it does not assert MFA or a browser session.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c.actor_id,'role','authenticated')::text,true);
 for day in select distinct w.period_start from public.vmp_work_plans w
   join public.vmp_plan_items p on p.id=w.plan_item_id
   join public.vmp_can_view_item_codes(c.actor_id) v on v.validation_code=p.validation_code
   where w.period_kind='week' and p.is_active and p.item_state='active' order by w.period_start loop
  if jsonb_array_length(snaps)>=200 then raise exception 'PLANNING_SHEET_WEEK_LIMIT';end if;
  d:=public.rpc_get_work_planning('week',greatest(date '2000-01-01',least(day+3,date '2200-12-31')));
  select coalesce(jsonb_agg(e order by e->>'scheduled_on',e->>'id'),'[]') into rows
    from jsonb_array_elements(d->'entries') e
    where e->>'period_kind'='week' and e->>'period_start'=day::text;
  select coalesce(jsonb_agg(a||jsonb_build_object('dept',o.department,'area',o.area)),'[]') into acts
    from jsonb_array_elements(d->'activities') a left join public.vmp_objects o on o.code=a->>'obj'
    where exists(select 1 from jsonb_array_elements(rows) e where e->>'plan_item_id'=a->>'id');
  snaps:=snaps||jsonb_build_array(jsonb_build_object('period',jsonb_build_object('kind','week','start',day,'end',day+6),
    'snapshot',jsonb_build_object('activities',acts,'entries',rows,'people','[]'::jsonb,'can_edit',false)));
  select all_entries||coalesce(jsonb_agg(e||jsonb_build_object('code',p.validation_code)),'[]') into all_entries
    from jsonb_array_elements(rows) e join public.vmp_plan_items p on p.id=e->>'plan_item_id';
 end loop;
 if jsonb_array_length(all_entries)>5000 then raise exception 'PLANNING_SHEET_ROW_LIMIT';end if;
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 outbound:=jsonb_build_object('run_id',token,'spreadsheet_id',c.spreadsheet_id,'actor_id',c.actor_id,
  'expires_at',clock_timestamp()+interval '10 minutes','generated_at',clock_timestamp(),'entries',all_entries,'snapshots',snaps);
 update public.vmp_planning_sheet_config set lease_token=token,lease_until=(outbound->>'expires_at')::timestamptz,
   snapshot=outbound,ingest_hash=null,ingest_rows=null,last_attempt_at=now(),last_error=null where singleton;
 return next outbound;
exception when others then
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);raise;
end $$;

create function public.vmp_planning_sheet_ingest(p_run_id uuid,p_spreadsheet_id text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.vmp_planning_sheet_config;r jsonb;e jsonb;row_before public.vmp_work_plans;
 row_after public.vmp_work_plans;n integer:=0;code text;claimed text;
begin
 select * into c from public.vmp_planning_sheet_config where singleton for update;
 if not found or not c.enabled or c.lease_token is distinct from p_run_id
 or c.lease_until<=clock_timestamp() or c.spreadsheet_id is distinct from p_spreadsheet_id
 or c.spreadsheet_id is distinct from c.snapshot->>'spreadsheet_id'
 or c.actor_id::text is distinct from c.snapshot->>'actor_id'
 or not public.vmp_planning_sheet_actor_allowed(c.actor_id) then
  return jsonb_build_object('ok',false,'error_code','FORBIDDEN');
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>5000 then
  return jsonb_build_object('ok',false,'error_code','INVALID_INPUT');
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) x group by x->>'id' having count(*)>1) then
  return jsonb_build_object('ok',false,'error_code','DUPLICATE');
 end if;
 -- Validate the complete payload before changing any row.
 for r in select * from jsonb_array_elements(p_rows) loop
  select x into e from jsonb_array_elements(c.snapshot->'entries') x where x->>'id'=r->>'id';
  if not found or e->>'cancelled_at' is not null
  or jsonb_typeof(r->'value') is distinct from 'string' or length(r->>'value')>500
  or jsonb_typeof(r->'confirmation_required') is distinct from 'string' or length(r->>'confirmation_required')>500
  or jsonb_typeof(r->'agreement') is distinct from 'string' or length(r->>'agreement')>500
  or e->>'code' is distinct from r->>'code' or e->>'period_start' is distinct from r->>'week'
  or e->>'version' is distinct from r->>'version'
  or (select count(*) from jsonb_object_keys(r))<>7 then
   return jsonb_build_object('ok',false,'error_code','INVALID_INPUT');
  end if;
 end loop;
 -- Validate EVERY outbound row, including when no Sheet cells changed, before authorizing a Google write.
 -- The fixed lock order matches the core web writer and prevents stale/out-of-scope exports.
 for e in select * from jsonb_array_elements(c.snapshot->'entries') order by value->>'plan_item_id',value->>'id' loop
  perform 1 from public.vmp_plan_items p join public.vmp_can_view_item_codes(c.actor_id) v on v.validation_code=p.validation_code
   where p.id=e->>'plan_item_id' and p.validation_code=e->>'code' and p.is_active and p.item_state='active' for update of p;
  if not found then raise exception 'PLANNING_SHEET_SCOPE_CHANGED';end if;
  select * into row_before from public.vmp_work_plans where id=(e->>'id')::uuid for update;
  if not found or row_before.version<>(e->>'version')::integer
  or row_before.plan_item_id is distinct from e->>'plan_item_id'
  or row_before.period_kind<>'week' or row_before.period_start::text is distinct from e->>'period_start'
  or to_jsonb(row_before)->'cancelled_at' is distinct from e->'cancelled_at' then
   raise exception 'PLANNING_SHEET_PLAN_CHANGED';
  end if;
 end loop;
 -- Same run can only ingest one immutable payload. Retries cannot replay older content over a newer response.
 if c.ingest_hash is not null then
  if c.ingest_hash=md5(p_rows::text) then return jsonb_build_object('ok',true,'updated',0,'replayed',true);end if;
  return jsonb_build_object('ok',false,'error_code','REPLAY_CHANGED');
 end if;
 for r in select * from jsonb_array_elements(p_rows) order by value->>'id' loop
  select * into row_before from public.vmp_work_plans where id=(r->>'id')::uuid;
  if row_before.proposed_schedule is distinct from r->>'value'
  or row_before.confirmation_required is distinct from r->>'confirmation_required'
  or row_before.agreement is distinct from r->>'agreement' then
   update public.vmp_work_plans set proposed_schedule=r->>'value',confirmation_required=r->>'confirmation_required',
    agreement=r->>'agreement',schedule_updated_at=clock_timestamp()
    where id=row_before.id returning * into row_after;
   insert into public.audit_logs(id,user_id,action,table_name,record_id,validation_code,
     old_data,new_data,change_reason,source,effective_business_role)
   values(gen_random_uuid(),c.actor_id,'UPDATE'::public.audit_action,'vmp_work_plans',row_after.id::text,r->>'code',
     to_jsonb(row_before),to_jsonb(row_after),'Nhận lịch dự kiến từ Google Sheets; lượt '||p_run_id::text,
     'google_sheets',public.vmp_business_role(c.actor_id));
   n:=n+1;
  end if;
 end loop;
 if c.lease_until<=clock_timestamp() then raise exception 'PLANNING_SHEET_LEASE_EXPIRED';end if;
 update public.vmp_planning_sheet_config set ingest_hash=md5(p_rows::text),ingest_rows=p_rows where singleton;
 return jsonb_build_object('ok',true,'updated',n);
exception when raise_exception then
 return jsonb_build_object('ok',false,'error_code','CONFLICT','error','Kế hoạch hoặc quyền đã đổi; thử lại lượt kế tiếp.');
end $$;

-- Authorize one external batch, then fence takeover until its outcome is known.
-- An HTTP timeout is ambiguous: finish(false) must leave this marker intact.
create function public.vmp_planning_sheet_dispatch(p_run_id uuid,p_spreadsheet_id text,p_requests jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.vmp_planning_sheet_config;validated jsonb;
begin
 select * into c from public.vmp_planning_sheet_config where singleton for update;
 if not found or not c.enabled or c.lease_token is distinct from p_run_id
 or c.dispatch_at is not null or c.ingest_hash is null or c.ingest_rows is null
 or c.lease_until<=clock_timestamp()+interval '90 seconds'
 or c.spreadsheet_id is distinct from p_spreadsheet_id
 or c.spreadsheet_id is distinct from c.snapshot->>'spreadsheet_id'
 or c.actor_id::text is distinct from c.snapshot->>'actor_id'
 or not public.vmp_planning_sheet_actor_allowed(c.actor_id) then
  return jsonb_build_object('ok',false,'error_code','DISPATCH_DENIED');
 end if;
 if jsonb_typeof(p_requests) is distinct from 'array' or jsonb_array_length(p_requests)=0
 or jsonb_array_length(p_requests)>100000 or octet_length(p_requests::text)>8388608 then
  return jsonb_build_object('ok',false,'error_code','INVALID_INPUT');
 end if;
 -- Replay validation rechecks every scoped outbound version under the writer's lock order.
 validated:=public.vmp_planning_sheet_ingest(p_run_id,p_spreadsheet_id,c.ingest_rows);
 if validated->>'ok' is distinct from 'true' then return validated;end if;
 update public.vmp_planning_sheet_config set dispatch_at=clock_timestamp(),dispatch_requests=p_requests where singleton;
 return jsonb_build_object('ok',true);
end $$;

create function public.vmp_planning_sheet_finish(p_run_id uuid,p_success boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.vmp_planning_sheet_config;
begin
 select * into c from public.vmp_planning_sheet_config where singleton for update;
 if not found or c.lease_token is distinct from p_run_id or c.lease_until<=clock_timestamp()
 or not c.enabled or not public.vmp_planning_sheet_actor_allowed(c.actor_id)
 or c.spreadsheet_id is distinct from c.snapshot->>'spreadsheet_id'
 or c.actor_id::text is distinct from c.snapshot->>'actor_id' then
  return jsonb_build_object('ok',false,'error_code','FORBIDDEN');
 end if;
 if p_success is not true and c.dispatch_at is not null then
  update public.vmp_planning_sheet_config set last_error='Chưa xác định được kết quả cập nhật Google Sheets; cần đối soát trước khi tiếp tục.' where singleton;
  return jsonb_build_object('ok',false,'error_code','DISPATCH_UNCERTAIN');
 end if;
 if p_success is true and c.ingest_hash is null then return jsonb_build_object('ok',false,'error_code','NOT_INGESTED');end if;
 update public.vmp_planning_sheet_config set lease_token=null,lease_until=null,snapshot='{}',ingest_hash=null,ingest_rows=null,dispatch_at=null,dispatch_requests=null,
  last_success_at=case when p_success is true then now() else last_success_at end,
  last_error=case when p_success is true then null else 'Chưa đồng bộ được bảng tính. Hệ thống sẽ thử lại.' end where singleton;
 return jsonb_build_object('ok',true);
end $$;

create function public.rpc_work_plan_sheet_status()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c public.vmp_planning_sheet_config;
begin
 if not public.vmp_is_active_session(auth.uid()) or not exists(select 1 from public.vmp_screen_permissions
   where screen_id='planning' and business_role=public.vmp_business_role(auth.uid()) and can_view) then
  raise exception using errcode='42501',message='Không có quyền xem kế hoạch.';
 end if;
 select * into c from public.vmp_planning_sheet_config where singleton;
 return jsonb_build_object('ok',true,'enabled',coalesce(c.enabled,false),'last_success_at',c.last_success_at,
  'last_error',c.last_error,'pending',coalesce(c.lease_until>clock_timestamp(),false),
  'needs_review',coalesce(c.dispatch_at is not null and (c.last_error is not null or c.lease_until<=clock_timestamp()),false));
end $$;

revoke all on function public.vmp_planning_sheet_actor_allowed(uuid) from public,anon,authenticated,service_role;
revoke all on function public.vmp_planning_sheet_start() from public,anon,authenticated,service_role;
revoke all on function public.vmp_planning_sheet_ingest(uuid,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.vmp_planning_sheet_dispatch(uuid,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.vmp_planning_sheet_finish(uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function public.rpc_work_plan_sheet_status() from public,anon,authenticated,service_role;
grant execute on function public.rpc_work_plan_sheet_status() to authenticated;
-- Owner-only workers are invoked through the existing privileged Postgres credential.
CREATE OR REPLACE FUNCTION public.vmp_unfiltered_security_definer_item_readers()
 RETURNS TABLE(signature text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with allowed(signature,reason) as (
    values
      ('vmp_planning_sheet_start()','owner-only configured-principal scoped planning export (20261207110000)'),
      ('vmp_planning_sheet_ingest(uuid,text,jsonb)','owner-only registered workbook/lease/scoped-version schedule-only ingestion (20261207110000)'),
      ('vmp_planning_sheet_dispatch(uuid,text,jsonb)','owner-only registered immutable batch dispatch with durable uncertain-result fence (20261207110000)'),
      ('rpc_cancel_work_plan(uuid,integer,text)',
       'planning coordinator, canonical item scope, versioned audited cancellation (20261204150000)'),
      ('rpc_get_work_planning(text,date)',
       'planning screen and active-session gate; canonical readable-item scope (20261203100000)'),
      ('rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)',
       'planning coordinator gate; readable item/assignee, versioned audited writer (20261203100000)'),
      ('audit_plan_item_changes()','owner trigger audit; no browser result'),
      ('audit_plan_item_changes_v2()','owner trigger audit; no browser result'),
      ('ly_do_khong_sua_duoc(text,uuid)','legacy field-rights helper'),
      ('rpc_alert_context(text,integer)',
       'service alert reader through the rights-filtered visible-item helper'),
      ('vmp_item_rights(uuid,text)','target-item rights resolver'),
      ('rpc_my_editable_progress_rights()','rights-filtered browser result'),
      ('rpc_update_progress__assigned_impl_20260827(text,jsonb,text,jsonb,integer)',
       'owner-only implementation behind the current rights writer'),
      ('rpc_item_permission_preflight()','manager-only completeness check'),
      ('rpc_luat_xem()','manager-only policy metadata'),
      ('rpc_apply_assignments(boolean)','service assignment writer'),
      ('rpc_apply_sheet_sync(text,text,jsonb)','service sync writer'),
      ('rpc_create_plan_item(text,text,integer,integer,jsonb)',
       'manager writer with Source-first locks'),
      ('rpc_delete_plan_item(text,text)','manager soft-delete writer'),
      ('rpc_generate_timeline(integer,boolean)','manager timeline writer'),
      ('rpc_recalc_criticality(boolean)','manager criticality writer'),
      ('rpc_reconcile_orphan_objects(text[])','service repair writer'),
      ('rpc_refresh_computed_status()','service status writer'),
      ('rpc_refresh_source_item_assignments()','service projection repair'),
      ('rpc_register_alert(text,text,text,text,text,text,text)',
       'service alert writer'),
      ('rpc_resolve_missing(text,text,text)','manager missing-item writer'),
      ('rpc_rollback_vmp_sheet_sync(uuid)','service rollback writer'),
      ('rpc_set_item_assignment(uuid,text,text,text,text)',
       'legacy assignment writer'),
      ('rpc_set_item_performer(text,text)','legacy performer writer'),
      ('rpc_item_assignments(text,uuid)','manager assignment reader'),
      ('rpc_set_item_assignment(uuid,text,text,text,text,text,uuid)',
       'manager assignment writer'),
      ('rpc_set_item_performer_by_id(text,uuid,text)',
       'manager performer writer through its reviewed owner delegate'),
      ('rpc_upsert_source_object(text,text,jsonb)','service Source writer'),
      ('rpc_set_item_state(text,text,text)','manager state writer'),
      ('rpc_sync_vmp_sheet_snapshot(text,text,text,jsonb,jsonb)',
       'service snapshot writer'),
      ('rpc_sync_vmp_sheet_snapshot_with_extras(text,text,text,jsonb,jsonb)',
       'service extended snapshot writer'),
      ('rpc_update_progress(text,jsonb,text,jsonb,integer)',
       'rights-filtered browser writer'),
      ('rpc_active_rules()','manager-only catalog rules reader'),
      ('rpc_apply_catalog_change(uuid,text,integer)',
       'manager catalog writer with Source-first locks'),
      ('rpc_preview_catalog_change(uuid)','manager-only pending preview'),
      ('rpc_preview_item_rights(uuid,text)',
       'manager-only explicit item-rights preview'),
      ('rpc_apply_sheet_sync__source_impl_20260828(text,text,jsonb)',
       'owner-only renamed sync implementation'),
      ('rpc_rollback_vmp_sheet_sync__source_impl_20260828(uuid)',
       'owner-only renamed rollback implementation'),
      ('rpc_sync_vmp_sheet_snapshot__source_impl_20260828(text,text,text,jsonb,jsonb)',
       'owner-only renamed snapshot implementation'),
      ('vmp_exact_active_source_for_item(text)',
       'owner-only exact Source relation resolver'),
      ('vmp_guard_active_source_rekey()','owner trigger relation guard'),
      ('vmp_guard_plan_master_rekey()','owner trigger master relation guard'),
      ('vmp_reconcile_source_qa_projection(uuid)',
       'owner-only projection reconciler'),
      ('rpc_cleanup_orphan_source_assignment_resolutions(text)',
       'service assignment repair writer'),
      ('rpc_commit_catalog_import(uuid,text)',
       'manager import writer with Source-first locks'),
      ('rpc_delete_source_object(text,text,text)','service Source writer'),
      ('rpc_export_source_objects(text,text,jsonb,jsonb,integer)',
       'rights-filtered audited browser export'),
      ('rpc_link_item_permission_account(uuid,uuid,text,integer)',
       'manager account-link writer'),
      ('rpc_list_source_objects(text,text,jsonb,jsonb,integer,boolean,uuid)',
       'rights-filtered browser Source reader'),
      ('rpc_resolve_source_item_assignment(uuid,uuid,text)',
       'service assignment resolution writer'),
      ('rpc_save_catalog_object(text,text,jsonb,text,integer)',
       'manager Source writer with atomic access projection'),
      ('rpc_set_source_workshop_scope_grant(uuid,uuid,text,text,text,boolean,text,integer)',
       'manager coverage writer with reason and version checks'),
      ('rpc_source_field_suggestions(text,text,text,jsonb,integer)',
       'manager-only bounded Source suggestions'),
      ('rpc_source_object_facets(text,jsonb)',
       'rights-filtered bounded Source facets'),
      ('rpc_source_workshop_scope_choices(text,text,text,jsonb,integer)',
       'manager-only coverage tuple reader'),
      ('rpc_stage_catalog_import(text,text,text,text,jsonb)',
       'manager-only import staging writer'),
      ('vmp_can_view_source_object(uuid,uuid)',
       'current-actor exact Source predicate with alternate-UID defense'),
      ('vmp_enforce_active_plan_source_relation()',
       'owner trigger enforcing exact active Source relation'),
      ('vmp_lock_source_plan_relations(text[])',
       'owner-only global Source-first lock helper'),
      ('vmp_set_item_assignment_unhardened(uuid,text,text,text,text)',
       'owner-only implementation behind reviewed assignment writers'),
      ('vmp_source_workshop_scope_match(uuid,uuid)',
       'private workshop Source predicate'),
      ('vmp_sync_item_assignments_from_performer()',
       'owner trigger synchronization writer'),
      ('vmp_upsert_source_object_before_person_id(text,text,jsonb)',
       'owner-only legacy Source writer implementation'),
      ('rpc_get_vmp_dashboard(integer,boolean,boolean)',
       'rights-filtered visible-Source dashboard'),
      ('rpc_get_vmp_watermark(integer)',
       'rights-filtered visible-Source cache watermark'),
      ('rpc_source_warnings(integer)',
       'rights-filtered visible-Source warnings'),
      ('vmp_visible_plan_items()',
       'rights-filtered current-actor item relation'),
      ('rpc_catalog_history(jsonb,integer,integer)',
       'admin/qa_manager-only catalog audit history (20260824120000, 20261008150000)'),
      ('rpc_catalog_history_detail(uuid)',
       'admin/qa_manager-only catalog audit detail (20260824120000, 20261008150000)'),
      ('rpc_change_create_plan_item(uuid,integer,text,text,integer)',
       'QA editor plus edit_catalog gate (20261022100000)'),
      ('rpc_change_plan_badges()',
       'QA roles see all; others filtered by vmp_can_view_plan_item (20261022100000)'),
      ('rpc_change_save(uuid,integer,text[],text[],date,text,text)',
       'vmp_change_can_edit: admin/qa_manager/qa_staff only (20261022100000)'),
      ('rpc_check_data_quality(integer)',
       'rights-filtered visible-item quality checks (20261021120000, 20261023150000)'),
      ('rpc_confirm_revalidation_proposal(uuid,text,integer)',
       'vmp_can_manage_revalidation: admin/qa_manager (20260901120000)'),
      ('rpc_due_alerts(integer,integer)',
       'rights-filtered visible-item due alerts (20261021120000, 20261023150000)'),
      ('rpc_export_source_objects__manager_lock_impl_20260901(text,text,jsonb,jsonb,integer)',
       'owner-only export implementation behind manager lock (20260901090000)'),
      ('rpc_refresh_revalidation_proposals(date)',
       'vmp_can_manage_revalidation: admin/qa_manager (20260901120000)'),
      ('rpc_source_supporter_dat(text,uuid,boolean,text)',
       'vmp_can_manage_source_qa_assignment gate (20261017100000)'),
      ('rpc_source_supporters(text)',
       'vmp_can_view_source_object gate (20261017100000)'),
      ('rpc_team_overview_summary(integer)',
       'overview screen gate, counts through vmp_visible_plan_items (20260829150000, 20260831180000)'),
      ('vmp_can_view_item_codes(uuid)',
       'service-only set form of vmp_can_view_item (20261023150000)'),
      ('vmp_can_view_plan_item_codes(uuid)',
       'service-only set form of vmp_can_view_plan_item (20261023150000)'),
      ('vmp_change_can_view(uuid,uuid)',
       'service-only change-request visibility helper (20261022100000)'),
      ('vmp_change_record_json(uuid,uuid,boolean)',
       'service-only change-request projection (20261022100000, 20261022150000)'),
      ('vmp_tl_hang_muc(uuid)',
       'service-only assistant tool, filtered by caller rights (20261023090000)'),
      ('vmp_tl_thiet_bi(uuid,jsonb)',
       'service-only assistant tool, filtered by caller rights (20261023090000)'),
      ('vmp_visible_source_ids(uuid)',
       'service-only set form of vmp_can_view_source_object (20261023120000)'),
      ('vmp_unfiltered_security_definer_item_readers()',
       'service-only executable inventory; self-reference is audited')
  ), candidates as (
    select case
      when procedure.proname like '%\_\_five\_role\_impl\_20260824' escape '\'
        then format('%s(%s)',left(procedure.proname,
          -length('__five_role_impl_20260824')),
          replace(pg_catalog.oidvectortypes(procedure.proargtypes),', ',','))
      else procedure.oid::regprocedure::text
    end signature
    from pg_proc procedure
    join pg_namespace namespace on namespace.oid=procedure.pronamespace
    where namespace.nspname='public' and procedure.prosecdef
      and (pg_get_functiondef(procedure.oid) ilike '%vmp_source_objects%'
        or pg_get_functiondef(procedure.oid) ilike '%vmp_plan_items%'
        or pg_get_functiondef(procedure.oid) ilike '%vmp_item_assignments%')
  )
  select candidate.signature
  from candidates candidate
  left join allowed on allowed.signature=candidate.signature
  where allowed.signature is null
  order by candidate.signature
$function$;


commit;
