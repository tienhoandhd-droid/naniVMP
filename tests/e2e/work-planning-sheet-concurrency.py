"""Two real PostgreSQL sessions; confined to a disposable race database."""
import json, subprocess

CONTAINER = 'supabase_db_vmp-five-role-hardening'
DB = 'vmp_planning_sheet_race_20261207'
BASE = ['docker', 'exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', DB, '-XqAt', '-v', 'ON_ERROR_STOP=1']

def query(sql):
    result = subprocess.run(BASE, input=sql, text=True, capture_output=True, timeout=30)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()

assert query('select current_database()') == DB
fixture = json.loads(query("""
select jsonb_build_object('item',p.id,'code',p.validation_code,'person',f.id,'actor',f.user_id)
from public.vmp_plan_items p cross join lateral(select id,user_id from public.vmp_performers
 where is_active and public.vmp_business_role(user_id)='admin' and public.vmp_is_active_session(user_id) order by id limit 1) f
where p.is_active and p.item_state='active' order by p.id limit 1;
"""))
claim = json.dumps({'sub': fixture['actor'], 'role': 'authenticated'})
def web_save(version, objective):
    # Fixture identifiers are provider-owned UUID/codes; objective is a constant test string.
    item = fixture['item'].replace("'", "''")
    return f"""select set_config('request.jwt.claims',$claim${claim}$claim$,true);
select public.rpc_save_work_plan('{item}','week','2097-05-13','2097-05-14','report','{objective}',
 '{fixture['person']}',{version},'Disposable concurrency test');"""

query('begin;' + web_save(0, 'Race initial') + f"""
insert into public.vmp_planning_sheet_config(singleton,spreadsheet_id,actor_id,enabled)
values(true,'1xvI3elD8oQCaKMV3JHdZWzcxb2oi8uJABh7a72mWZWE','{fixture['actor']}',true);commit;
""")
start = json.loads(query('select public.vmp_planning_sheet_start()'))
def ingest(start, rows):
    return f"select public.vmp_planning_sheet_ingest('{start['run_id']}','{start['spreadsheet_id']}',$rows${json.dumps(rows, ensure_ascii=False)}$rows$::jsonb);"
def held_session(sql):
    child = subprocess.Popen(BASE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    child.stdin.write("begin;" + sql + "select 'LOCKED';select pg_sleep(0.5);commit;")
    child.stdin.close()
    while True:
        line = child.stdout.readline()
        assert line, child.stderr.read()
        if line.strip() == 'LOCKED':
            return child
def finish(child):
    child.wait(timeout=10)
    assert child.returncode == 0, child.stderr.read()

# A web update holds the item mutex; empty-inbound export authorization must wait and reject the stale snapshot.
web = held_session(web_save(1, 'Race web wins'))
result = json.loads(query(ingest(start, [])))
finish(web)
assert result.get('error_code') == 'CONFLICT', result
query(f"select public.vmp_planning_sheet_finish('{start['run_id']}',false)")

# Conversely, web saving after a Sheet response waits and retains all three responses.
start = json.loads(query('select public.vmp_planning_sheet_start()'))
entry = next(e for e in start['entries'] if e['plan_item_id'] == fixture['item'] and e['period_start'] == '2097-05-13')
rows = [{'id': entry['id'], 'code': entry['code'], 'week': entry['period_start'], 'version': entry['version'],
         'value': '14/05/2097 08:30', 'confirmation_required': 'QC xác nhận', 'agreement': 'Đồng ý'}]
sheet = held_session(ingest(start, rows))
output = query('begin;' + web_save(2, 'Race web after response') + 'commit;')
finish(sheet)
saved = next(json.loads(line) for line in output.splitlines() if line.startswith('{') and 'entry' in line)['entry']
assert saved['proposed_schedule'] == rows[0]['value']
assert saved['confirmation_required'] == rows[0]['confirmation_required']
assert saved['agreement'] == rows[0]['agreement']
assert saved['version'] == 3
assert saved['objective'] == 'Race web after response'
print('PASS actual two-session web/sheet serialization, stale outbound blocked, all three responses retained')
