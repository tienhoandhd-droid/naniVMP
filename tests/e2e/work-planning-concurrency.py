"""Integration guard: requires the explicitly named disposable planning database."""
import concurrent.futures,json,subprocess
DB='vmp_work_planning_20261203'
CONTAINER='supabase_db_vmp-five-role-hardening'
def query(sql):
    r=subprocess.run(['docker','exec','-i',CONTAINER,'psql','-XqAt','-U','postgres','-d',DB,'-v','ON_ERROR_STOP=1'],input=sql,text=True,capture_output=True,timeout=30)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout
base="""
begin;
set local lock_timeout='10s';
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from public.profiles where public.vmp_business_role(id)='admin' and is_active order by id limit 1),'role','authenticated','aal','aal2')::text,true);
"""
# Setup temporary test inputs in private pg settings before changing SQL role.
base+="""
select set_config('vmp.test_item',(select id from public.vmp_plan_items where is_active and item_state='active' order by id limit 1),true);
select set_config('vmp.test_person',(select f.id::text from public.vmp_performers f where f.user_id=auth.uid() and f.is_active limit 1),true);
set local role authenticated;
"""
def save(version,label):
    out=query(base+f"""
select public.rpc_save_work_plan(current_setting('vmp.test_item'),'month','2040-01-01','2040-01-15','vmp','Race {label}',current_setting('vmp.test_person')::uuid,{version},'Concurrent planning integration test');
select pg_sleep(0.3);
commit;
""")
    return next(json.loads(x) for x in out.splitlines() if x.startswith('{') and '"ok"' in x)
assert query("select count(*) from public.vmp_work_plans where period_start='2040-01-01';").strip()=='0','Use a fresh clone for concurrency test'
audit_before=int(query("select count(*) from public.audit_logs where table_name='vmp_work_plans';").strip())
for version in (0,1):
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda label:save(version,label),('A','B')))
    assert sorted(x['ok'] for x in results)==[False,True],results
    assert next(x for x in results if not x['ok'])['error_code']=='CONFLICT',results
out=query("select jsonb_build_object('rows',(select count(*) from public.vmp_work_plans where period_start='2040-01-01'),'version',(select version from public.vmp_work_plans where period_start='2040-01-01'),'audits',(select count(*) from public.audit_logs where table_name='vmp_work_plans'));" )
check=json.loads(out.strip());check['audits']-=audit_before;assert check=={'rows':1,'version':2,'audits':2},check
print(json.dumps({'concurrent_create':'PASS one success / one conflict','concurrent_update':'PASS one success / one conflict','final':check}))
# Remove only synthetic planning data, keep clone audit evidence for review.
query("delete from public.vmp_work_plans where period_start='2040-01-01' and objective like 'Race %';")
