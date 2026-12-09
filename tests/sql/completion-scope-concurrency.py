"""Disposable-clone test. Commits test fixtures; recreate this clone after running."""
import json, subprocess
from pathlib import Path
DB = 'vmp_completion_scope_20261209'
BASE = ['docker','exec','-i','supabase_db_vmp-five-role-hardening','psql','-U','postgres','-d',DB,'-XqAt','-v','ON_ERROR_STOP=1']
def query(sql, check=True):
    result = subprocess.run(BASE,input=sql,text=True,capture_output=True,timeout=20)
    if check and result.returncode:
        raise AssertionError(result.stderr)
    return result
assert query('select current_database();').stdout.strip() == DB
suite = Path(__file__).with_name('completion-scope.sql').read_text()
assert suite.endswith('rollback;\n')
query(suite[:-len('rollback;\n')]+'commit;\n')
fixture = json.loads(query("""
update public.vmp_source_workshop_scope_grants set is_active=true
where performer_id=(select id from public.vmp_performers where user_id=(select id from profiles where public.vmp_business_role(id)='workshop_staff' limit 1))
and change_reason='Scope rollback fixture';
select jsonb_build_object('staff',(select id from profiles where public.vmp_business_role(id)='workshop_staff' limit 1),
'admin',(select id from profiles where public.vmp_business_role(id)='admin' and public.vmp_is_active_session(id) limit 1),
'version',version,'scope',completion_scope,
'grant',(select id from public.vmp_source_workshop_scope_grants where change_reason='Scope rollback fixture' and is_active limit 1))
from public.vmp_plan_items where validation_code='PX-TD-002/2026.01-PV';
""").stdout.strip())
assert fixture['grant'] and fixture['staff']
fixture['scope']['rows'][1]['validation_date'] = '2026-11-04'
scope_sql = "'"+json.dumps(fixture['scope']).replace("'","''")+"'::jsonb"
def claims(actor):
    return "select set_config('request.jwt.claims','"+json.dumps({'sub':actor,'role':'authenticated','aal':'aal2'})+"',true); set local role authenticated;"
writer_sql = "begin;"+claims(fixture['staff'])+"select public.rpc_save_completion_scope('PX-TD-002/2026.01-PV',"+scope_sql+","+str(fixture['version'])+",'Concurrent validation'); select 'SCOPE_LOCK_HELD'; select pg_sleep(3); commit;"
writer = subprocess.Popen(BASE,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
writer.stdin.write(writer_sql+'\n');writer.stdin.close()
writer_result = None
while True:
    line=writer.stdout.readline()
    assert line, 'writer exited before taking locks'
    if line.strip().startswith('{') and '"ok"' in line:
        writer_result=json.loads(line)
    if 'SCOPE_LOCK_HELD' in line:
        break
assert writer_result and writer_result['ok'],writer_result
revoker = query("begin;set local lock_timeout='500ms';update public.vmp_source_workshop_scope_grants set is_active=false where id='"+fixture['grant']+"';commit;",check=False)
assert revoker.returncode != 0 and 'lock timeout' in revoker.stderr,revoker.stderr
stale = query('begin;'+claims(fixture['admin'])+"select public.rpc_save_completion_scope('PX-TD-002/2026.01-PV',"+scope_sql+","+str(fixture['version'])+",'Concurrent stale save');commit;")
assert 'version_conflict' in stale.stdout,stale.stdout
writer.wait(timeout=10)
assert writer.returncode==0,writer.stderr.read()
query("update public.vmp_source_workshop_scope_grants set is_active=false where id='"+fixture['grant']+"';")
denied = query('begin;'+claims(fixture['staff'])+"select public.rpc_save_completion_scope('PX-TD-002/2026.01-PV',"+scope_sql+","+str(fixture['version']+1)+",'After revoke');rollback;")
assert 'forbidden' in denied.stdout,denied.stdout
print('PASS grant revocation waits for scoped writer; stale concurrent save conflicts; post-revoke save denied')
