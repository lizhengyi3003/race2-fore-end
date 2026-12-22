import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const regression = String.raw`
import copy, hashlib, io, json, os, re, runpy, socket, subprocess, sys, tempfile
import tarfile, unittest, urllib.request, zipfile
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
locked_wrangler = json.loads((root / 'package-lock.json').read_text(encoding='utf-8'))['packages']['node_modules/wrangler']['version']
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
                        payload_sha256=identity['payload_sha256'], files=[], toolchain={'wrangler':locked_wrangler})
        (verified / 'verified.json').write_text(json.dumps(identity))
        (verified / 'release-manifest.json').write_text(json.dumps(manifest))
        (payload / 'wrangler.json').write_text(json.dumps(config))
        (payload / 'node_modules/wrangler/package.json').write_text(json.dumps({'version':locked_wrangler}))
        stamp = dict(source_sha=identity['source_sha'])
        (payload / 'dist').mkdir()
        (payload / 'dist/release-stamp.json').write_text(json.dumps(stamp))
        env = dict(RUNNER_TEMP=str(folder), OPERATION=operation,
                   GITHUB_RUN_ID='48346000001', GITHUB_RUN_ATTEMPT='1',
                   GH_TOKEN='fixture-github-token', CLOUDFLARE_API_TOKEN='fixture-cloudflare-token',
                   PREVIEW_WORKER_NAME='race-fore-end-preview-fixture',
                   PREVIEW_BACKEND_ORIGIN='https://FIXTURE.invalid:443/',
                   PREVIEW_URL='https://race-fore-end-preview-fixture.account.workers.dev')
        with patch.dict(os.environ, env):
            scope = {'__name__':'offline_fixture'}
            exec(compile(code, 'actual-publication-workflow.py', 'exec'), scope)
        scope['_github_scoped'] = scope['github']
        capture = {}
        def github(path, *args, **kwargs):
            if path == 'commits/main':
                sequence = change.get('main_sha_sequence', [identity['source_sha']])
                index = capture.get('main_sha_reads', 0)
                capture['main_sha_reads'] = index + 1
                return {'sha':sequence[min(index, len(sequence)-1)]}
            return {'sha':identity['source_sha']}
        scope['github'] = github
        scope['_verify_preview_receipt'] = scope['verify_preview_receipt']
        scope['verify_preview_receipt'] = lambda: {'scope':'preview prerequisite mocked; separately tested below'}
        scope['_capture'] = capture
        scope['_folder'] = folder
        def cloud(path):
            if path.endswith('/settings'): return {'bindings':[]}
            if path.endswith('/deployments'):
                return {'deployments':[{'id':'deployment-fixture', 'versions':[{'version_id':version,'percentage':100}]}]}
            if '/domains?' in path:
                if capture.get('wrangler_env') and 'domains_after' in change:
                    return change['domains_after']
                if not capture.get('wrangler_env') and 'domains_before' in change:
                    return change['domains_before']
                if operation == 'preview': return []
                return [dict(hostname='assess.feichuan.ltd', service='race-fore-end',
                             environment='production', id='domain-fixture', zone_id='zone-fixture',
                             **{}) | change.get('domain', {})]
            if path.endswith('/workers/subdomain'):
                account_subdomain = change.get('account_subdomain','account')
                if capture.get('wrangler_env') and 'account_subdomain_after' in change:
                    account_subdomain = change['account_subdomain_after']
                return {'subdomain':account_subdomain}
            if path.endswith('/subdomain'):
                return {'enabled':capture.get('config', config)['workers_dev'],
                        'previews_enabled':False} | change.get('subdomain', {})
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
            capture['wrangler_env'] = kwargs['env']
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
            suffix = url[len(expected_url):] if url.startswith(expected_url) else ''
            data.geturl = lambda: change.get('final_urls', {}).get(suffix, change.get('final_url', url))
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
    def test_case_and_terminal_dot_are_normalized_for_the_exact_domain(self):
        _, invoke = self.fixture(change={'domains_after':[{
            'hostname':'ASSESS.FEICHUAN.LTD.', 'service':'RACE-FORE-END', 'environment':'PRODUCTION',
            'id':'domain-fixture', 'zone_id':'zone-fixture'}]})
        _, receipt, _ = invoke()
        self.assertEqual(receipt['status'], 'success')
        self.assertEqual(len(receipt['after_domains']), 1)
    def test_extra_production_custom_domain_is_rejected(self):
        expected = {'hostname':'assess.feichuan.ltd', 'service':'race-fore-end', 'environment':'production'}
        extra = {'hostname':'extra.feichuan.ltd', 'service':'race-fore-end', 'environment':'production'}
        _, invoke = self.fixture(change={'domains_after':[expected, extra]})
        with self.assertRaisesRegex(ValueError, 'Production custom domain mismatch'):
            invoke()
    def test_duplicate_production_custom_domain_is_rejected(self):
        expected = {'hostname':'assess.feichuan.ltd', 'service':'race-fore-end', 'environment':'production'}
        _, invoke = self.fixture(change={'domains_after':[expected, dict(expected)]})
        with self.assertRaisesRegex(ValueError, 'Production custom domain mismatch'):
            invoke()
    def test_wrong_hostname_service_environment_rejected(self):
        for field, value in [('hostname','other.invalid'),('service','other-worker'),('environment','staging'),
                             ('environment',None)]:
            with self.subTest(field=field,value=value):
                _, invoke = self.fixture(change={'domain':{field:value}})
                with self.assertRaisesRegex(ValueError, 'Production custom domain mismatch'): invoke()
    def test_preview_with_no_custom_domains_is_accepted(self):
        _, invoke = self.fixture(operation='preview')
        _, receipt, _ = invoke()
        self.assertEqual(receipt['before']['domains'], [])
        self.assertEqual(receipt['after_domains'], [])
    def test_preview_custom_domain_before_upload_blocks_wrangler(self):
        scope, invoke = self.fixture(operation='preview', change={
            'domains_before':[{'hostname':'preview.attached.invalid','service':'race-fore-end-preview-fixture',
                               'environment':'preview'}],
        })
        with self.assertRaisesRegex(ValueError, 'Preview Worker has Custom Domains before upload'):
            invoke()
        self.assertNotIn('wrangler_env', scope['_capture'])
        receipt = json.loads((scope['_folder']/'race3-receipt/receipt.json').read_text())
        self.assertEqual(receipt['status'], 'failed-needs-review')
    def test_preview_custom_domain_after_upload_fails_readback(self):
        scope, invoke = self.fixture(operation='preview', change={
            'domains_after':[{'hostname':'preview.attached.invalid','service':'race-fore-end-preview-fixture',
                              'environment':'preview'}],
        })
        with self.assertRaisesRegex(ValueError, 'Preview Worker has Custom Domains after upload'):
            invoke()
        self.assertIn('wrangler_env', scope['_capture'])
        receipt = json.loads((scope['_folder']/'race3-receipt/receipt.json').read_text())
        self.assertEqual(receipt['status'], 'failed-needs-review')

class Message(OfflinePublication):
    def test_preview_receipt_requires_the_complete_commitment(self):
        scope, invoke = self.fixture(operation='preview')
        _, original, _ = invoke()
        cases = [(None,None),('provider_message','Preview provenance commitment mismatch'),
                 ('manifest_sha256','Preview provenance commitment mismatch'),
                 ('release','Preview provenance commitment mismatch'),
                 ('worker','Preview receipt Worker does not match the approved preview Worker'),
                 ('preview_url','Preview receipt URL does not match the provider-reported subdomain'),
                 ('account_subdomain','Preview host does not match exact Worker origin')]
        for change, error in cases:
            with self.subTest(change=change):
                receipt = copy.deepcopy(original)
                if change == 'release': receipt['provenance']['release']['artifact_id'] = '16305396007'
                elif change in ['provider_message','manifest_sha256']:
                    receipt['provenance'][change] = 'forged'
                elif change == 'worker': receipt['worker'] = 'race-fore-end-preview-impostor'
                elif change == 'preview_url': receipt['preview_url'] = 'https://race-fore-end-preview-impostor.account.workers.dev'
                elif change == 'account_subdomain': receipt['account_subdomain']['subdomain'] = 'wrong-account'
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
                     'PREVIEW_RECEIPT_ID':'404','PREVIEW_RECEIPT_DIGEST':digest,'PREVIEW_REVIEWED':'true',
                     'PREVIEW_WORKER_NAME':'race-fore-end-preview-fixture',
                     'PREVIEW_URL':'https://race-fore-end-preview-fixture.account.workers.dev'}), \
                     patch('urllib.request.urlopen',side_effect=AssertionError('Network forbidden')):
                    if error:
                        with self.assertRaisesRegex(ValueError,error):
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
        for host in ['assess-api.feichuan.ltd','assess.feichuan.ltd']:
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

    def test_preview_requires_the_exact_provider_worker_host_and_https_443(self):
        scope = self.scope()
        accepted = scope['preview_origin']('HTTPS://race-fore-end-preview-fixture.account.workers.dev:443/',
                                           'race-fore-end-preview-fixture', 'account')
        self.assertEqual(accepted, 'https://race-fore-end-preview-fixture.account.workers.dev')
        for value in [
            'https://race-fore-end-preview-fixture.evil.workers.dev',
            'https://race-fore-end-preview-fixture.account.extra.workers.dev',
            'https://other-worker.account.workers.dev',
            'https://race-fore-end-preview-fixture.account.workers.dev:8443',
        ]:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    scope['preview_origin'](value, 'race-fore-end-preview-fixture', 'account')

    def test_preview_rejects_cross_host_and_path_changing_receipt_redirects(self):
        for final_urls in [
            {'/release-stamp.json':'https://other.account.workers.dev/release-stamp.json'},
            {'/healthz':'https://other.account.workers.dev/healthz'},
            {'/release-stamp.json':'https://race-fore-end-preview-fixture.account.workers.dev/other.json'},
        ]:
            with self.subTest(final_urls=final_urls):
                _, invoke = self.fixture(operation='preview', change={'final_urls':final_urls})
                with self.assertRaisesRegex(ValueError, 'redirected outside the exact requested URL'):
                    invoke()

class Policy(OfflinePublication):
    def test_production_preserves_main_endpoint_policy_and_input(self):
        scope, invoke = self.fixture()
        before = copy.deepcopy(config)
        self.assertIs(config['workers_dev'], False)
        self.assertIs(config['preview_urls'], False)
        self.assertEqual(scope['environment_config'](config,'production','',''), before)
        captured, receipt, _ = invoke()
        self.assertEqual(captured['config'], before)
        self.assertIs(receipt['subdomain']['enabled'], False)
        self.assertEqual(config, before)

    def test_preview_only_changes_the_four_approved_fields(self):
        scope, invoke = self.fixture(operation='preview')
        before = copy.deepcopy(config)
        changed = scope['environment_config'](config,'preview','race-fore-end-preview-fixture','HTTPS://FIXTURE.invalid:443/')
        self.assertEqual(changed['name'],'race-fore-end-preview-fixture')
        self.assertEqual(changed['vars'],{'BACKEND_ORIGIN':'https://fixture.invalid'})
        self.assertEqual(changed['routes'],[])
        self.assertIs(changed['workers_dev'],True)
        self.assertIs(changed['preview_urls'],False)
        for key in set(config)-{'name','vars','routes','workers_dev'}:
            self.assertEqual(changed[key],config[key])
        captured, receipt, _ = invoke()
        self.assertEqual(captured['config'],changed)
        self.assertIs(receipt['subdomain']['enabled'],True)
        self.assertEqual(receipt['preview_url'],'https://race-fore-end-preview-fixture.account.workers.dev')
        self.assertIs(receipt['before']['subdomain']['enabled'],False)
        self.assertNotIn('subdomain', receipt['before']['subdomain'])
        self.assertEqual(receipt['before']['account_subdomain'],{'subdomain':'account'})
        self.assertEqual(receipt['account_subdomain'],{'subdomain':'account'})
        self.assertEqual(receipt['before']['domains'],[])
        self.assertEqual(receipt['after_domains'],[])
        self.assertEqual(config,before)

    def test_preview_account_subdomain_change_after_upload_fails_readback(self):
        _, invoke = self.fixture(operation='preview', change={'account_subdomain_after':'changed-account'})
        with self.assertRaisesRegex(ValueError, 'Provider workers.dev subdomain changed during preview publication'):
            invoke()

    def test_phase_endpoint_or_version_url_readback_drift_rejected(self):
        for operation, policy in [('production',{'enabled':True}),('preview',{'enabled':False}),
                                  ('production',{'previews_enabled':True}),('preview',{'previews_enabled':True})]:
            with self.subTest(operation=operation,policy=policy):
                _, invoke = self.fixture(operation=operation,change={'subdomain':policy})
                with self.assertRaisesRegex(ValueError,'origin/version-preview policy drift'): invoke()

    def test_reenabled_production_policy_rejected_before_environment_override(self):
        scope, _ = self.fixture()
        for key in ['workers_dev','preview_urls']:
            for operation in ['production','preview']:
                with self.subTest(key=key,operation=operation):
                    forged = copy.deepcopy(config)
                    forged[key] = True
                    with self.assertRaisesRegex(ValueError,'Production endpoint/version-preview policy drift'):
                        scope['environment_config'](forged,operation,'race-fore-end-preview-fixture','https://fixture.invalid')

class MainCI(OfflinePublication):
    def test_local_deploy_script_cannot_bypass_the_candidate_contract(self):
        package = json.loads((root/'package.json').read_text(encoding='utf-8'))
        self.assertIn('Direct publication is disabled', package['scripts']['deploy'])
        self.assertNotIn('wrangler deploy', package['scripts']['deploy'])

    def verifier(self):
        after = workflow.split('          cat > "$RUNNER_TEMP/verify-release.py" <<\'PY\'\n',1)[1]
        block = after.split('\n          PY',1)[0]
        code = '\n'.join(line[10:] if line.startswith('          ') else line for line in block.splitlines())
        scope = {'__name__':'offline_verifier'}
        exec(compile(code,'actual-release-verifier.py','exec'),scope)
        return scope

    def run_fixture(self, verifier):
        return dict(repository={'full_name':verifier['REPO']},head_repository={'full_name':verifier['REPO']},
                    path=verifier['WORKFLOW'],event='push',head_branch='main',status='completed',
                    conclusion='success',head_sha=release['source_sha'],run_attempt=1)

    def payload_fixture(self, config_change=None):
        verifier = self.verifier()
        identity = dict(repository=verifier['REPO'], source_sha=release['source_sha'],
                        ci_run_id=release['ci_run_id'], ci_run_attempt=release['ci_run_attempt'],
                        workflow_ref=verifier['REPO'] + '/' + verifier['WORKFLOW'] + '@refs/heads/main')
        deployed_config = copy.deepcopy(config)
        deployed_config.pop('$schema', None)
        deployed_config['main'] = 'cloudflare/site-worker.js'
        deployed_config['assets']['directory'] = './dist'
        if config_change: config_change(deployed_config)
        payload = {
            'cloudflare/site-worker.js':(root/'cloudflare/site-worker.js').read_bytes(),
            'package.json':(root/'package.json').read_bytes(),
            'package-lock.json':(root/'package-lock.json').read_bytes(),
            'wrangler.json':verifier['canonical'](deployed_config),
            'dist/index.html':b'<!doctype html><title>offline release fixture</title>',
        }
        asset_entry = dict(path='index.html', size=len(payload['dist/index.html']),
                           sha256=verifier['sha'](payload['dist/index.html']))
        stamp = dict(schema=1, **identity,
                     assets_sha256=verifier['sha'](verifier['canonical']([asset_entry])))
        payload['dist/release-stamp.json'] = verifier['canonical'](stamp)
        entries = [dict(path=path, size=len(data), sha256=verifier['sha'](data))
                   for path, data in sorted(payload.items())]
        manifest = dict(schema=1, **identity, files=entries,
                        payload_sha256=verifier['sha'](verifier['canonical'](entries)),
                        source_config_sha256=verifier['sha']((root/'wrangler.jsonc').read_bytes()),
                        toolchain={'node':'v24.19.0','npm':'11.17.0','wrangler':locked_wrangler},
                        production=dict(account_id=deployed_config['account_id'],
                                        worker=deployed_config['name'],
                                        backend=deployed_config['vars']['BACKEND_ORIGIN'],
                                        routes=deployed_config['routes']))
        files = {'payload/'+path:data for path,data in payload.items()}
        files['release-manifest.json'] = verifier['canonical'](manifest)
        expected = {key:identity[key] for key in ['repository','source_sha','ci_run_id','ci_run_attempt']}
        return verifier, expected, files, manifest

    def archive_fixture(self, files, extra_zip=False, unsafe_path=False):
        compressed = io.BytesIO()
        with tarfile.open(fileobj=compressed, mode='w:gz') as archive:
            for name, data in sorted(files.items()):
                info = tarfile.TarInfo(name)
                info.size = len(data)
                info.mtime = 0
                archive.addfile(info, io.BytesIO(data))
            if unsafe_path:
                info = tarfile.TarInfo('payload/../outside.txt')
                info.size = 1
                archive.addfile(info, io.BytesIO(b'x'))
        result = io.BytesIO()
        with zipfile.ZipFile(result, 'w', zipfile.ZIP_DEFLATED) as zipped:
            zipped.writestr('release.tgz', compressed.getvalue())
            if extra_zip: zipped.writestr('unexpected.txt', b'x')
        return result.getvalue()

    def test_main_and_dev_docs_and_maintenance_pushes_have_no_path_filters(self):
        ci = (subprocess.check_output(['git','show',ref+':.github/workflows/ci.yml'],cwd=root).decode()
              if ref else (root/'.github/workflows/ci.yml').read_text(encoding='utf-8'))
        events = ci.split('\non:\n',1)[1].split('\npermissions:',1)[0]
        push = re.search(r'^  push:\n((?:^ {4}.*\n)+)',events,re.M).group(1)
        self.assertEqual(re.findall(r'^  ([a-z_]+):',events,re.M),['push','pull_request','workflow_dispatch'])
        self.assertEqual(push.strip(),'branches: [main, dev]',
                         'README.md, docs/** and both maintenance configuration paths must trigger main/dev CI')
        self.assertNotRegex(ci.split('\n  build:\n',1)[1],r'(?m)^    if:',
                            'The candidate job must not skip documentation-only pushes')
        self.assertIn('- name: Prepare content-addressed release',ci)
        self.assertIn('name: race3-frontend-release-'+chr(36)+'{{ github.run_id }}-'+chr(36)+'{{ github.run_attempt }}',ci)

    def test_verifier_keeps_same_repository_main_push_sha_and_attempt_guards(self):
        verifier = self.verifier()
        run = self.run_fixture(verifier)
        verifier['validate_run'](run,release['source_sha'],'1')
        for change in [{'repository':{'full_name':'other/repo'}},{'head_repository':{'full_name':'other/fork'}},
                       {'event':'pull_request'},{'head_branch':'dev'},{'head_sha':'f'*40},{'run_attempt':2}]:
            with self.subTest(change=change):
                with self.assertRaises(ValueError):
                    verifier['validate_run'](dict(run,**change),release['source_sha'],'1')

    def test_superseded_candidate_is_rejected_before_artifact_download(self):
        verifier = self.verifier()
        calls = []
        def api(path,binary=False):
            calls.append(path)
            if path == 'actions/runs/48345628726/attempts/1': return self.run_fixture(verifier)
            if path == 'commits/main': return {'sha':'f'*40}
            raise AssertionError('Superseded candidate must not reach artifacts or network: '+path)
        with tempfile.TemporaryDirectory(prefix='race3-ci-contract-') as folder:
            event = Path(folder)/'event.json'
            event.write_text(json.dumps({'workflow_run':dict(id=48345628726,run_attempt=1,head_sha=release['source_sha'])}))
            with patch.dict(os.environ,{'GITHUB_EVENT_PATH':str(event),'GITHUB_EVENT_NAME':'workflow_run','OPERATION':'prepare'}), \
                 patch.dict(verifier,api=api):
                with self.assertRaisesRegex(ValueError,'Superseded main revision'): verifier['main']()
        self.assertEqual(calls,['actions/runs/48345628726/attempts/1','commits/main'])

    def test_expired_artifact_is_rejected_without_download(self):
        verifier = self.verifier()
        with patch.dict(verifier,api=lambda *a,**kw:self.fail('Expired artifact cannot be downloaded')):
            with self.assertRaisesRegex(ValueError,'Expired artifact'):
                verifier['checked_download']({'expired':True},'b'*64)

    def test_changed_artifact_zip_bytes_fail_old_expected_digest_before_publish(self):
        verifier, _, files, _ = self.payload_fixture()
        expected_zip = self.archive_fixture(files)
        changed_files = dict(files)
        changed_files['payload/dist/index.html'] = b'<html>changed after upload</html>'
        downloaded_zip = self.archive_fixture(changed_files)
        expected_digest = hashlib.sha256(expected_zip).hexdigest()
        downloaded_digest = hashlib.sha256(downloaded_zip).hexdigest()
        self.assertNotEqual(expected_digest, downloaded_digest)
        artifact_id = '16305396006'
        run_id = release['ci_run_id']
        run = self.run_fixture(verifier)
        artifact = dict(id=int(artifact_id), expired=False, digest='sha256:'+expected_digest,
                        name='race3-frontend-release-'+run_id+'-1',
                        workflow_run={'id':int(run_id),'head_sha':release['source_sha']})
        calls = []
        def api(path, binary=False):
            calls.append(path)
            if path == 'actions/runs/'+run_id+'/attempts/1': return run
            if path == 'commits/main': return {'sha':release['source_sha']}
            if path == 'actions/runs/'+run_id+'/artifacts?per_page=100': return {'artifacts':[artifact]}
            if path == 'actions/artifacts/'+artifact_id+'/zip' and binary: return downloaded_zip
            raise AssertionError('Unexpected artifact verifier call: '+path)
        def reject_archive_parse(*args, **kwargs):
            self.fail('Changed ZIP must fail its SHA-256 check before release_files')
        with tempfile.TemporaryDirectory(prefix='race3-zip-digest-') as folder:
            event = Path(folder)/'event.json'
            event.write_text('{}')
            env = dict(GITHUB_EVENT_PATH=str(event), GITHUB_EVENT_NAME='workflow_dispatch',
                       OPERATION='prepare', INPUT_CI_RUN_ID=run_id, INPUT_CI_RUN_ATTEMPT='1',
                       INPUT_ARTIFACT_ID=artifact_id, INPUT_ARTIFACT_DIGEST=expected_digest,
                       INPUT_PAYLOAD_SHA256=release['payload_sha256'], RUNNER_TEMP=folder)
            with patch.dict(os.environ, env), patch.dict(verifier, api=api, release_files=reject_archive_parse):
                with self.assertRaisesRegex(ValueError, 'Downloaded ZIP digest mismatch'):
                    verifier['main']()
        self.assertEqual(calls, [
            'actions/runs/'+run_id+'/attempts/1',
            'commits/main',
            'actions/runs/'+run_id+'/artifacts?per_page=100',
            'actions/artifacts/'+artifact_id+'/zip',
        ])
        publish = workflow.split('\n  publish:\n',1)[1]
        self.assertTrue(publish.startswith('    needs: verify\n'),
                        'Artifact verifier failure must block the publisher job')
        print('ZIP digest fixture expected='+expected_digest+' downloaded='+downloaded_digest)

    def test_release_files_and_payload_accept_a_valid_stamped_candidate(self):
        verifier, expected, files, manifest = self.payload_fixture()
        decoded = verifier['release_files'](self.archive_fixture(files))
        self.assertEqual(decoded, files)
        self.assertEqual(verifier['validate_payload'](decoded, expected), manifest)

    def test_release_files_rejects_extra_zip_entries_and_unsafe_tar_paths(self):
        verifier, _, files, _ = self.payload_fixture()
        with self.assertRaisesRegex(ValueError, 'Unexpected artifact ZIP entries'):
            verifier['release_files'](self.archive_fixture(files, extra_zip=True))
        with self.assertRaisesRegex(ValueError, 'Unsafe archive path'):
            verifier['release_files'](self.archive_fixture(files, unsafe_path=True))

    def test_payload_inventory_and_digest_tampering_are_rejected(self):
        verifier, expected, files, _ = self.payload_fixture()
        changed_bytes = dict(files)
        changed_bytes['payload/dist/index.html'] = b'<script>tampered()</script>'
        with self.assertRaisesRegex(ValueError, 'Payload file inventory mismatch'):
            verifier['validate_payload'](changed_bytes, expected)

        changed_digest = dict(files)
        manifest = json.loads(changed_digest['release-manifest.json'])
        manifest['payload_sha256'] = 'f'*64
        changed_digest['release-manifest.json'] = verifier['canonical'](manifest)
        with self.assertRaisesRegex(ValueError, 'Payload digest mismatch'):
            verifier['validate_payload'](changed_digest, expected)

    def test_payload_stamp_asset_hash_tampering_is_rejected(self):
        verifier, expected, files, _ = self.payload_fixture()
        changed = dict(files)
        stamp = json.loads(changed['payload/dist/release-stamp.json'])
        stamp['assets_sha256'] = 'f'*64
        changed['payload/dist/release-stamp.json'] = verifier['canonical'](stamp)
        manifest = json.loads(changed['release-manifest.json'])
        entries = [dict(path=path[8:], size=len(data), sha256=verifier['sha'](data))
                   for path, data in sorted(changed.items()) if path.startswith('payload/')]
        manifest['files'] = entries
        manifest['payload_sha256'] = verifier['sha'](verifier['canonical'](entries))
        changed['release-manifest.json'] = verifier['canonical'](manifest)
        with self.assertRaisesRegex(ValueError, 'Asset stamp content mismatch'):
            verifier['validate_payload'](changed, expected)

    def test_payload_rejects_overridden_deployment_configuration(self):
        cases = [
            (lambda value: value['vars'].__setitem__('BACKEND_ORIGIN', 'https://wrong.invalid'),
             'Wrong production binding'),
            (lambda value: value.__setitem__('routes', []), 'Wrong production route'),
            (lambda value: value.__setitem__('workers_dev', True),
             'Production endpoint/version-preview policy drift'),
            (lambda value: value.__setitem__('preview_urls', True),
             'Production endpoint/version-preview policy drift'),
            (lambda value: value.__setitem__('version_metadata', {'binding':'OTHER'}),
             'Version metadata binding drift'),
            (lambda value: value.__setitem__('unapproved_capability', True),
             'Unexpected deployment config capabilities'),
        ]
        for mutation, message in cases:
            with self.subTest(message=message):
                verifier, expected, files, _ = self.payload_fixture(mutation)
                with self.assertRaisesRegex(ValueError, message):
                    verifier['validate_payload'](files, expected)

    def test_main_advance_during_provider_preflight_aborts_before_wrangler(self):
        scope, invoke = self.fixture(change={'main_sha_sequence':[release['source_sha'],'f'*40]})
        with self.assertRaisesRegex(ValueError, 'Main advanced during publication preparation'):
            invoke()
        self.assertEqual(scope['_capture']['main_sha_reads'], 2)
        self.assertNotIn('wrangler_env', scope['_capture'], 'Wrangler must not run after main advances')
        receipt = json.loads((scope['_folder']/'race3-receipt/receipt.json').read_text())
        self.assertEqual(receipt['status'], 'failed-needs-review')
        self.assertIn('main-current-before-upload-failed', receipt['checks'])

    def test_automatic_ci_cannot_enter_the_manual_publication_job(self):
        import ast
        from itertools import product

        publish = workflow.split('\n  publish:\n',1)[1]
        gate = publish.split('    if: >-\n',1)[1].split('\n    runs-on:',1)[0]
        # Preserve grouping and precedence. Interpret only this gate's string comparisons
        # and boolean review input, never execute workflow text as Python.
        expression = ast.parse('(' + gate.replace('&&', ' and ').replace('||', ' or ') + ')', mode='eval').body

        def matches(node, context):
            if isinstance(node, ast.BoolOp):
                combine = all if isinstance(node.op, ast.And) else any
                return combine([matches(part, context) for part in node.values])
            if isinstance(node, ast.Compare):
                self.assertEqual(len(node.ops), 1)
                self.assertIsInstance(node.ops[0], ast.Eq)
                literal = node.comparators[0]
                self.assertIsInstance(literal, ast.Constant)
                return context[ast.unparse(node.left)].casefold() == literal.value.casefold()
            self.assertEqual(ast.unparse(node), 'inputs.preview_reviewed')
            return context['inputs.preview_reviewed']

        events = ('workflow_dispatch', 'push', 'workflow_run')
        refs = ('refs/heads/main', 'refs/heads/dev', 'refs/tags/main')
        operations = ('preview', 'production', 'prepare', 'unknown', '')
        flags = ('true', 'false', '')  # An unset repository variable resolves to an empty string.
        reviews = (False, True)
        # Each phase is independent of the other phase's flag.
        allowed = {('preview', 'true', prod, review) for prod, review in product(flags, reviews)}
        allowed.update(('production', prev, 'true', True) for prev in flags)
        for event, branch, op, prev, prod, review in product(events, refs, operations, flags, flags, reviews):
            context = {'github.event_name': event, 'github.ref': branch, 'inputs.operation': op,
                       'vars.RACE3_PREVIEW_ENABLED': prev, 'vars.RACE3_PRODUCTION_ENABLED': prod,
                       'inputs.preview_reviewed': review}
            with self.subTest(**context):
                expected = ((event, branch) == ('workflow_dispatch', 'refs/heads/main')
                            and (op, prev, prod, review) in allowed)
                self.assertIs(matches(expression, context), expected)

        verify = workflow.split('\n  verify:\n',1)[1].split('\n  publish:\n',1)[0]
        self.assertNotIn('CLOUDFLARE_API_TOKEN',verify)
        self.assertIn("OPERATION: "+chr(36)+"{{ inputs.operation || 'prepare' }}",verify)

    def test_github_api_child_does_not_receive_cloudflare_token(self):
        scope, _ = self.fixture()
        captured = {}
        def child(args, **kwargs):
            captured['env'] = kwargs['env']
            return subprocess.CompletedProcess(args, 0, stdout=b'{"sha":"fixture"}')
        with patch.dict(os.environ, {'GH_TOKEN':'fixture-github-token',
                                     'CLOUDFLARE_API_TOKEN':'fixture-cloudflare-token'}), \
             patch('subprocess.run', side_effect=child):
            self.assertEqual(scope['_github_scoped']('commits/main'), {'sha':'fixture'})
        self.assertEqual(captured['env'].get('GH_TOKEN'), 'fixture-github-token')
        self.assertNotIn('CLOUDFLARE_API_TOKEN', captured['env'])
        self.assertNotIn('GITHUB_TOKEN', captured['env'])

    def test_wrangler_child_does_not_receive_github_token(self):
        _, invoke = self.fixture()
        capture, _, _ = invoke()
        self.assertNotIn('GH_TOKEN', capture['wrangler_env'])
        self.assertNotIn('GITHUB_TOKEN', capture['wrangler_env'])
        self.assertEqual(capture['wrangler_env']['CLOUDFLARE_API_TOKEN'], 'fixture-cloudflare-token')

suite = unittest.defaultTestLoader.loadTestsFromTestCase({'domain':Domain,'message':Message,'origin':Origin,'policy':Policy,'main-ci':MainCI}[group])
result = unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(not result.wasSuccessful())
`

for (const group of ['domain', 'message', 'origin', 'policy', 'main-ci']) {
  test(`offline release regression: ${group}`, () => {
    const result = spawnSync(process.env.PYTHON || 'python', ['-', root, group], {
      cwd: root, input: regression, encoding: 'utf8', timeout: 30_000,
    })
    assert.equal(result.error, undefined, result.error?.message)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    if (group === 'main-ci') {
      const fixtureLog = result.stdout.match(/^ZIP digest fixture.*$/m)
      if (fixtureLog) process.stdout.write(`${fixtureLog[0]}\n`)
    }
  })
}
