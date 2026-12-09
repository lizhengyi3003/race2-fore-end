import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const regression = String.raw`
import copy, hashlib, io, json, os, re, runpy, socket, subprocess, sys, tempfile
import unittest, urllib.request, zipfile
from pathlib import Path
from unittest.mock import patch

root = Path(sys.argv[1])
group = sys.argv[2]
ref = os.environ.get('RACE3_WORKFLOW_REF')
workflow = (subprocess.check_output(['git', 'show', ref + ':.github/workflows/deploy.yml'], cwd=root).decode()
            if ref else (root / '.github/workflows/deploy.yml').read_text(encoding='utf-8'))
after = workflow.split('      - name: Publish only after an explicitly authorized phase\n', 1)[1]
block = after.split("          python - <<'PY'\n", 1)[1].split('\n          PY', 1)[0]
code = '\n'.join(line[10:] if line.startswith('          ') else line for line in block.splitlines())
release = dict(repository='lizhengyi3003/race2-fore-end', source_sha='a'*40,
               ci_run_id='48345628726', ci_run_attempt='1', artifact_id='16305396006',
               artifact_digest='b'*64, payload_sha256='c'*64)
config = json.loads((root / 'wrangler.jsonc').read_text(encoding='utf-8'))
version = '11111111-2222-3333-4444-555555555555'

class OfflinePublication(unittest.TestCase):
    def fixture(self, operation='production', change=None):
        change = change or {}
        temporary = tempfile.TemporaryDirectory(prefix='race3-p2-contract-')
        self.addCleanup(temporary.cleanup)
        folder = Path(temporary.name)
        verified = folder / 'race3-verified'
        payload = verified / 'payload'
        (payload / 'node_modules/wrangler').mkdir(parents=True)
        identity = dict(release, **change.get('release', {}))
        manifest = dict(schema=1, repository=identity['repository'], source_sha=identity['source_sha'],
                        ci_run_id=identity['ci_run_id'], ci_run_attempt=identity['ci_run_attempt'],
                        payload_sha256=identity['payload_sha256'], files=[], toolchain={'wrangler':'4.172.1'})
        (verified / 'verified.json').write_text(json.dumps(identity))
        (verified / 'release-manifest.json').write_text(json.dumps(manifest))
        (payload / 'wrangler.json').write_text(json.dumps(config))
        (payload / 'node_modules/wrangler/package.json').write_text('{"version":"4.172.1"}')
        stamp = dict(source_sha=identity['source_sha'])
        (payload / 'dist').mkdir()
        (payload / 'dist/release-stamp.json').write_text(json.dumps(stamp))
        env = dict(RUNNER_TEMP=str(folder), OPERATION=operation,
                   GITHUB_RUN_ID='48346000001', GITHUB_RUN_ATTEMPT='1',
                   PREVIEW_WORKER_NAME='race-fore-end-preview-fixture',
                   PREVIEW_BACKEND_ORIGIN='https://FIXTURE.invalid:443/',
                   PREVIEW_URL='https://race-fore-end-preview-fixture.account.workers.dev')
        with patch.dict(os.environ, env):
            scope = {'__name__':'offline_fixture'}
            exec(compile(code, 'actual-publication-workflow.py', 'exec'), scope)
        scope['github'] = lambda *a, **kw: {'sha': identity['source_sha']}
        scope['_verify_preview_receipt'] = scope['verify_preview_receipt']
        scope['verify_preview_receipt'] = lambda: {'scope':'preview prerequisite mocked; separately tested below'}
        capture = {}
        def cloud(path):
            if path.endswith('/settings'): return {'bindings':[]}
            if path.endswith('/deployments'):
                return {'deployments':[{'id':'deployment-fixture', 'versions':[{'version_id':version,'percentage':100}]}]}
            if '/domains?' in path:
                return [dict(hostname='assess.feichuan.ltd', service='race-fore-end',
                             environment='production', id='domain-fixture', zone_id='zone-fixture',
                             **{}) | change.get('domain', {})]
            if path.endswith('/subdomain'): return {'enabled':True,'previews_enabled':False}
            if path.endswith('/versions/' + version):
                message = capture['message']
                if change.get('message') == 'wrong': message = 'wrong-provider-commitment'
                if change.get('message') == 'truncated': message = message[:-1]
                return {'annotations':{'workers/tag':'git-' + identity['source_sha'], 'workers/message':message},
                        'resources':{'script':{'etag':'fixture-etag'}, 'bindings':[
                            {'name':'WORKER_VERSION','type':'version_metadata'},
                            {'name':'BACKEND_ORIGIN','text':capture['config']['vars']['BACKEND_ORIGIN']} ]}}
            raise AssertionError('Unexpected provider fixture request: ' + path)
        scope['cf'] = cloud
        def child(args, **kwargs):
            capture['message'] = args[args.index('--message')+1]
            capture['tag'] = args[args.index('--tag')+1]
            capture['config'] = json.loads(Path(args[args.index('--config')+1]).read_text())
            Path(kwargs['env']['WRANGLER_OUTPUT_FILE_PATH']).write_text(json.dumps({
                'type':'deploy','worker_name':capture['config']['name'],'version_id':version}) + '\n')
            return subprocess.CompletedProcess(args, 0)
        def response(url, **kwargs):
            expected_url = env['PREVIEW_URL']
            if url == expected_url + '/release-stamp.json': value = stamp
            elif url == expected_url + '/healthz':
                value = {'status':'ok','service':'race3-frontend','revision':'git-' + identity['source_sha']}
            else: raise AssertionError('Unexpected URL fixture request: ' + str(url))
            data = io.BytesIO(json.dumps(value).encode())
            data.headers = {'Cache-Control':'no-store'}
            return data
        def invoke():
            # All provider, CLI and socket entry points are replaced; no remote resources exist here.
            with patch.dict(os.environ, env), patch('subprocess.run', side_effect=child), \
                 patch('runpy.run_path', return_value={'validate_payload':lambda *a: manifest}), \
                 patch('urllib.request.urlopen', side_effect=response), \
                 patch('socket.create_connection', side_effect=AssertionError('Network forbidden')), \
                 patch('socket.socket.connect', side_effect=AssertionError('Network forbidden')):
                scope['main']()
            return capture, json.loads((folder / 'race3-receipt/receipt.json').read_text()), manifest
        return scope, invoke

class Domain(OfflinePublication):
    def test_valid_domain_without_enabled_completes_production(self):
        _, invoke = self.fixture()
        _, receipt, _ = invoke()
        self.assertEqual(receipt['status'], 'success')
        self.assertNotIn('enabled', receipt['after_domains'][0])
    def test_wrong_hostname_service_environment_rejected(self):
        for field, value in [('hostname','other.invalid'),('service','other-worker'),('environment','staging'),
                             ('environment',None)]:
            with self.subTest(field=field,value=value):
                _, invoke = self.fixture(change={'domain':{field:value}})
                with self.assertRaisesRegex(ValueError, 'Production custom domain mismatch'): invoke()

class Message(OfflinePublication):
    def test_preview_receipt_requires_the_complete_commitment(self):
        scope, invoke = self.fixture(operation='preview')
        _, original, _ = invoke()
        for change in [None,'provider_message','manifest_sha256','release']:
            with self.subTest(change=change):
                receipt = copy.deepcopy(original)
                if change == 'release': receipt['provenance']['release']['artifact_id'] = '16305396007'
                elif change: receipt['provenance'][change] = 'forged'
                data = io.BytesIO()
                with zipfile.ZipFile(data,'w') as z: z.writestr('receipt.json',json.dumps(receipt))
                archive = data.getvalue()
                digest = hashlib.sha256(archive).hexdigest()
                artifact = dict(expired=False,digest='sha256:'+digest,
                                name='race3-publish-preview-48346000001-1',workflow_run={'id':48346000001})
                run = dict(path='.github/workflows/deploy.yml',event='workflow_dispatch',head_branch='main',
                           head_sha=release['source_sha'],conclusion='success',repository={'full_name':release['repository']},
                           id=48346000001,run_attempt=1)
                def github(path,binary=False):
                    if path == 'actions/artifacts/404': return artifact
                    if path == 'actions/runs/48346000001': return run
                    if path == 'actions/artifacts/404/zip' and binary: return archive
                    raise AssertionError('Unexpected GitHub fixture request: '+path)
                with patch.dict(scope,github=github), patch.dict(os.environ,{
                     'PREVIEW_RECEIPT_ID':'404','PREVIEW_RECEIPT_DIGEST':digest,'PREVIEW_REVIEWED':'true'}), \
                     patch('urllib.request.urlopen',side_effect=AssertionError('Network forbidden')):
                    if change:
                        with self.assertRaisesRegex(ValueError,'Preview provenance commitment mismatch'):
                            scope['_verify_preview_receipt']()
                    else:
                        self.assertEqual(scope['_verify_preview_receipt']()['version_id'],version)
    def test_realistic_ids_have_bounded_exact_deterministic_commitment(self):
        scope, invoke = self.fixture(operation='preview')
        captured, receipt, manifest = invoke()
        message = captured['message']
        self.assertLessEqual(len(message.encode('utf-8')), 100)
        self.assertEqual(captured['tag'], 'git-' + release['source_sha'])
        self.assertEqual(receipt['release'], release)
        provenance = receipt['provenance']
        self.assertEqual(provenance['release'], release)
        expected_manifest = hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(',',':'), ensure_ascii=False).encode()).hexdigest()
        self.assertEqual(provenance['manifest_sha256'], expected_manifest)
        commitment = dict(schema=1, release=release, manifest_sha256=expected_manifest)
        expected = 'race3:v1:sha256:' + hashlib.sha256(json.dumps(commitment,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
        self.assertEqual(message, expected)
        self.assertEqual(provenance['provider_message'], message)
        self.assertEqual(scope['release_provenance'](release, manifest), provenance)
    def test_distinct_full_tuples_commit_differently(self):
        messages = set()
        for update in [{},{'ci_run_id':'48345628727'},{'artifact_id':'16305396007'},
                       {'ci_run_attempt':'2'},{'payload_sha256':'d'*64},{'artifact_digest':'e'*64},
                       {'source_sha':'f'*40},{'repository':'fixture/other-repository'}]:
            _, invoke = self.fixture(operation='preview', change={'release':update})
            capture, _, _ = invoke()
            self.assertLessEqual(len(capture['message'].encode()),100)
            messages.add(capture['message'])
        self.assertEqual(len(messages),8)
    def test_wrong_or_truncated_provider_message_rejected(self):
        for value in ['wrong','truncated']:
            with self.subTest(value=value):
                _, invoke = self.fixture(operation='preview', change={'message':value})
                with self.assertRaisesRegex(ValueError,'Version provenance mismatch'): invoke()

class Origin(OfflinePublication):
    def scope(self): return self.fixture(operation='preview')[0]
    def test_both_production_default_port_and_case_equivalents_rejected(self):
        scope = self.scope()
        for host in ['assess-api.feichuan.ltd','backend.intellicoretech.cn']:
            for value in ['https://' + host + ':443', 'https://' + host.upper(),
                          'HTTPS://' + host.upper() + ':0443/']:
                with self.subTest(value=value):
                    with self.assertRaisesRegex(ValueError,'production backend'):
                        scope['environment_config'](config,'preview','race-fore-end-preview-fixture',value)
    def test_allowed_origin_normalized_and_written_to_config(self):
        scope = self.scope()
        for value, expected in [('HTTPS://FIXTURE.invalid:443/','https://fixture.invalid'),
                                ('https://FIXTURE.invalid:8443','https://fixture.invalid:8443')]:
            with self.subTest(value=value):
                output = scope['environment_config'](config,'preview','race-fore-end-preview-fixture',value)
                self.assertEqual(output['vars']['BACKEND_ORIGIN'],expected)
                self.assertEqual(scope['origin'](value),expected)
                self.assertEqual(output['routes'],[])
                self.assertFalse(output['preview_urls'])
                self.assertEqual(output['version_metadata'],config['version_metadata'])
    def test_port_credentials_path_query_fragment_ambiguities_rejected(self):
        scope = self.scope()
        invalid = ['https://fixture.invalid:bad','https://fixture.invalid:65536','https://fixture.invalid:0',
                   'https://fixture.invalid:','https://user:pass@fixture.invalid','https://@fixture.invalid',
                   'https://fixture.invalid/path','https://fixture.invalid?','https://fixture.invalid#',
                   ' https://fixture.invalid','https://fixture.invalid\n','https://fixture.invalid\\evil',
                   'http://fixture.invalid','https://fixture.invalid.','https://fixture%2einvalid']
        for value in invalid:
            with self.subTest(value=value):
                with self.assertRaises(ValueError): scope['origin'](value)

suite = unittest.defaultTestLoader.loadTestsFromTestCase({'domain':Domain,'message':Message,'origin':Origin}[group])
result = unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(not result.wasSuccessful())
`

for (const group of ['domain', 'message', 'origin']) {
  test(`offline release regression: ${group}`, () => {
    const result = spawnSync(process.env.PYTHON || 'python', ['-c', regression, root, group], {
      cwd: root, encoding: 'utf8', timeout: 30_000,
    })
    assert.equal(result.error, undefined, result.error?.message)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  })
}
