-- Opt-in area/line completion; no existing progress or closed records are rewritten.
begin;
set local lock_timeout='5s';
alter table public.vmp_plan_items add column completion_scope jsonb;

-- Match JavaScript String.trim so whitespace cannot become a hidden exclusion.
create function public.vmp_completion_scope_trim(p_text text)
returns text language sql immutable set search_path=public,pg_temp as $$
 select btrim(p_text, E' \t\n\r\f\v'||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))
$$;
revoke all on function public.vmp_completion_scope_trim(text) from public,anon,authenticated;

-- Strict, bounded input and one aggregate used by both the writer and guard.
create function public.vmp_completion_scope_summary(p_scope jsonb,p_protocol date)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare r jsonb; stage text; d date; previous date; key text; result jsonb:='{}';
 n int; completed int; last_date date; ids text[]:='{}'; places text[]:='{}'; place text;
begin
 if jsonb_typeof(p_scope) is distinct from 'object' or p_scope->'confirmed' is distinct from 'true'::jsonb
 or not(p_scope ?& array['confirmed','rows']) or p_scope-array['confirmed','rows']<>'{}'::jsonb
 or jsonb_typeof(p_scope->'rows') is distinct from 'array' then
  raise exception using errcode='22023',message='Cần xác nhận danh sách phạm vi đầy đủ.';
 end if;
 if jsonb_array_length(p_scope->'rows') not between 1 and 100 then
  raise exception using errcode='22023',message='Danh sách cần từ 1 đến 100 khu vực/dây chuyền.';
 end if;
 for r in select value from jsonb_array_elements(p_scope->'rows') loop
  if jsonb_typeof(r) is distinct from 'object'
   or not(r ?& array['id','area','line','excluded_reason','validation_date','report_date','vmp_date'])
   or r-array['id','area','line','excluded_reason','validation_date','report_date','vmp_date']<>'{}'::jsonb then
   raise exception using errcode='22023',message='Thông tin phạm vi không hợp lệ.';
  end if;
  foreach key in array array['id','area','line','excluded_reason'] loop
   if jsonb_typeof(r->key) is distinct from 'string' or length(r->>key)>1000 then
    raise exception using errcode='22023',message='Tên phạm vi hoặc lý do không hợp lệ.';
   end if;
  end loop;
  place:=lower(public.vmp_completion_scope_trim(r->>'area'))||chr(1)||lower(public.vmp_completion_scope_trim(r->>'line'));
  if length(public.vmp_completion_scope_trim(r->>'id')) not between 1 and 100 or length(public.vmp_completion_scope_trim(r->>'area')) not between 1 and 200
   or length(r->>'line')>200 or (r->>'id')=any(ids) or place=any(places) then
   raise exception using errcode='22023',message='Khu vực/dây chuyền bị trùng hoặc thiếu tên.';
  end if;
  ids:=array_append(ids,r->>'id');places:=array_append(places,place);
  if (r->>'excluded_reason')<>'' and public.vmp_completion_scope_trim(r->>'excluded_reason')='' then
   raise exception using errcode='22023',message='Lý do không áp dụng không được chỉ chứa khoảng trắng.';
  end if;
  previous:=p_protocol;
  foreach stage in array array['validation','report','vmp'] loop
   key:=stage||'_date';d:=null;
   if r->key<>'null'::jsonb then
    if jsonb_typeof(r->key) is distinct from 'string' or (r->>key)!~'^\d{4}-\d{2}-\d{2}$'
     or not pg_input_is_valid(r->>key,'date') then
     raise exception using errcode='22023',message='Ngày hoàn thành khu vực phải đúng năm-tháng-ngày.';
    end if;
    d:=(r->>key)::date;
    if d<date '2020-01-01' or d>(now() at time zone 'Asia/Bangkok')::date or previous is null or d<previous then
     raise exception using errcode='22023',message='Ngày hoàn thành phải theo thứ tự đề cương → thẩm định → báo cáo → VMP và không ở tương lai.';
    end if;
   end if;
   previous:=d;
  end loop;
 end loop;
 select count(*) into n from jsonb_array_elements(p_scope->'rows') entry where public.vmp_completion_scope_trim(entry->>'excluded_reason')='';
 foreach stage in array array['validation','report','vmp'] loop
  key:=stage||'_date';
  select count(*) filter(where entry->>key is not null),max((entry->>key)::date)
   into completed,last_date from jsonb_array_elements(p_scope->'rows') entry where public.vmp_completion_scope_trim(entry->>'excluded_reason')='';
  result:=result||jsonb_build_object(stage,jsonb_build_object('done',completed,'total',n,
   'date',case when n>0 and completed=n then last_date end,
   'status',case when n>0 and completed=n then 'completed' when completed>0 then 'in_progress' else 'not_started' end));
 end loop;
 return result;
end $$;
revoke all on function public.vmp_completion_scope_summary(jsonb,date) from public,anon,authenticated;

create function public.vmp_guard_completion_scope()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare summary jsonb; changed boolean;
begin
 if tg_op='UPDATE' and old.completion_scope is not null and new.completion_scope is null then
  raise exception 'Không thể xóa theo dõi phạm vi đã lưu.';
 end if;
 if new.completion_scope is null then return new; end if;
 summary:=public.vmp_completion_scope_summary(new.completion_scope,
  case when new.status_protocol='completed' then new.actual_protocol_date end);
 changed:=tg_op='INSERT' or new.completion_scope is distinct from old.completion_scope;
 if not changed and (
  new.actual_validation_date is distinct from (summary->'validation'->>'date')::date
  or new.actual_report_date is distinct from (summary->'report'->>'date')::date
  or new.actual_vmp_date is distinct from (summary->'vmp'->>'date')::date
  or new.status_validation::text is distinct from summary->'validation'->>'status'
  or new.status_report::text is distinct from summary->'report'->>'status'
  or new.status_vmp::text is distinct from summary->'vmp'->>'status') then
  raise exception 'Tiến độ tổng được tính từ từng khu vực/dây chuyền. Hãy cập nhật trong mục Phạm vi.';
 end if;
 new.status_validation:=(summary->'validation'->>'status')::public.phase_status;
 new.status_report:=(summary->'report'->>'status')::public.phase_status;
 new.status_vmp:=(summary->'vmp'->>'status')::public.phase_status;
 new.actual_validation_date:=(summary->'validation'->>'date')::date;
 new.actual_report_date:=(summary->'report'->>'date')::date;
 new.actual_vmp_date:=(summary->'vmp'->>'date')::date;
 new.status_validation_text:=public.vmp_phase_status_text(new.status_validation);
 new.status_report_text:=public.vmp_phase_status_text(new.status_report);
 new.status_vmp_text:=public.vmp_phase_status_text(new.status_vmp);
 return new;
end $$;
revoke all on function public.vmp_guard_completion_scope() from public,anon,authenticated;
-- Alphabetically before sync_status_text and trg_compute_flags.
create trigger a_completion_scope_guard before insert or update on public.vmp_plan_items
 for each row execute function public.vmp_guard_completion_scope();

create function public.rpc_get_completion_scope(p_validation_code text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare item public.vmp_plan_items; rights record;
begin
 if auth.uid() is null or public.vmp_is_active_session(auth.uid()) is not true then
  raise exception using errcode='42501',message='Không có quyền xem phạm vi.';
 end if;
 select * into rights from public.vmp_item_rights(auth.uid(),p_validation_code);
 if rights.can_view is not true then raise exception using errcode='42501',message='Không có quyền xem phạm vi.'; end if;
 select * into item from public.vmp_plan_items where validation_code=p_validation_code and is_active;
 if not found then raise exception using errcode='42501',message='Không có quyền xem phạm vi.'; end if;
 return jsonb_build_object('scope',item.completion_scope,'version',item.version,
 'editable_fields',case when item.item_state='active' then to_jsonb(rights.editable_fields) else '[]'::jsonb end,
 'can_configure',item.item_state='active' and public.vmp_business_role(auth.uid()) in ('admin','qa_manager')
  and rights.editable_fields @> array['actual_validation_date','status_validation','actual_report_date','status_report','actual_vmp_date','status_vmp'],
 'protocol_date',case when item.status_protocol='completed' then item.actual_protocol_date end);
end $$;
revoke all on function public.rpc_get_completion_scope(text) from public,anon;
grant execute on function public.rpc_get_completion_scope(text) to authenticated;

create function public.rpc_save_completion_scope(p_validation_code text,p_scope jsonb,p_expected_version integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.vmp_plan_items; saved public.vmp_plan_items; rights record; source_id uuid;
 can_configure boolean; person_id uuid; business_role text; r jsonb; old_row jsonb; stage text; key text; summary jsonb;
begin
 if auth.uid() is null or public.vmp_is_active_session(auth.uid()) is not true then
  return jsonb_build_object('ok',false,'code','forbidden','error','Không có quyền cập nhật phạm vi.');
 end if;
 select * into rights from public.vmp_item_rights(auth.uid(),p_validation_code);
 if rights.can_view is not true or cardinality(rights.editable_fields)=0 then
  return jsonb_build_object('ok',false,'code','forbidden','error','Không có quyền cập nhật phạm vi.');
 end if;
 if p_expected_version is null or p_reason is null or length(public.vmp_completion_scope_trim(p_reason)) not between 1 and 1000 then
  return jsonb_build_object('ok',false,'code','invalid','error','Cần phiên bản hiện tại và lý do lưu phạm vi.');
 end if;
 -- Same Source-first lock order as the existing progress writer.
 select s.id into source_id from public.vmp_source_objects s
 join public.vmp_plan_items p on p.object_code=s.object_code
 where p.validation_code=p_validation_code and s.is_active for key share of s;
 if not found then return jsonb_build_object('ok',false,'code','forbidden','error','Hạng mục không còn Source hoạt động.'); end if;
 business_role:=public.vmp_business_role(auth.uid());
 select id into person_id from public.vmp_performers where user_id=auth.uid() and is_active;
 if business_role in ('workshop_manager','workshop_staff') then
  perform 1 from public.vmp_source_workshop_scope_grants g
  join public.vmp_source_objects so on so.id=source_id
  where g.performer_id=person_id and g.is_active and g.valid_from<=transaction_timestamp()
   and (g.expires_at is null or g.expires_at>transaction_timestamp())
   and public.vmp_source_scope_key(so.department)=g.department_key
   and public.vmp_source_scope_key(so.area_code)=g.area_key
   and (g.line_key is null or public.vmp_source_scope_key(so.line)=g.line_key)
  order by g.id for share of g;
 end if;
 select * into item from public.vmp_plan_items where validation_code=p_validation_code and is_active for update;
 if business_role in ('workshop_manager','workshop_staff') then
  perform 1 from public.vmp_item_assignments assignment
  where assignment.validation_code=p_validation_code and assignment.performer_id=person_id
   and assignment.assignment_kind='equipment_department' and assignment.is_active
   and (assignment.expires_at is null or assignment.expires_at>transaction_timestamp())
  order by assignment.id for share;
 end if;
 select * into rights from public.vmp_item_rights(auth.uid(),p_validation_code);
 if item.id is null or item.item_state<>'active' or rights.can_view is not true or cardinality(rights.editable_fields)=0 then
  return jsonb_build_object('ok',false,'code','forbidden','error','Hạng mục không còn được phép cập nhật.');
 end if;
 if item.version is distinct from p_expected_version then
  return jsonb_build_object('ok',false,'code','version_conflict','error','Hạng mục đã thay đổi. Tải lại trước khi lưu phạm vi.');
 end if;
 summary:=public.vmp_completion_scope_summary(p_scope,case when item.status_protocol='completed' then item.actual_protocol_date end);
 can_configure:=public.vmp_business_role(auth.uid()) in ('admin','qa_manager') and rights.editable_fields @>
  array['actual_validation_date','status_validation','actual_report_date','status_report','actual_vmp_date','status_vmp'];
 if item.completion_scope is null and can_configure is not true then
  raise exception using errcode='42501',message='Chỉ quản lý có đủ quyền tiến độ được xác nhận phạm vi.';
 end if;
 if item.completion_scope is not null then
  -- Saved rows remain in the roster; use an audited exclusion instead of deletion.
  if exists(select 1 from jsonb_array_elements(item.completion_scope->'rows') old_r
   where not exists(select 1 from jsonb_array_elements(p_scope->'rows') new_r where new_r->>'id'=old_r->>'id')) then
   raise exception using errcode='22023',message='Không được xóa phạm vi đã lưu; hãy xác nhận không áp dụng kèm lý do.';
  end if;
  for r in select value from jsonb_array_elements(p_scope->'rows') loop
   select value into old_row from jsonb_array_elements(item.completion_scope->'rows') where value->>'id'=r->>'id';
   if can_configure is not true and (old_row is null or
    r-array['validation_date','report_date','vmp_date'] is distinct from old_row-array['validation_date','report_date','vmp_date']) then
    raise exception using errcode='42501',message='Chỉ quản lý được sửa danh sách hoặc xác nhận không áp dụng.';
   end if;
   foreach stage in array array['validation','report','vmp'] loop
    key:=stage||'_date';
    if r->key is distinct from old_row->key and not (rights.editable_fields @> array['actual_'||key]) then
     raise exception using errcode='42501',message='Bạn không có quyền cập nhật bước tiến độ này.';
    end if;
   end loop;
  end loop;
 end if;
 if p_scope is not distinct from item.completion_scope then return jsonb_build_object('ok',true,'version',item.version); end if;
 perform set_config('app.audit_source','completion_scope_rpc',true);
 perform set_config('app.audit_reason',public.vmp_completion_scope_trim(p_reason),true);
 update public.vmp_plan_items set completion_scope=p_scope,updated_by=auth.uid(),updated_at=now()
 where id=item.id returning * into saved;
 -- Explicit event also records roster-only changes that the legacy audit skips.
 insert into public.audit_logs(user_id,action,table_name,record_id,validation_code,changed_fields,
  change_reason,old_data,new_data,source,effective_business_role)
 values(auth.uid(),'UPDATE','vmp_plan_items',item.id,item.validation_code,array['completion_scope'],
  public.vmp_completion_scope_trim(p_reason),to_jsonb(item),to_jsonb(saved),'completion_scope_rpc',public.vmp_business_role(auth.uid()));
 return jsonb_build_object('ok',true,'version',saved.version,'scope',saved.completion_scope);
exception when invalid_parameter_value or invalid_datetime_format or datetime_field_overflow or insufficient_privilege then
 return jsonb_build_object('ok',false,'code',case when sqlstate='42501' then 'forbidden' else 'invalid' end,'error',sqlerrm);
end $$;
revoke all on function public.rpc_save_completion_scope(text,jsonb,integer,text) from public,anon;
grant execute on function public.rpc_save_completion_scope(text,jsonb,integer,text) to authenticated;

do $preflight$ begin
 if md5(pg_get_functiondef('public.rpc_get_vmp_dashboard(integer,boolean,boolean)'::regprocedure)) <> '5017e5a2bae695a691b4789dd6cb531a' then
 raise exception 'COMPLETION_SCOPE_PREFLIGHT: reviewed function changed'; end if;
end $preflight$;
CREATE OR REPLACE FUNCTION public.rpc_get_vmp_dashboard(p_year integer DEFAULT (EXTRACT(year FROM now()))::integer, p_include_missing boolean DEFAULT false, p_include_cancelled boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
begin
  if coalesce(auth.role(),'') not in ('','service_role')
     and not public.vmp_is_active_session(auth.uid()) then
    return public.vmp_session_denial();
  end if;

  with viewer as materialized (
    -- B1 (10/11): ai được xem đủ danh sách người hỗ trợ; vai khác chỉ thấy id của mình.
    select (coalesce(auth.role(),'')='service_role'
            or public.vmp_business_role(auth.uid()) in ('admin','qa_manager')) full_view,
           coalesce(array(select performer.id from public.vmp_performers performer
                           where performer.user_id=auth.uid() and performer.is_active),
                    array[]::uuid[]) me_ids
  ), visible_source as materialized (
    select source_object.*,master_object.name master_name,
           master_object.classification master_classification,
           master_object.department master_department
    from public.vmp_source_objects source_object
    left join public.vmp_objects master_object
      on master_object.code=source_object.object_code
     and master_object.is_active
    where source_object.is_active
      and (auth.role()='service_role'
        or source_object.id in (select visible.id from public.vmp_visible_source_ids(auth.uid()) visible))
  ), visible_items as materialized (
    select item.*,source_object.master_name object_name,
           source_object.master_classification classification,
           source_object.master_department obj_dept,
           source_object.area_code area,source_object.line,
           source_object.frequency_months,
           -- B1 (10/11): id đối tượng nguồn để gộp QA hỗ trợ thêm.
           source_object.id source_object_id
    from public.vmp_plan_items item
    join visible_source source_object
      on source_object.object_code=item.object_code
    where item.year=p_year and item.is_active
      and (p_include_missing or not item.missing_from_sheet)
      and (p_include_cancelled
        or coalesce(item.item_state,'active')<>'cancelled')
  )
  select jsonb_build_object(
    'objects',coalesce((select jsonb_agg(jsonb_build_object(
      'code',source_object.object_code,
      'name',source_object.object_name,
      'cls',coalesce(source_object.master_classification,
                     public.vmp_ma_phan_loai(source_object.object_kind)),
      'cls_ten',source_object.object_kind,
      'dept',coalesce(source_object.master_department,
                      (public.vmp_parse_depts(source_object.department))[1],
                      'qa'),
      'dept_ten',source_object.department,
      'area',source_object.area_code,'line',source_object.line,
      'crit',case when source_object.criticality_score>=7 then 'Cao'
                  when source_object.criticality_score>=4 then 'TB'
                  when source_object.criticality_score is not null then 'Thấp'
                  else 'TB' end,
      'score',source_object.criticality_score,
      'owner',source_object.owner_name,
      'freq',source_object.frequency_months,
      'need',source_object.validate_flag='y'
    ) order by source_object.object_code) from visible_source source_object),
      '[]'::jsonb),
    'activities',coalesce((select jsonb_agg(jsonb_build_object(
      'id',item.validation_code,
      'validation_code',item.validation_code,
      'code',item.object_code,
      'name',item.object_name,
      'vtype',item.validation_type,
      'dept',item.obj_dept,
      'cls',coalesce(item.classification,public.vmp_ma_phan_loai(
        (select source.object_kind from visible_source source
         where source.object_code=item.object_code limit 1))),
      'depts',to_jsonb(coalesce(
        nullif(item.departments,array[]::text[]),
        nullif(public.vmp_parse_depts(item.department_text),array[]::text[]),
        array[coalesce(item.obj_dept,'qa')])),
      'exec_depts',to_jsonb(coalesce(
        item.execution_departments,
        public.vmp_parse_depts(nullif(trim(
          item.source_sheet_data->>'bo_phan_thuc_hien_goc'),'')),
        '{}'::text[])),
      'owner',coalesce(nullif(trim(item.owner_name),''),'—'),
      'support',nullif(trim(item.secondary_owner),''),
      'group',item.work_group,'effort',item.effort_days,
      'score',item.criticality_score,
      'crit',case when item.criticality_score>=7 then 'Cao'
                  when item.criticality_score>=4 then 'TB'
                  when item.criticality_score is not null then 'Thấp'
                  else 'TB' end,
      'target',item.deadline_vmp,'st',item.computed_status::text,
      'state',coalesce(item.item_state,'active'),'version',item.version,
      'dep',item.report_class,'docDone',item.is_doc_complete,
      'mismatch',item.has_mismatch,
      '_raw',jsonb_build_object(
        'version',item.version,'ma',item.object_code,
        'loai_td',item.validation_type,'qa',item.owner_name,
        'owner_person_id',item.owner_person_id,
        -- B1 (10/11): người hỗ trợ chính + QA hỗ trợ thêm của đối tượng,
        -- để màn Hôm nay/Tổng quan nhận ra hạng mục "của tôi". Đủ danh sách
        -- chỉ cho admin/qa_manager/service_role; vai khác chỉ nhận id của mình.
        'support_person_id',item.support_person_id,
        'support_person_ids',coalesce((select jsonb_agg(person.id order by person.id)
          from (select item.support_person_id id
                 where item.support_person_id is not null
                union
                select extra.performer_id
                  from public.vmp_source_supporters extra
                 where extra.source_object_id=item.source_object_id) person, viewer
          where viewer.full_view or person.id=any(viewer.me_ids)),
          '[]'::jsonb),
        'email_qa',(select performer.email
          from public.vmp_performers performer
          where performer.id=item.owner_person_id and performer.is_active
            and performer.email is not null
            and performer.email not like '%.local'),
        'ho_tro',item.secondary_owner,'nhom_viec',item.work_group,
        'diem_trong_yeu',item.criticality_score,'bo_phan',item.obj_dept,
        'bo_phan_goc',item.department_text,
        'bo_phan_thuc_hien_goc',nullif(trim(
          item.source_sheet_data->>'bo_phan_thuc_hien_goc'),''),
        'phan_loai',item.classification,'khu_vuc',item.area,
        'line',item.line,'tan_suat',item.frequency_months,
        'dl_vmp',item.deadline_vmp,'dl_de_cuong',item.deadline_protocol,
        'dl_tham_dinh',item.deadline_validation,
        'dl_bao_cao',item.deadline_report,
        'completion_scope',item.completion_scope,
        'tt_de_cuong',item.status_protocol::text,
        'tt_tham_dinh',item.status_validation::text,
        'tt_bao_cao',item.status_report::text,'tt_vmp',item.status_vmp::text,
        'tt_de_cuong_goc',item.status_protocol_text,
        'tt_tham_dinh_goc',item.status_validation_text,
        'tt_bao_cao_goc',item.status_report_text,
        'tt_vmp_goc',item.status_vmp_text,
        'ngay_de_cuong',item.actual_protocol_date,
        'ngay_tham_dinh',item.actual_validation_date,
        'ngay_bao_cao',item.actual_report_date,
        'ngay_vmp',item.actual_vmp_date,'lich_td',item.scheduled_date,
        'scheduled_at',item.scheduled_at,
        'state',coalesce(item.item_state,'active'))
    ) order by item.validation_code) from visible_items item),'[]'::jsonb),
    'source','supabase',
    'updated_at',greatest(
      coalesce((select max(updated_at) from visible_source),'epoch'::timestamptz),
      coalesce((select max(updated_at) from visible_items),'epoch'::timestamptz)),
    'authorization_revision',coalesce((select revision
      from public.vmp_authorization_revision where singleton),0),
    'year',p_year
  ) into v_result;
  return v_result;
end
$function$
;

do $preflight$ begin
 if md5(pg_get_functiondef('public.vmp_unfiltered_security_definer_item_readers()'::regprocedure)) <> '88deac57b1391a4461a13006a36ca2b4' then
 raise exception 'COMPLETION_SCOPE_PREFLIGHT: reviewed function changed'; end if;
end $preflight$;
CREATE OR REPLACE FUNCTION public.vmp_unfiltered_security_definer_item_readers()
 RETURNS TABLE(signature text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with allowed(signature,reason) as (
    values
      ('rpc_get_completion_scope(text)','active session; item can_view scope and same-field permissions'),
      ('rpc_save_completion_scope(text,jsonb,integer,text)','Source-first item lock; field rights; version; atomic audit'),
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
$function$
;

notify pgrst, 'reload schema';
commit;
