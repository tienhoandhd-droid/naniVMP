-- Additive monthly/weekly coordination. Never modifies VMP progress or deadlines.
begin;
set local lock_timeout='5s';
-- The inventory update below is an exact additive edit of the reviewed baseline.
do $preflight$ begin
 if md5(pg_get_functiondef('public.vmp_unfiltered_security_definer_item_readers()'::regprocedure))
    <> '0d8866833a5dafbddf6bc21fe56a844f' then
   raise exception 'PLANNING_PREFLIGHT: security reader inventory changed; review before applying';
 end if;
end $preflight$;
create table public.vmp_work_plans (
 id uuid primary key default gen_random_uuid(),
 plan_item_id text not null references public.vmp_plan_items(id) on update cascade,
 period_kind text not null check(period_kind in ('month','week')),
 period_start date not null check(period_start between date '1999-12-27' and date '2200-12-31'),
 scheduled_on date not null,
 stage text not null check(stage in ('protocol','validation','report','vmp')),
 objective text not null check(length(btrim(objective)) between 1 and 2000),
 assignee_id uuid not null references public.vmp_performers(id),
 version integer not null default 1 check(version>0),
 created_by uuid not null references auth.users(id),
 updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(period_kind,period_start,plan_item_id),
 check((period_kind='month' and extract(day from period_start)=1
        and scheduled_on>=period_start and scheduled_on<(period_start+interval '1 month')::date)
    or (period_kind='week' and extract(isodow from period_start)=1
        and scheduled_on between period_start and period_start+6))
);
alter table public.vmp_work_plans enable row level security;
revoke all on public.vmp_work_plans from public,anon,authenticated;

-- Preserve all existing screen permissions and add only the new screen.
alter table public.vmp_screen_permissions drop constraint vmp_screen_permissions_screen_id_check;
alter table public.vmp_screen_permissions add constraint vmp_screen_permissions_screen_id_check
 check(screen_id=any(array['today','overview','timeline','alerts','risk','progress','inventory','source',
 'workload','reports','rules','people','health','audit','accounts','admin','phanquyen','planning']));
-- Planning capabilities participate in the existing authorization watermark.
create trigger vmp_authorization_revision_planning_insert
 after insert on public.vmp_screen_permissions for each row when(new.screen_id='planning')
 execute function public.vmp_touch_authorization_revision();
create trigger vmp_authorization_revision_planning_delete
 after delete on public.vmp_screen_permissions for each row when(old.screen_id='planning')
 execute function public.vmp_touch_authorization_revision();
create trigger vmp_authorization_revision_planning_update
 after update of business_role,screen_id,can_view,data_scope,actions on public.vmp_screen_permissions
 for each row when((old.screen_id='planning' or new.screen_id='planning')
 and (old.business_role,old.screen_id,old.can_view,old.data_scope,old.actions)
 is distinct from (new.business_role,new.screen_id,new.can_view,new.data_scope,new.actions))
 execute function public.vmp_touch_authorization_revision();
insert into public.vmp_screen_permissions(business_role,screen_id,can_view,data_scope,actions)
 select business_role,'planning',can_view,data_scope,
 case when not can_view then '{}'::text[]
 when business_role in ('admin','qa_manager') then array['view','edit'] else array['view'] end
 from public.vmp_screen_permissions where screen_id='progress';

create function public.vmp_work_plan_period(p_kind text,p_anchor date)
returns daterange language plpgsql immutable set search_path=public,pg_temp as $$
declare first_day date;
begin
 if p_kind is null or p_kind not in ('month','week') or p_anchor is null
    or p_anchor not between date '2000-01-01' and date '2200-12-31' then
   raise exception using errcode='22023',message='Kỳ kế hoạch không hợp lệ.';
 end if;
 first_day:=case when p_kind='month' then date_trunc('month',p_anchor)::date
                 else p_anchor-(extract(isodow from p_anchor)::int-1) end;
 return daterange(first_day,case when p_kind='month' then (first_day+interval '1 month')::date else first_day+7 end,'[)');
end $$;
revoke all on function public.vmp_work_plan_period(text,date) from public,anon,authenticated;

create function public.rpc_get_work_planning(p_kind text,p_anchor date)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare period daterange; can_edit boolean; result jsonb; today date:=(now() at time zone 'Asia/Bangkok')::date;
begin
 if auth.uid() is null or public.vmp_is_active_session(auth.uid()) is not true
 or not exists(select 1 from public.vmp_screen_permissions where screen_id='planning'
   and business_role=public.vmp_business_role(auth.uid()) and can_view) then
   raise exception using errcode='42501',message='Không có quyền xem kế hoạch.';
 end if;
 period:=public.vmp_work_plan_period(p_kind,p_anchor);
 select public.vmp_business_role(auth.uid()) in ('admin','qa_manager') and 'edit'=any(actions)
 into can_edit from public.vmp_screen_permissions where screen_id='planning'
 and business_role=public.vmp_business_role(auth.uid());
 with visible as materialized (
  select p.* from public.vmp_plan_items p
  join public.vmp_can_view_item_codes(auth.uid()) allowed on allowed.validation_code=p.validation_code
  where p.is_active and p.item_state='active'
 ), entries as materialized (
  select w.*,f.performer_name assignee_name from public.vmp_work_plans w
  join visible v on v.id=w.plan_item_id
  join public.vmp_performers f on f.id=w.assignee_id
  where (w.period_kind=p_kind and w.period_start=lower(period))
   or (p_kind='week' and w.period_kind='month'
       and w.period_start<=upper(period)-1 and (w.period_start+interval '1 month')::date>lower(period))
   or (w.scheduled_on<lower(period)
       and public.vmp_canonical_item_status(v,today)<>'done'
       and case w.stage
         when 'protocol' then v.actual_protocol_date is null and coalesce(v.status_protocol::text,'not_started')<>'completed'
         when 'validation' then v.actual_validation_date is null and coalesce(v.status_validation::text,'not_started')<>'completed'
         when 'report' then v.actual_report_date is null and coalesce(v.status_report::text,'not_started')<>'completed'
         else true end)
 )
 select jsonb_build_object('ok',true,'can_edit',coalesce(can_edit,false),
 'period',jsonb_build_object('kind',p_kind,'start',lower(period),'end',upper(period)-1),
 'activities',coalesce((select jsonb_agg(jsonb_build_object(
  'id',v.id,'code',v.validation_code,'obj',v.object_code,
  'name',coalesce(o.name,v.object_code),'year',v.year,'state',v.item_state,
  'type',v.validation_type,'vtype',v.validation_type,'owner',coalesce(v.owner_name,'Chưa phân công'),
  'support',v.secondary_owner,'dlVmp',v.deadline_vmp,'target',v.deadline_vmp,
  'st',public.vmp_canonical_item_status(v,today)::text,
  'actProtocol',v.actual_protocol_date,'actValidation',v.actual_validation_date,
  'actReport',v.actual_report_date,'actVmp',v.actual_vmp_date,
  '_raw',jsonb_build_object('status_protocol',v.status_protocol,'status_validation',v.status_validation,
    'status_report',v.status_report,'status_vmp',v.status_vmp,
    'owner_person_id',v.owner_person_id,'support_person_id',v.support_person_id)
 ) order by v.validation_code) from visible v left join public.vmp_objects o on o.code=v.object_code),'[]'::jsonb),
 'entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.scheduled_on,e.id) from entries e),'[]'::jsonb),
 'people',case when can_edit then coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.performer_name)
   order by f.performer_name,f.id) from public.vmp_performers f
   where f.is_active and f.user_id is not null and public.vmp_is_active_session(f.user_id)),'[]'::jsonb) else '[]'::jsonb end
 ) into result;
 return result;
end $$;

create function public.rpc_save_work_plan(p_plan_item_id text,p_kind text,p_anchor date,
 p_scheduled_on date,p_stage text,p_objective text,p_assignee_id uuid,p_expected_version integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare period daterange; item public.vmp_plan_items; old_row public.vmp_work_plans;
 new_row public.vmp_work_plans; assignee public.vmp_performers;
begin
 if auth.uid() is null or public.vmp_is_active_session(auth.uid()) is not true
 or public.vmp_business_role(auth.uid()) not in ('admin','qa_manager')
 or not exists(select 1 from public.vmp_screen_permissions where screen_id='planning'
   and business_role=public.vmp_business_role(auth.uid()) and can_view and 'edit'=any(actions)) then
  return jsonb_build_object('ok',false,'error_code','FORBIDDEN','error','Không có quyền lập kế hoạch.');
 end if;
 begin period:=public.vmp_work_plan_period(p_kind,p_anchor);
 exception when invalid_parameter_value then
  return jsonb_build_object('ok',false,'error_code','INVALID_INPUT','error','Kỳ kế hoạch không hợp lệ.');
 end;
 if p_scheduled_on is null or not(period @> p_scheduled_on)
 or p_stage is null or p_stage not in ('protocol','validation','report','vmp')
 or p_objective is null or length(btrim(p_objective)) not between 1 and 2000
 or p_reason is null or length(btrim(p_reason)) not between 1 and 1000
 or p_assignee_id is null or p_expected_version is null or p_expected_version<0 then
  return jsonb_build_object('ok',false,'error_code','INVALID_INPUT','error','Kiểm tra ngày trong kỳ, mục tiêu, người thực hiện và lý do.');
 end if;
 -- Lock one VMP item as a coordination mutex: serializes duplicate creates and
 -- existing-item retirement without changing any VMP field.
 select * into item from public.vmp_plan_items where id=p_plan_item_id for update;
 if not found or not item.is_active or item.item_state<>'active'
 or not exists(select 1 from public.vmp_can_view_item_codes(auth.uid()) v where v.validation_code=item.validation_code) then
  return jsonb_build_object('ok',false,'error_code','FORBIDDEN','error','Hạng mục không còn trong phạm vi lập kế hoạch.');
 end if;
 select * into assignee from public.vmp_performers where id=p_assignee_id and is_active for share;
 if not found or assignee.user_id is null or public.vmp_is_active_session(assignee.user_id) is not true
 or not exists(select 1 from public.vmp_can_view_item_codes(assignee.user_id) v where v.validation_code=item.validation_code) then
  return jsonb_build_object('ok',false,'error_code','INVALID_INPUT','error','Người thực hiện phải đang hoạt động và có quyền xem hạng mục này.');
 end if;
 select * into old_row from public.vmp_work_plans
 where period_kind=p_kind and period_start=lower(period) and plan_item_id=p_plan_item_id for update;
 if coalesce(old_row.version,0)<>p_expected_version then
  return jsonb_build_object('ok',false,'error_code','CONFLICT','error','Kế hoạch đã thay đổi. Tải lại để xem bản mới trước khi sửa.',
   'current_version',coalesce(old_row.version,0));
 end if;
 if old_row.id is null then
  insert into public.vmp_work_plans(plan_item_id,period_kind,period_start,scheduled_on,stage,objective,assignee_id,created_by,updated_by)
  values(p_plan_item_id,p_kind,lower(period),p_scheduled_on,p_stage,btrim(p_objective),p_assignee_id,auth.uid(),auth.uid()) returning * into new_row;
 else
  update public.vmp_work_plans set scheduled_on=p_scheduled_on,stage=p_stage,objective=btrim(p_objective),
   assignee_id=p_assignee_id,version=version+1,updated_by=auth.uid(),updated_at=now()
  where id=old_row.id returning * into new_row;
 end if;
 insert into public.audit_logs(id,user_id,action,table_name,record_id,validation_code,old_data,new_data,change_reason,source,effective_business_role)
 values(gen_random_uuid(),auth.uid(),case when old_row.id is null then 'INSERT'::public.audit_action else 'UPDATE'::public.audit_action end,
 'vmp_work_plans',new_row.id::text,item.validation_code,
 case when old_row.id is null then null else to_jsonb(old_row) end,to_jsonb(new_row),btrim(p_reason),'web',public.vmp_business_role(auth.uid()));
 return jsonb_build_object('ok',true,'entry',to_jsonb(new_row)||jsonb_build_object('assignee_name',assignee.performer_name));
end $$;
revoke all on function public.rpc_get_work_planning(text,date) from public,anon,authenticated;
revoke all on function public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.rpc_get_work_planning(text,date) to authenticated;
grant execute on function public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text) to authenticated;
-- Retain the security inventory; add only the two reviewed planning RPCs.
CREATE OR REPLACE FUNCTION public.vmp_unfiltered_security_definer_item_readers()
 RETURNS TABLE(signature text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with allowed(signature,reason) as (
    values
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

notify pgrst,'reload schema';
commit;
