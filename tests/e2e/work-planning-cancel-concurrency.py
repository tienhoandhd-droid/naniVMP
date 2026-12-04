"""Two-session integration test; hard guarded to the disposable cancellation clone."""
import concurrent.futures
import json
import subprocess
import threading

DB = 'vmp_planning_cancel_20261204'
CONTAINER = 'supabase_db_vmp-five-role-hardening'


def query(sql):
    guard = "do $$begin assert current_database()='vmp_planning_cancel_20261204','wrong database';end $$;"
    result = subprocess.run(
        ['docker', 'exec', '-i', CONTAINER, 'psql', '-XqAt', '-U', 'postgres', '-d', DB, '-v', 'ON_ERROR_STOP=1'],
        input=guard + sql, text=True, capture_output=True, timeout=30,
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout


BASE = """
begin;
set local lock_timeout='10s';
select set_config('request.jwt.claims',jsonb_build_object('sub',
 (select id from public.profiles where public.vmp_business_role(id)='admin'and is_active order by id limit 1),
 'role','authenticated','aal','aal2')::text,true);
select set_config('vmp.test_item',(select id from public.vmp_plan_items where is_active and item_state='active' order by id limit 1),true);
select set_config('vmp.test_person',(select id::text from public.vmp_performers where user_id=auth.uid()and is_active limit 1),true);
select set_config('vmp.test_plan',coalesce((select id::text from public.vmp_work_plans where period_kind='week'and period_start='2090-07-03'),''),true);
set local role authenticated;
"""


def operation(kind, version):
    if kind == 'save':
        sql = f"""select public.rpc_save_work_plan(current_setting('vmp.test_item'),'week','2090-07-03','2090-07-04',
'report','Racecancel integration',current_setting('vmp.test_person')::uuid,{version},'Cancellation race test');"""
    else:
        sql = f"""select public.rpc_cancel_work_plan(current_setting('vmp.test_plan')::uuid,{version},'Cancellation race test');"""
    output = query(BASE + sql + 'select pg_sleep(0.3);commit;')
    return next(json.loads(line) for line in output.splitlines() if line.startswith('{') and '"ok"' in line)


assert query("select count(*)from public.vmp_work_plans where period_kind='week'and period_start='2090-07-03';").strip() == '0', 'Need a clean fixture period'
# 2090-07-03 is Monday; explicit literal exercises the real weekly key.
before = query("select md5(jsonb_agg(to_jsonb(p)order by id)::text)from public.vmp_plan_items p;").strip()
audit_before = int(query("select count(*)from public.audit_logs where table_name='vmp_work_plans';").strip())
created = operation('save', 0)
assert created['ok'], created
plan_id = created['entry']['id']


def race(kinds, version):
    barrier = threading.Barrier(2)

    def work(kind):
        barrier.wait()
        return operation(kind, version)

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(work, kinds))
    assert sorted(row['ok'] for row in results) == [False, True], results
    assert next(row for row in results if not row['ok'])['error_code'] == 'CONFLICT', results


race(('save', 'cancel'), 1)
reset = operation('save', 2)
assert reset['ok'] and reset['entry']['version'] == 3 and reset['entry']['cancelled_at'] is None, reset
race(('cancel', 'cancel'), 3)
check = json.loads(query("""select jsonb_build_object(
'rows',(select count(*)from public.vmp_work_plans where period_kind='week'and period_start='2090-07-03'),
'version',(select version from public.vmp_work_plans where period_kind='week'and period_start='2090-07-03'),
'cancelled',(select cancelled_at is not null from public.vmp_work_plans where period_kind='week'and period_start='2090-07-03'),
'audits',(select count(*)from public.audit_logs where table_name='vmp_work_plans'));""").strip())
check['audits'] -= audit_before
assert check == {'rows': 1, 'version': 4, 'cancelled': True, 'audits': 4}, check
assert query("select md5(jsonb_agg(to_jsonb(p)order by id)::text)from public.vmp_plan_items p;").strip() == before, 'VMP changed'
query("delete from public.vmp_work_plans where id='" + plan_id + "'::uuid and objective='Racecancel integration';")
print(json.dumps({'cancel_vs_save': 'PASS one effective write and one conflict', 'duplicate_cancel': 'PASS one effective write and one conflict', 'VMP_unchanged': True, 'final_before_cleanup': check}))
