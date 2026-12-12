"""#22: real local Auth -> PostgREST -> RLS/RPC -> CSV, no hosted project access."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
import argparse
import json
import os
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]


def run(args, text=None):
    result = subprocess.run(args, input=text, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr[:1800])
    return result.stdout.strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True, help='Directory for fictional CSV and sanitized evidence')
    parser.add_argument('--restore-check', action='store_true', help='Dump public/auth and restore only into a new disposable container')
    options = parser.parse_args()
    output = options.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    compiler = ROOT / 'web/node_modules/typescript/bin/tsc'
    if not compiler.exists():
        raise RuntimeError('Run npm ci in web first')
    run(['docker', 'info', '--format', '{{.ServerVersion}}'])
    suffix = uuid.uuid4().hex[:10]
    db, auth, rest = [f'careit22-{service}-{suffix}' for service in ['db', 'auth', 'rest']]
    started, passed = [], []
    password = 'Fictional-only-' + uuid.uuid4().hex
    db_password = uuid.uuid4().hex
    secret = uuid.uuid4().hex + uuid.uuid4().hex
    team = '00000000-0000-4000-8000-000000000017'

    def check(condition, label):
        if not condition:
            raise AssertionError(label)
        passed.append(label)
        print('PASS ' + label, flush=True)

    def start(name, image, env, network):
        args = ['docker', 'run', '-d', '--network', network, '--name', name]
        for key, value in env.items():
            args += ['-e', key + '=' + value]
        run(args + [image])
        started.append(name)

    def sql(statement, via=None):
        return run(['docker', 'exec', '-i', via or db, 'psql', '-X', '-U', 'supabase_admin',
                    '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], statement)

    def http(port, path, payload=None, token=None, single=False, method='POST', via=None):
        args = ['docker', 'exec', via or db, 'curl', '-sS', '-w', '\n%{http_code}',
                '-X', method, f'http://127.0.0.1:{port}/' + path, '-H', 'Content-Type: application/json']
        if token:
            args += ['-H', 'Authorization: Bearer ' + token]
        if single:
            args += ['-H', 'Accept: application/vnd.pgrst.object+json']
        if payload is not None:
            args += ['-d', json.dumps(payload)]
        raw = run(args).rsplit('\n', 1)
        body, status = raw if len(raw) == 2 else ('', raw[0])
        return int(status), json.loads(body) if body else None

    def rpc(name, payload, session=None, single=False):
        return http(3000, 'rpc/' + name, payload, session['access_token'] if session else None, single)

    def ready(name, port=None, via=None):
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            state = run(['docker', 'inspect', '--format', '{{.State.Running}}', name])
            if state != 'true':
                raise RuntimeError('Disposable service failed to start: ' + name)
            args = ['docker', 'exec', via or (db if port else name)]
            args += ['curl', '-sf', f'http://127.0.0.1:{port}/' + ('health' if port == 9999 else '')] if port else ['pg_isready', '-h', '127.0.0.1', '-U', 'supabase_admin']
            if subprocess.run(args, capture_output=True).returncode == 0:
                return
            time.sleep(.25)
        raise RuntimeError('Disposable service readiness timed out: ' + name)

    try:
        start(db, 'public.ecr.aws/supabase/postgres:17.12.0.000', {'POSTGRES_PASSWORD': db_password}, 'none')
        ready(db)
        # Do not inject the SQL-test auth stubs: GoTrue owns and migrates its real schema.
        sql(f"alter role supabase_auth_admin password '{db_password}';")
        auth_env = {
            'GOTRUE_API_HOST': '0.0.0.0', 'GOTRUE_API_PORT': '9999',
            'API_EXTERNAL_URL': 'http://127.0.0.1:9999', 'GOTRUE_SITE_URL': 'http://127.0.0.1:3000',
            'GOTRUE_DB_DRIVER': 'postgres',
            'GOTRUE_DB_DATABASE_URL': f'postgres://supabase_auth_admin:{db_password}@127.0.0.1:5432/postgres',
            'GOTRUE_JWT_SECRET': secret, 'GOTRUE_JWT_EXP': '3600', 'GOTRUE_JWT_AUD': 'authenticated',
            'GOTRUE_JWT_DEFAULT_GROUP_NAME': 'authenticated', 'GOTRUE_EXTERNAL_EMAIL_ENABLED': 'true',
            'GOTRUE_MAILER_AUTOCONFIRM': 'true', 'GOTRUE_DISABLE_SIGNUP': 'false',
        }
        start(auth, 'public.ecr.aws/supabase/gotrue:v2.198.0', auth_env, 'container:' + db)
        ready(auth, 9999)
        sql('grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid(),auth.jwt() to anon,authenticated;')
        for migration in sorted((ROOT / 'supabase/migrations').glob('*.sql')):
            sql(migration.read_text())
        sql((ROOT / 'supabase/seed.sql').read_text())
        sql(f"create role careit22_rpc login noinherit password '{db_password}'; grant anon,authenticated to careit22_rpc;")
        rest_env = {
            'PGRST_DB_URI': f'postgres://careit22_rpc:{db_password}@127.0.0.1:5432/postgres',
            'PGRST_DB_SCHEMAS': 'public', 'PGRST_DB_ANON_ROLE': 'anon', 'PGRST_JWT_SECRET': secret,
        }
        start(rest, 'public.ecr.aws/supabase/postgrest:v16.5', rest_env, 'container:' + db)
        ready(rest, 3000)
        users = {}
        for role in ['author', 'admin', 'peer', 'outsider']:
            status, session = http(9999, 'signup', {'email': f'{role}-{suffix}@example.test', 'password': password})
            check(status == 200 and bool(session.get('access_token')), 'real Auth signup: ' + role)
            users[role] = session
        author, admin, peer, outsider = [users[key] for key in ['author', 'admin', 'peer', 'outsider']]
        for role in ['author', 'admin', 'peer']:
            sql(f"insert into public.team_memberships(team_id,user_id,role) values ('{team}','{users[role]['user']['id']}','{'admin' if role == 'admin' else 'caregiver'}');")
        status, _ = http(9999, 'token?grant_type=password', {'email': author['user']['email'], 'password': 'wrong-fixture-password'})
        check(status == 400, 'wrong Auth password rejected')
        status, _ = http(9999, 'user', method='GET')
        check(status == 401, 'unauthenticated Auth user request rejected')
        status, identity = http(9999, 'user', token=author['access_token'], method='GET')
        check(status == 200 and identity['id'] == author['user']['id'], 'Auth validates issued user token')
        status, _ = rpc('list_latest_visible_observations', {})
        check(status == 401, 'unauthenticated DB RPC rejected')
        status, _ = http(3000, 'rpc/list_latest_visible_observations', {}, 'invalid-token')
        check(status == 401, 'invalid JWT rejected before DB access')
        fields = {'meal_period': '점심', 'meal': '전량', 'water': '미확인', 'bowel': '보통 변',
                  'walking': '스스로 이동', 'urination': '정상', 'pain': '없음', 'skin': '이상 없음',
                  'sleep': '숙면', 'mood': '안정', 'cognition': '평소와 같음', 'communication': '원활',
                  'hygiene': '미실시', 'oral_care': '스스로 함', 'medication': '해당 없음',
                  'activity': '미실시', 'emotional_support': '미실시'}
        private_id, shared_id = str(uuid.uuid4()), str(uuid.uuid4())
        private = {'id': private_id, 'resident_id': 'resident-1', **fields}
        shared = {'id': shared_id, 'resident_id': 'resident-1', 'team_id': team, **fields}
        status, _ = rpc('create_observation', {'p_input': private}, author, True)
        check(status == 200, 'private record stored through authenticated HTTP')
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: rpc('create_observation', {'p_input': shared}, author, True), range(8)))
        check(all(s == 200 for s, _ in results) and sql(f"select count(*) from public.observations where id='{shared_id}';") == '1', 'eight create retries leave one observation')
        status, page = rpc('list_observation_export_data', {'p_team_id': team}, peer)
        check(status == 200 and [r['id'] for r in page['data']] == [shared_id], 'peer sees shared record but not author private record')
        status, page = rpc('list_observation_export_data', {}, outsider)
        check(status == 200 and page['data'] == [], 'unassigned user cannot read either scope')
        update = {'p_id': shared_id, 'p_request_id': str(uuid.uuid4()), 'p_expected_version': 1, 'p_changes': {'meal': '절반'}}
        status, _ = rpc('update_observation', update, peer, True)
        check(status == 403, 'peer cannot edit another author')
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: rpc('update_observation', update, author, True), range(8)))
        check(all(s == 200 and row['version'] == 2 for s, row in results), 'eight edit retries leave one edit/version')
        status, error = rpc('update_observation', {**update, 'p_request_id': str(uuid.uuid4())}, author, True)
        check(status == 409 and error['message'] == 'VERSION_CONFLICT', 'stale edit cannot overwrite saved version')
        status, row = rpc('update_observation', {**update, 'p_request_id': str(uuid.uuid4()), 'p_expected_version': 2, 'p_changes': {'water': '보통'}}, admin, True)
        check(status == 200 and row['version'] == 3 and row['author_id'] == author['user']['id'], 'admin edit preserves original author')
        status, history = http(3000, 'observation_revisions?observation_id=eq.' + shared_id + '&order=version', token=peer['access_token'], method='GET')
        check(status == 200 and len(history) == 3 and history[0]['snapshot']['meal'] == '전량', 'fresh history read retains original and edited values')
        status, heads = rpc('list_latest_visible_observations', {'p_team_id': team}, peer)
        check(status == 200 and heads['data'][0]['current_observation_id'] == shared_id and heads['data'][0]['observation_version'] == 3 and heads['data'][0]['comparison_ready'] is False, 'latest list respects scope and does not invent comparison readiness')
        selection = {'p_items': [{'id': shared_id, 'version': 3, 'reflection_revision': 0}]}
        status, snapshot = rpc('prepare_observation_export', selection, peer)
        check(status == 200 and snapshot['data'][0]['reflection_status'] == 'pending', 'prepared snapshot matches persisted values and pending status')
        change = {'p_id': shared_id, 'p_version': 3, 'p_expected_revision': 0, 'p_status': 'reflected', 'p_request_id': str(uuid.uuid4())}
        status, _ = rpc('set_observation_reflection', change, peer, True)
        check(status == 403, 'read permission does not grant reflection mutation')
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: rpc('set_observation_reflection', change, author, True), range(8)))
        check(all(s == 200 and row['revision'] == 1 for s, row in results) and sql('select count(*) from public.observation_reflection_events;') == '1', 'eight status retries leave one reflection event')
        status, error = rpc('prepare_observation_export', selection, author)
        check(status == 409 and error['message'] == 'EXPORT_CONFLICT', 'stale export rejected instead of printing old state')
        selection['p_items'][0]['reflection_revision'] = 1
        status, snapshot = rpc('prepare_observation_export', selection, author)
        check(status == 200 and snapshot['data'][0]['reflection_status'] == 'reflected', 'fresh export contains confirmed stored status')
        with TemporaryDirectory(prefix='careit22-format-') as compiled:
            run(['node', str(compiler), '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'commonjs', '--outDir', compiled, str(ROOT / 'web/src/lib/db/export-format.ts')])
            snapshot_file = Path(compiled) / 'snapshot.json'
            snapshot_file.write_text(json.dumps(snapshot))
            run(['node', '-', str(Path(compiled) / 'export-format.js'), str(snapshot_file), str(output / 'fictional-records.csv')], """
const assert=require('node:assert/strict'), fs=require('node:fs');
const {createExportTable,exportTableCsv,EXPORT_FIELDS}=require(process.argv[2]);
const snapshot=JSON.parse(fs.readFileSync(process.argv[3],'utf8')), table=createExportTable(snapshot);
EXPORT_FIELDS.forEach(([key],i)=>assert.equal(table.rows[0][7+i],snapshot.data[0].fields[key]??'기록 없음'));
assert.ok(table.rows[0].includes('반영 완료')); assert.equal(table.rows[0][5],'미저장');
fs.writeFileSync(process.argv[4],exportTableCsv(table),'utf8');
""")
        check((output / 'fictional-records.csv').read_bytes().startswith(b'\xef\xbb\xbf'), 'real RPC snapshot exports all 17 fields and stored state to UTF-8 BOM CSV')
        if options.restore_check:
            archive = output / f'fictional-backup-{suffix}.dump'
            with os.fdopen(os.open(archive, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as handle:
                dump = subprocess.run(['docker','exec',db,'pg_dump','-U','supabase_admin','-d','postgres',
                    '-Fc','--schema=public','--schema=auth'], stdout=handle, stderr=subprocess.PIPE)
            check(dump.returncode == 0 and archive.stat().st_size > 0 and archive.stat().st_mode & 0o777 == 0o600,
                  'backup archive created privately from fictional public/auth schemas')
            restored_db, restored_auth, restored_rest = [f'careit24-{service}-{suffix}' for service in ['db','auth','rest']]
            start(restored_db, 'public.ecr.aws/supabase/postgres:17.12.0.000', {'POSTGRES_PASSWORD': db_password}, 'none')
            ready(restored_db)
            # Destructive clean is limited to this just-created target; no external target is accepted.
            with archive.open('rb') as handle:
                restored = subprocess.run(['docker','exec','-i',restored_db,'pg_restore','-U','supabase_admin',
                    '-d','postgres','--clean','--if-exists','--exit-on-error'], stdin=handle, capture_output=True)
            check(restored.returncode == 0, 'archive restored into new disposable target with ownership and ACLs')
            for table in ['teams','residents','team_memberships','observations','observation_revisions',
                          'observation_reflections','observation_reflection_events']:
                query = f"select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]') from public.{table} t;"
                check(sql(query) == sql(query, restored_db), 'restored rows match source: ' + table)
            sql(f"alter role supabase_auth_admin password '{db_password}'; create role careit22_rpc login noinherit password '{db_password}'; grant anon,authenticated to careit22_rpc;", restored_db)
            start(restored_auth, 'public.ecr.aws/supabase/gotrue:v2.198.0', auth_env, 'container:' + restored_db)
            ready(restored_auth, 9999, restored_db)
            start(restored_rest, 'public.ecr.aws/supabase/postgrest:v16.5', rest_env, 'container:' + restored_db)
            ready(restored_rest, 3000, restored_db)
            code, identity = http(9999, 'user', token=author['access_token'], method='GET', via=restored_db)
            check(code == 200 and identity['id'] == author['user']['id'], 'restored Auth recognizes original identity/session')
            code, login = http(9999, 'token?grant_type=password', {'email': author['user']['email'], 'password': password}, via=restored_db)
            check(code == 200 and login['user']['id'] == author['user']['id'], 'restored Auth password login succeeds')
            code, restored_snapshot = http(3000, 'rpc/prepare_observation_export', selection, login['access_token'], via=restored_db)
            check(code == 200 and restored_snapshot['data'] == snapshot['data'], 'restored authenticated export retains values/history/status')
            code, hidden = http(3000, 'rpc/list_observation_export_data', {}, outsider['access_token'], via=restored_db)
            check(code == 200 and hidden['data'] == [], 'restored ACL and RLS still deny unassigned user')
        status, renewed = http(9999, 'token?grant_type=password', {'email': author['user']['email'], 'password': password})
        status2, reread = rpc('prepare_observation_export', selection, renewed)
        check(status == 200 and status2 == 200 and reread['data'] == snapshot['data'], 'new Auth session re-reads identical saved values/status')
        status, refreshed = http(9999, 'token?grant_type=refresh_token', {'refresh_token': renewed['refresh_token']})
        check(status == 200 and refreshed['user']['id'] == author['user']['id'], 'real Auth refresh succeeds')
        status, _ = http(9999, 'logout', token=refreshed['access_token'])
        status2, _ = http(9999, 'token?grant_type=refresh_token', {'refresh_token': refreshed['refresh_token']})
        check(status == 204 and status2 == 400, 'logout revokes refresh session (not a claim of instant JWT revocation)')
        sql(f"delete from public.team_memberships where user_id='{author['user']['id']}';")
        status, _ = rpc('prepare_observation_export', selection, author)
        check(status == 404, 'membership revocation removes access to own shared export')
        status, private_page = rpc('list_latest_visible_observations', {}, author)
        check(status == 200 and private_page['data'][0]['current_observation_id'] == private_id, 'membership revocation preserves private scope')
        report = {'passed_checks': passed, 'count': len(passed), 'services': {'postgres': '17.12.0.000', 'auth': '2.198.0', 'postgrest': '16.5'},
                  'auth_method': 'real disposable email/password Auth sessions, not GitHub OAuth',
                  'data': 'fictional', 'hosted_or_production_access': False, 'restore_rehearsal': options.restore_check,
                  'not_verified': ['GitHub OAuth', 'hosted/Production', 'browser UI/real devices', 'PDF/print', 'unconnected V3/comparison/handover repositories']}
        (output / 'integration-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        print(f'Wrote sanitized results and fictional CSV to {output}', flush=True)
    finally:
        for name in reversed(started):
            subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
        print('Removed disposable integration services', flush=True)


if __name__ == '__main__':
    main()
