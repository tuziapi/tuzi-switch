"""Isolated real HTTP/CLI tests. No user config, credentials or paid calls."""
import base64
from contextlib import contextmanager
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
import urllib.request

SCRIPT = Path(__file__).resolve().parents[1] / 'skills/codex-provider-image/scripts/image.py'
spec = importlib.util.spec_from_file_location('provider_image', SCRIPT)
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPa0AAAAASUVORK5CYII=')


class SkillTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.home = self.root / 'codex'
        self.home.mkdir()
        self.requests = []
        self.names = ['gpt-image-2', 'gpt-image-2.5', 'text-model']
        self.fail_at = None
        self.mode = 'normal'
        owner = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_GET(self):
                owner.requests.append(('GET', self.path, self.headers.get('Authorization'), b''))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'data': [{'id': n} for n in owner.names]}).encode())
            def do_POST(self):
                body = self.rfile.read(int(self.headers['Content-Length']))
                owner.requests.append(('POST', self.path, self.headers.get('Authorization'), body))
                n = sum(r[0] == 'POST' for r in owner.requests)
                if n == owner.fail_at:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(b'RAW RESPONSE synthetic-secret MUST NOT PRINT')
                    return
                if owner.mode == 'redirect':
                    self.send_response(302)
                    self.send_header('Location', '/stolen')
                    self.end_headers()
                    return
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'data': [{'b64_json': base64.b64encode(PNG).decode()}]}).encode())
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.base = f'http://127.0.0.1:{self.server.server_port}/v1'
        self.write_config()
        (self.home / '.env').write_text('TEST_IMAGE_KEY=synthetic-secret\n')
        self.prompt = self.root / 'prompt.txt'
        self.prompt.write_text('Synthetic test only')
        self.out = self.root / 'output'

    def write_config(self, base=None, extra=''):
        (self.home / 'config.toml').write_text(f'model_provider="test"\n[model_providers.test]\nbase_url="{base or self.base}"\nenv_key="TEST_IMAGE_KEY"\n' + extra)

    def run_cli(self, *args):
        result = subprocess.run([sys.executable, str(SCRIPT), *args, '--home', str(self.home)], capture_output=True, text=True, timeout=12, env={**os.environ, 'TEST_IMAGE_KEY': 'stale-process-key'})
        self.assertNotIn('synthetic-secret', result.stdout + result.stderr)
        self.assertNotIn('stale-process-key', result.stdout + result.stderr)
        return result

    def generate(self, count=1, source=None, *extra):
        fingerprint = source or client.source(self.home)['source']
        return self.run_cli('generate', '--model', 'gpt-image-2', '--source', fingerprint, '--prompt-file', str(self.prompt), '--output-dir', str(self.out), '--count', str(count), *extra)

    def test_discover_filters_and_uses_selected_file_key(self):
        result = self.run_cli('models')
        self.assertEqual(result.returncode, 0, result.stdout)
        data = json.loads(result.stdout)
        self.assertEqual([m['id'] for m in data['models']], self.names[:2])
        self.assertEqual(self.requests[0][2], 'Bearer synthetic-secret')
        self.assertEqual(json.loads(self.run_cli('models', '--all').stdout)['models'][2]['id'], 'text-model')

    def test_profile_resolves_its_provider(self):
        with (self.home / 'config.toml').open('a') as file:
            file.write('\n[profiles.work]\nmodel_provider="other"\n[model_providers.other]\nbase_url="https://example.org/v1"\nenv_key="OTHER_KEY"\n')
        with (self.home / '.env').open('a') as file:
            file.write('OTHER_KEY=synthetic-other\n')
        self.assertEqual(client.source(self.home, 'work')['provider'], 'other')
        with self.assertRaises(client.Failure):
            client.source(self.home, 'absent')

    def test_auth_json_key_but_not_oauth(self):
        self.write_config(extra='')
        config = self.home / 'config.toml'
        config.write_text(config.read_text().replace('env_key="TEST_IMAGE_KEY"\n', ''))
        (self.home / 'auth.json').write_text('{"OPENAI_API_KEY":"synthetic-auth"}')
        self.assertEqual(client.source(self.home)['token'], 'synthetic-auth')
        (self.home / 'auth.json').write_text('{"tokens":{"access_token":"oauth-do-not-use"}}')
        with self.assertRaises(client.Failure):
            client.source(self.home)

    def test_coding_route_never_rewritten_or_called(self):
        self.write_config(self.base.replace('/v1', '/coding'))
        result = self.run_cli('models')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('coding', result.stdout)
        self.assertEqual(self.requests, [])

    def test_missing_key_does_not_fall_back_to_unrelated_auth(self):
        (self.home / '.env').unlink()
        (self.home / 'auth.json').write_text('{"OPENAI_API_KEY":"unrelated"}')
        with patch.dict(os.environ, {}, clear=True), self.assertRaises(client.Failure):
            client.source(self.home)

    def test_generation_saves_two_valid_files(self):
        result = self.generate(2)
        self.assertEqual(result.returncode, 0, result.stdout)
        files = list(self.out.glob('*.png'))
        self.assertEqual(len(files), 2)
        self.assertTrue(all(p.read_bytes() == PNG for p in files))
        posts = [r for r in self.requests if r[0] == 'POST']
        self.assertEqual(len(posts), 2)
        self.assertEqual(json.loads(posts[0][3])['n'], 1)
        self.assertEqual(posts[0][1], '/v1/images/generations')

    def test_reference_uses_multipart_edit(self):
        ref = self.root / 'photo.png'
        ref.write_bytes(PNG)
        result = self.generate(1, None, '--reference', str(ref))
        self.assertEqual(result.returncode, 0, result.stdout)
        post = self.requests[-1]
        self.assertEqual(post[1], '/v1/images/edits')
        self.assertIn(PNG, post[3])
        self.assertIn(b'name="image"', post[3])

    def test_partial_failure_keeps_output_no_retry_or_error_body(self):
        self.fail_at = 2
        result = self.generate(3)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(list(self.out.glob('*.png'))), 1)
        self.assertEqual(sum(r[0] == 'POST' for r in self.requests), 2)
        self.assertIn('HTTP 500', result.stdout)
        self.assertNotIn('RAW RESPONSE', result.stdout)

    def test_changed_provider_source_stops_before_post(self):
        result = self.generate(source='outdated')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any(r[0] == 'POST' for r in self.requests))

    def test_unknown_model_stops_before_post(self):
        self.names = ['text-model']
        result = self.generate()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any(r[0] == 'POST' for r in self.requests))

    def test_redirect_does_not_forward_key(self):
        self.mode = 'redirect'
        result = self.generate()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('/stolen' in r[1] for r in self.requests))

    def test_bad_reference_does_not_submit(self):
        ref = self.root / 'bad.png'
        ref.write_text('not an image')
        result = self.generate(1, None, '--reference', str(ref))
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any(r[0] == 'POST' for r in self.requests))

    def test_private_download_rejected(self):
        with self.assertRaises(client.Failure):
            client.safe_url('https://127.0.0.1/private', download=True)

    def test_picker_selection_and_cancel_never_generate(self):
        for cancel in (False, True):
            proc = subprocess.Popen([sys.executable, str(SCRIPT), 'select', '--home', str(self.home), '--no-open'], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                url = json.loads(proc.stdout.readline())['selectionUrl']
                page = urllib.request.urlopen(url).read().decode()
                self.assertIn('gpt-image-2.5', page)
                self.assertNotIn('synthetic-secret', page)
                body = b'cancel=1' if cancel else b'model=gpt-image-2.5'
                req = urllib.request.Request(url, data=body, headers={"Origin": "null"})
                urllib.request.urlopen(req).read()
                stdout, stderr = proc.communicate(timeout=5)
                if cancel:
                    self.assertNotEqual(proc.returncode, 0)
                else:
                    self.assertEqual(proc.returncode, 0, stdout + stderr)
                    self.assertEqual(json.loads(stdout)['model'], 'gpt-image-2.5')
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.communicate()
        self.assertFalse(any(r[0] == 'POST' for r in self.requests))

    def test_picker_html_escapes_untrusted_labels(self):
        page = client.picker_page([{'id':'<script>alert(1)</script>'}], 'nonce').decode()
        self.assertNotIn('<script>', page)
        self.assertIn('&lt;script&gt;', page)


if __name__ == '__main__':
    unittest.main()
