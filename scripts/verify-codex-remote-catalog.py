#!/usr/bin/env python3
"""Read-only CLI compatibility check. Temporary config, synthetic auth, loopback only.

Usage: python3 scripts/verify-codex-remote-catalog.py /absolute/path/to/codex
No model inference or user config is accessed. Nothing is installed.
"""
import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading


def main():
    binary = os.path.abspath(sys.argv[1])
    with tempfile.TemporaryDirectory(prefix="tuzi-catalog-cli-") as isolated:
        child_env = {
            "PATH": os.environ.get("PATH", ""),
            "CODEX_HOME": isolated,
            "TUZI_SYNTHETIC_CATALOG_KEY": "SYNTHETIC_CATALOG_KEY",
            "NO_PROXY": "127.0.0.1,localhost",
        }

        def run(*args):
            return subprocess.run(
                [binary, *args], env=child_env, cwd=isolated,
                capture_output=True, text=True, timeout=25, check=True,
            ).stdout

        version = run("--version").strip()
        bundled = json.loads(run("debug", "models", "--bundled"))
        model = bundled["models"][0]
        model["slug"] = "tuzi-synthetic-remote-catalog"
        model["display_name"] = "Synthetic remote catalog check"
        model["model_messages"] = {"instructions_template": "Synthetic test only"}
        payload = json.dumps({"models": [model]}).encode()
        received = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                received.append({
                    "expected_path": self.path.startswith("/v1/models?format=codex"),
                    "synthetic_auth": self.headers.get("Authorization") == "Bearer SYNTHETIC_CATALOG_KEY",
                })
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *_args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = "http://127.0.0.1:%d/v1" % server.server_port
            with open(os.path.join(isolated, "config.toml"), "w") as config:
                config.write(
                    'model_provider="synthetic"\n[model_providers.synthetic]\n'
                    'name="Synthetic"\nwire_api="responses"\nrequires_openai_auth=false\n'
                    'env_key="TUZI_SYNTHETIC_CATALOG_KEY"\n'
                    'base_url="%s"\nmodel_catalog_url="%s/models?format=codex"\n' % (base, base)
                )
            result = json.loads(run("debug", "models"))
            assert received and all(r["expected_path"] and r["synthetic_auth"] for r in received)
            assert [m["slug"] for m in result["models"]] == ["tuzi-synthetic-remote-catalog"]
            print(json.dumps({"cli": version, "requests": len(received), "env_auth": "passed", "remote_model_received": True}))
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    main()
