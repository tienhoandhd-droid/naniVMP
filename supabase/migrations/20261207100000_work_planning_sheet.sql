-- Coordination fields only; schedule replies never alter scheduled_on or VMP data.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$ begin
 if md5(pg_get_functiondef('public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)'::regprocedure))<>'36fc8985b93053366018578832efbf40'
 or md5(pg_get_functiondef('public.rpc_get_work_planning(text,date)'::regprocedure))<>'7c0a2d020cec77733d8c9450f54f7d7d' then
  raise exception 'PLANNING_SHEET_BASELINE_CHANGED';
 end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='vmp_work_plans' and column_name='proposed_schedule') then
  raise exception 'PLANNING_SHEET_ALREADY_PRESENT: reconcile; do not replay';
 end if;
 if to_regprocedure('public.rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)') is null then
  raise exception 'PLANNING_SHEET_BASELINE_MISSING';
 end if;
end $$;
alter table public.vmp_work_plans
 add column confirmation_required text not null default '' check(length(confirmation_required)<=500),
 add column agreement text not null default '' check(length(agreement)<=500),
 add column proposed_schedule text not null default '' check(length(proposed_schedule)<=500),
 add column schedule_updated_at timestamptz;

-- All three response fields are written only by the registered Sheet worker.
-- Existing rpc_save_work_plan updates plan content and preserves these columns.
commit;
