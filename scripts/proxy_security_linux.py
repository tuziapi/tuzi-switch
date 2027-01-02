"""Installed native proxy regression in disposable offline Linux profiles only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import sys
import subprocess
import threading


def verify_installed_proxy(execute, username, report):
    assert os.geteuid() == 0 and username == 'tuziupgrade'
    assert os.environ.get('GITHUB_ACTIONS') == 'true'
    assert os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
    assert os.environ.get('GITHUB_REPOSITORY') == 'AiW520/tuzi-switch'
    home = Path('/home') / username
    other = 'tuziproxycheck'
    checks, calls = {}, []
    synthetic_key = 'SYNTHETIC_INSTALLED_PROXY_UPSTREAM'
    provider_id = 'SYNTHETIC-INSTALLED-PROXY'

    def invoke(command, args=None):
        result = execute('''const done=arguments[arguments.length-1];
window.__TAURI_INTERNALS__.invoke(arguments[0],arguments[1])
 .then(value=>done({ok:true,value}),()=>done({ok:false}));''', True, [command, args or {}])
        assert result.get('ok'), 'Native command failed: ' + command
        return result.get('value')

    class Upstream(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))))
            calls.append({
                'providerKey': self.headers.get('authorization') == 'Bearer ' + synthetic_key
                    or self.headers.get('x-api-key') == synthetic_key,
                'localCredentialAbsent': all('tuzi-local-v1-' not in value for value in self.headers.values()),
                'expectedRequest': body.get('messages', [{}])[0].get('content') == 'synthetic installed regression',
            })
            data = json.dumps({'id': 'msg_synthetic_installed', 'type': 'message', 'role': 'assistant',
                               'model': 'claude-synthetic', 'content': [{'type': 'text', 'text': 'SYNTHETIC_OK'}],
                               'stop_reason': 'end_turn', 'usage': {'input_tokens': 1, 'output_tokens': 1}}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    request_script = '''import json,sys,urllib.request,urllib.error
data=json.load(sys.stdin)
request=urllib.request.Request(data['url'],method=data['method'],headers=data['headers'],
 data=None if data['method']=='GET' else json.dumps(data['body']).encode())
try:
 with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request,timeout=15) as response:
  result={'status':response.status,'expectedAnswer':'SYNTHETIC_OK' in response.read().decode()}
except urllib.error.HTTPError as error:
 result={'status':error.code,'expectedAnswer':False}
print(json.dumps(result))
'''
    original_config = invoke('get_proxy_config')
    original_provider = invoke('get_current_provider', {'app': 'claude'})
    original_codex = None
    partial = {'scope': 'Installed IPC/TCP with disposable Unix users and synthetic upstream', 'checks': checks}
    report['proxySecurity'] = partial
    codex_id = 'SYNTHETIC-INSTALLED-CATALOG'
    created = False
    try:
        subprocess.run(['useradd', '--create-home', '--shell', '/bin/false', other], check=True)
        created = True
        # The startup default Codex card has no credential. Prepare a usable
        # synthetic baseline so cleanup tests restoration rather than failing
        # while selecting an intentionally unconfigured default card.
        baseline_id = 'SYNTHETIC-CODEX-RESTORE-BASELINE'
        invoke('add_provider', {'app': 'codex', 'addToLive': False, 'provider': {
            'id': baseline_id, 'name': 'Synthetic restore baseline', 'settingsConfig': {
                'auth': {'OPENAI_API_KEY': 'SYNTHETIC_CODEX_BASELINE_KEY'},
                'config': 'model_provider="baseline"\nmodel="synthetic-model"\n'
                          '[model_providers.baseline]\nname="Synthetic baseline"\nwire_api="responses"\n'
                          'env_key="SYNTHETIC_CATALOG_BASELINE_KEY"\n'
                          f'base_url="http://127.0.0.1:{server.server_port}/v1"\n'
            }}})
        invoke('switch_provider', {'app': 'codex', 'id': baseline_id})
        original_codex = baseline_id
        assert not (home / '.codex/auth.json').exists(), 'Fresh third-party setup must not require official login'
        assert subprocess.check_output(['id', '-u', other]) != subprocess.check_output(['id', '-u', username])
        assert int(subprocess.check_output(['id', '-u', other])) != 0
        invoke('add_provider', {'app': 'claude', 'addToLive': False, 'provider': {
            'id': provider_id, 'name': 'Synthetic installed proxy',
            'settingsConfig': {'env': {'ANTHROPIC_AUTH_TOKEN': synthetic_key,
                                       'ANTHROPIC_BASE_URL': f'http://127.0.0.1:{server.server_port}'}}
        }})
        invoke('switch_provider', {'app': 'claude', 'id': provider_id})
        live = home / '.claude/settings.json'
        original_live = json.loads(live.read_text())
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        config = dict(original_config, listen_address='127.0.0.1', listen_port=port)
        invoke('update_proxy_config', {'config': config})
        invoke('set_proxy_takeover_for_app', {'appType': 'claude', 'enabled': True})
        status = invoke('get_proxy_status')
        assert status['running'] and status['port'] == port
        credential_path = home / '.tuzi-switch/proxy-auth/credentials.json'
        credentials = json.loads(credential_path.read_text())['tokens']
        token = credentials['claude']
        assert token.startswith('tuzi-local-v1-') and len(set(credentials.values())) == 3
        assert token in json.dumps(json.loads(live.read_text()))

        def request(account, method, route, headers=None):
            supplied = {'Content-Type': 'application/json', **(headers or {})}
            payload = {'url': f'http://127.0.0.1:{port}{route}', 'method': method, 'headers': supplied,
                       'body': {'model': 'claude-synthetic', 'max_tokens': 16,
                                'messages': [{'role': 'user', 'content': 'synthetic installed regression'}]}}
            result = subprocess.run(['sudo', '-H', '-u', account, 'python3', '-c', request_script],
                                    input=json.dumps(payload), capture_output=True, text=True, timeout=25)
            assert result.returncode == 0, 'Isolated HTTP client failed'
            return json.loads(result.stdout)

        routes = [('GET', route) for route in ['/health', '/status', '/v1/models']]
        routes += [('POST', route) for route in ['/v1/messages', '/claude/v1/messages',
                   '/v1beta/models/synthetic:generateContent', '/gemini/v1beta/models/synthetic:generateContent']]
        routes += [('POST', prefix + suffix) for prefix in ['', '/v1', '/v1/v1', '/codex/v1']
                   for suffix in ['/chat/completions', '/responses', '/responses/compact',
                                  '/images/generations', '/images/edits']]
        for method, route in routes:
            assert request(other, method, route)['status'] == 401, 'Unauthenticated route accepted: ' + route
        for value in ['SYNTHETIC_INVALID', 'PROXY_MANAGED']:
            assert request(other, 'POST', '/v1/messages', {'Authorization': 'Bearer ' + value})['status'] == 401
        assert not calls, 'Rejected requests reached synthetic upstream'
        checks['unauthenticatedRouteCount'] = len(routes)
        checks['secondUserRejectedBeforeUpstream'] = True
        for path, mode in [(credential_path.parent, 0o700), (credential_path, 0o600), (live, 0o600)]:
            assert path.stat().st_mode & 0o777 == mode
            assert subprocess.run(['sudo', '-u', other, 'test', '-r', str(path)], capture_output=True).returncode != 0
        checks['privateFilesDeniedToSecondUser'] = True
        valid = {'Authorization': 'Bearer ' + token}
        assert request(username, 'POST', '/v1/messages', valid) == {'status': 200, 'expectedAnswer': True}
        assert len(calls) == 1 and all(calls[0].values())
        checks['authorizedNativeForwarding'] = True
        for header in ['Origin', 'Sec-Fetch-Site', 'Sec-Fetch-Mode']:
            assert request(username, 'POST', '/v1/messages', {**valid, header: 'synthetic'})['status'] == 403
        assert request(username, 'POST', '/v1/messages', {'Authorization': 'Bearer ' + credentials['codex']})['status'] == 401
        assert len(calls) == 1
        checks['browserHeadersAndWrongToolRejected'] = True
        invoke('set_proxy_takeover_for_app', {'appType': 'claude', 'enabled': False})
        assert json.loads(live.read_text()) == original_live
        invoke('set_proxy_takeover_for_app', {'appType': 'claude', 'enabled': True})
        replacement = json.loads(credential_path.read_text())['tokens']['claude']
        assert replacement != token
        assert request(username, 'POST', '/v1/messages', valid)['status'] == 401
        assert request(username, 'POST', '/v1/messages', {'Authorization': 'Bearer ' + replacement})['status'] == 200
        assert len(calls) == 2 and all(all(call.values()) for call in calls)
        checks['revocationAndRepeatedTakeover'] = True
        invoke('stop_proxy_with_restore')
        assert json.loads(live.read_text()) == original_live
        checks['originalConfigurationRestored'] = True
        # Verify the opt-in field through actual installed native serialization,
        # takeover and restoration; no model inference or external catalog request.
        invoke('add_provider', {'app': 'codex', 'addToLive': False, 'provider': {
            'id': codex_id, 'name': 'Synthetic installed catalog', 'settingsConfig': {
                'auth': {'OPENAI_API_KEY': 'SYNTHETIC_INSTALLED_CODEX_KEY'},
                'config': 'model_provider="synthetic"\nmodel="synthetic-model"\n'
                          '[model_providers.synthetic]\nname="Synthetic"\nwire_api="responses"\n'
                          'env_key="SYNTHETIC_INSTALLED_CATALOG_KEY"\n'
                          f'base_url="http://127.0.0.1:{server.server_port}/v1"\n',
                'modelCatalog': {'useRemoteCatalogUrl': True, 'models': []}
            }}})
        invoke('switch_provider', {'app': 'codex', 'id': codex_id})
        codex_config = home / '.codex/config.toml'
        direct = codex_config.read_text()
        assert 'model_catalog_url' in direct and '/v1/models?format=codex' in direct
        assert 'env_key' in direct and 'tuzi-local-v1-' not in direct
        invoke('set_proxy_takeover_for_app', {'appType': 'codex', 'enabled': True})
        managed = codex_config.read_text()
        assert 'model_catalog_url' not in managed and 'tuzi-local-v1-' in managed
        invoke('stop_proxy_with_restore')
        restored = codex_config.read_text()
        assert 'model_catalog_url' in restored and '/v1/models?format=codex' in restored
        assert 'env_key' in restored and 'tuzi-local-v1-' not in restored
        stored = invoke('get_providers', {'app': 'codex'})[codex_id]['settingsConfig']
        assert stored['modelCatalog']['useRemoteCatalogUrl'] is True
        assert 'tuzi-local-v1-' not in json.dumps(stored)
        checks['nativeCodexRemoteCatalogProjectionAndRestore'] = True
        return {'scope': 'Real installed native IPC and TCP; two disposable Unix users; synthetic upstream only',
                'checks': checks, 'upstreamCalls': len(calls)}
    finally:
        primary_failure = sys.exc_info()[0] is not None
        cleanup_errors = []
        operations = [('stop_proxy_with_restore', None),
                      ('update_proxy_config', {'config': original_config})]
        if original_provider:
            operations += [('switch_provider', {'app': 'claude', 'id': original_provider}),
                           ('delete_provider', {'app': 'claude', 'id': provider_id})]
        if original_codex:
            operations += [('switch_provider', {'app': 'codex', 'id': original_codex}),
                           ('delete_provider', {'app': 'codex', 'id': codex_id})]
        try:
            for command, args in operations:
                try:
                    invoke(command, args)
                except Exception:
                    cleanup_errors.append(command)
        finally:
            server.shutdown()
            server.server_close()
            if created:
                result = subprocess.run(['userdel', other], check=False)
                if result.returncode:
                    cleanup_errors.append('delete disposable user')
        if cleanup_errors:
            partial['cleanupErrors'] = cleanup_errors
            if not primary_failure:
                raise AssertionError('Synthetic cleanup failed: ' + ', '.join(cleanup_errors))
