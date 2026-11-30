#!/usr/bin/env python3
"""Codex provider image client. Python 3.11+, standard library only."""
import argparse
import base64
import hashlib
import html
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer

try:
    import tomllib
except ImportError:
    print('{"error":"需要 Python 3.11 或更新版本"}')
    sys.exit(1)

LIMIT = 32 * 1024 * 1024


class Failure(Exception):
    pass


def read_text(path):
    if not path.exists():
        return ""
    with path.open("rb") as stream:
        data = stream.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise Failure("配置文件过大，请检查配置")
    return data.decode("utf-8-sig")


def env_value(path, name):
    # Deliberately never execute/source dotenv or expand shell expressions.
    for line in read_text(path).splitlines():
        match = re.match(r"^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.strip())
        if match and match[1] == name:
            value = match[2].strip()
            if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            return value
    return None


def safe_url(url, download=False):
    parsed = urllib.parse.urlsplit(url)
    if parsed.username or parsed.password or parsed.fragment or not parsed.hostname:
        raise Failure("接口地址格式不受支持")
    local = parsed.hostname in ("localhost", "127.0.0.1", "::1")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and local and not download):
        raise Failure("远程接口必须使用 HTTPS")
    if download:
        try:
            addresses = socket.getaddrinfo(parsed.hostname, parsed.port or 443)
        except OSError:
            raise Failure("图片下载地址无法解析") from None
        if any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
            raise Failure("不下载指向本地或私有网络的图片 URL")
    return parsed


def source(home, profile=None):
    config = tomllib.loads(read_text(home / "config.toml"))
    chosen = profile or config.get("profile")
    if chosen:
        profiles = config.get("profiles", {})
        if chosen not in profiles:
            raise Failure("所选 Codex profile 不存在")
        config = {**config, **profiles[chosen]}
    provider_id = config.get("model_provider", "openai")
    provider = config.get("model_providers", {}).get(provider_id, {})
    base = provider.get("base_url")
    if not base and provider_id == "openai":
        base = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
    if not isinstance(base, str):
        raise Failure("当前供应商没有 base_url")
    parsed = safe_url(base)
    if parsed.query:
        raise Failure("暂不支持带查询参数的供应商接口")
    # No hidden route rewriting, especially /coding -> /v1.
    if parsed.path.rstrip("/").endswith("/coding"):
        raise Failure("当前为 coding 专用接口；请配置供应商明确支持生图的 API 地址后重试")
    if provider.get("http_headers") or provider.get("env_http_headers"):
        raise Failure("当前供应商使用额外认证 Header，暂不支持自动生图")
    env_key = provider.get("env_key")
    token = None
    if env_key:
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", env_key):
            raise Failure("env_key 格式无效")
        # Match current file-backed provider selection, avoiding stale inherited env.
        token = env_value(home / ".env", env_key) or os.environ.get(env_key)
    elif provider.get("experimental_bearer_token"):
        token = provider["experimental_bearer_token"]
    else:
        auth = json.loads(read_text(home / "auth.json") or "{}")
        token = auth.get("OPENAI_API_KEY")
        if not token and provider_id == "openai":
            token = os.environ.get("OPENAI_API_KEY")
    if not isinstance(token, str) or not token.strip() or token == "PROXY_MANAGED":
        raise Failure("当前供应商没有可用 API Key；不读取 OAuth 会话或代理占位凭证")
    token = token.strip()
    if len(token) > 65536 or any(ord(c) < 33 or ord(c) > 126 for c in token):
        raise Failure("API Key 格式无效")
    base = base.rstrip("/")
    fingerprint = hashlib.sha256((provider_id + "\0" + base + "\0" + token).encode()).hexdigest()
    return {"provider": provider_id, "base": base, "token": token, "source": fingerprint}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, token=None, data=None, content_type=None, download=False):
    safe_url(url, download=download)
    headers = {"Accept": "application/json" if not download else "image/*"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        # Do not pass API credentials through ambient HTTP proxies or redirects.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        with opener.open(req, timeout=300 if data else 30) as response:
            body = response.read(LIMIT + 1)
        if len(body) > LIMIT:
            raise Failure("响应超过 32 MB 限制")
        return body
    except urllib.error.HTTPError as exc:
        messages = {401: "认证失败", 403: "无权调用", 404: "接口或模型不支持", 429: "额度不足或请求频率过高"}
        raise Failure(f"HTTP {exc.code}：{messages.get(exc.code, '供应商请求失败')}；没有自动重试") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Failure("网络失败或超时；请求可能已计费，请核对供应商记录后再决定是否重试") from None


def models(src):
    result = json.loads(request(src["base"] + "/models", src["token"]))
    if not isinstance(result, dict) or not isinstance(result.get("data"), list):
        raise Failure("供应商模型列表格式不兼容")
    output = []
    seen = set()
    for item in result["data"]:
        name = item.get("id") if isinstance(item, dict) else None
        if not isinstance(name, str) or not re.fullmatch(r"[\w./:@+\-]{1,200}", name) or name in seen:
            continue
        seen.add(name)
        endpoints = item.get("supported_endpoint_types")
        declared = item.get("type") in ("image", "image_generation") or (isinstance(endpoints, list) and "images/generations" in endpoints)
        known = bool(re.search(r"(?:^|/)(?:gpt-image[-\w.]*|dall-e-\d+|flux[-\w.]*|imagen[-\w.]*|seedream[-\w.]*)(?:$|/)", name, re.I))
        output.append({"id": name, "imageCandidate": declared or known,
                       "evidence": "provider" if declared else "name" if known else "unknown"})
    return output


def picker_page(items, token):
    options = "".join(f'<label><input type="radio" name="model" value="{html.escape(m["id"], quote=True)}" required> <span>{html.escape(m["id"])}</span></label>' for m in items)
    return f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>选择生图模型</title>
<style>:root{{color-scheme:light dark;font-family:system-ui}}body{{margin:0;background:light-dark(#f5f6f8,#17181b);color:light-dark(#202124,#eceef1)}}main{{max-width:480px;margin:8vh auto;padding:28px;background:light-dark(white,#23252a);border-radius:20px}}h1{{font-size:24px}}p{{color:light-dark(#626774,#b5bac6);line-height:1.7}}label{{display:flex;gap:10px;padding:14px 10px;border-bottom:1px solid #8883;overflow-wrap:anywhere}}input{{accent-color:#db6d36}}button{{padding:12px 18px;border:0;border-radius:10px;cursor:pointer;font:inherit}}footer{{display:flex;gap:12px;margin-top:24px}}button[type=submit]{{background:#d9652e;color:white}}@media(max-width:550px){{main{{margin:20px 12px;padding:22px}}}}</style>
<main><h1>选择生图模型</h1><p>使用 Codex 当前供应商。此步骤只选择模型，不会发起生图或产生生图费用。模型权限以实际调用为准。</p>
<form method="post" action="/{token}">{options}<footer><button type="submit">使用所选模型</button><button type="submit" name="cancel" value="1" formnovalidate>取消</button></footer></form></main></html>'''.encode()


def select_model(items, timeout=180, launch=True):
    token = secrets.token_urlsafe(32)
    result = []
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass
        def reply(self, status, body):
            self.send_response(status)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(body)
        def do_GET(self):
            if self.path != "/" + token or self.headers.get("Host") != address:
                return self.reply(404, b"Not found")
            self.reply(200, picker_page(items, token))
        def do_POST(self):
            # Sandboxed embedded browsers send Origin: null. The unguessable
            # one-use URL plus Host check remains required for all submissions.
            self.connection.settimeout(3)
            if self.path != "/" + token or self.headers.get("Host") != address or self.headers.get("Origin") not in (None, "null", "http://" + address):
                return self.reply(403, b"Forbidden")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.reply(400, b"Invalid request")
            if not 0 < length < 4096:
                return self.reply(400, b"Invalid request")
            form = urllib.parse.parse_qs(self.rfile.read(length).decode())
            selected = form.get("model", [None])[0]
            if "cancel" in form:
                result.append(None)
            elif selected in [m["id"] for m in items]:
                result.append(selected)
            else:
                return self.reply(400, b"Select a model")
            self.reply(200, '<meta charset="utf-8"><p>已取消，可关闭此页。</p>'.encode() if result[0] is None else '<meta charset="utf-8"><p>已选择，请回到 Codex 继续。可关闭此页。</p>'.encode())
    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        server.timeout = 0.5
        address = f"127.0.0.1:{server.server_port}"
        url = f"http://{address}/{token}"
        print(json.dumps({"selectionUrl": url, "expiresIn": timeout}), flush=True)
        if launch:
            webbrowser.open(url)
        deadline = time.monotonic() + timeout
        while not result and time.monotonic() < deadline:
            server.handle_request()
    if not result or result[0] is None:
        raise Failure("模型选择已取消或超时；未提交生图请求")
    return result[0]


def image_extension(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    raise Failure("供应商没有返回可识别的 PNG、JPEG 或 WebP 图片")


def payload(prompt, model, size, refs):
    fields = {"prompt": prompt, "model": model, "n": 1}
    if size:
        fields["size"] = size
    if not refs:
        return json.dumps(fields).encode(), "application/json", "/images/generations"
    boundary = "tuzi" + secrets.token_hex(16)
    chunks = []
    for key, value in fields.items():
        chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
    for index, path in enumerate(refs):
        with Path(path).open("rb") as stream:
            data = stream.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise Failure("参考图超过 32 MB")
        ext = image_extension(data)
        mime = {".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"}[ext]
        field = "image" if len(refs) == 1 else "image[]"
        chunks.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="reference-{index}{ext}"\r\nContent-Type: {mime}\r\n\r\n'.encode(), data, b"\r\n"])
    chunks.append(f"--{boundary}--\r\n".encode())
    return b"".join(chunks), "multipart/form-data; boundary=" + boundary, "/images/edits"


def generate(args, src, items):
    candidates = [m["id"] for m in items if m["imageCandidate"]]
    model = args.model
    if not model:
        if len(candidates) != 1:
            raise Failure("请先运行 select 选择模型，或明确传入 --model")
        model = candidates[0]
    if model not in [m["id"] for m in items]:
        raise Failure("所选模型已不在当前供应商列表中，请重新选择")
    if not args.source or args.source != src["source"]:
        raise Failure("供应商已变化或缺少 --source，请重新查询和选择模型")
    prompt = read_text(Path(args.prompt_file)).strip()
    if not prompt or len(prompt) > 32000:
        raise Failure("提示词文件为空或超过 32000 字符")
    if len(args.reference) > 4:
        raise Failure("最多支持 4 张参考图")
    if args.size and not re.fullmatch(r"auto|[1-9]\d{1,4}x[1-9]\d{1,4}", args.size):
        raise Failure("尺寸格式应为 auto 或 宽x高；具体支持范围取决于模型")
    body, content_type, endpoint = payload(prompt, model, args.size, args.reference)
    directory = Path(args.output_dir).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    files = []
    for _ in range(args.count):
        try:
            if source(args.home, args.profile)["source"] != src["source"]:
                raise Failure("生成过程中供应商发生变化，已停止后续请求")
            result = json.loads(request(src["base"] + endpoint, src["token"], body, content_type))
            data = result.get("data") if isinstance(result, dict) else None
            if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], dict):
                raise Failure("生成响应格式不兼容；请核对供应商记录，不自动重试")
            item = data[0]
            if item.get("b64_json"):
                content = base64.b64decode(item["b64_json"], validate=True)
            elif isinstance(item.get("url"), str):
                content = request(item["url"], download=True)
            else:
                raise Failure("响应未包含图片")
            if len(content) > LIMIT:
                raise Failure("图片超过 32 MB")
            path = directory / ("image-" + secrets.token_hex(8) + image_extension(content))
            with path.open("xb") as stream:
                stream.write(content)
            files.append(str(path))
            print(json.dumps({"saved": str(path), "completed": len(files), "total": args.count}, ensure_ascii=False), flush=True)
        except (Failure, ValueError, OSError):
            print(json.dumps({"status": "stopped", "files": files, "completed": len(files), "requested": args.count, "message": "本次请求可能已计费；保留已保存图片，不自动补发"}, ensure_ascii=False), flush=True)
            raise
    return {"status": "complete", "model": model, "files": files}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["models", "select", "generate"])
    parser.add_argument("--home", type=Path, default=Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")))
    parser.add_argument("--profile")
    parser.add_argument("--model")
    parser.add_argument("--source")
    parser.add_argument("--all", action="store_true", help="显示未识别的模型，供依据供应商文档手动选择")
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--prompt-file")
    parser.add_argument("--output-dir", default="output/images")
    parser.add_argument("--count", type=int, choices=range(1, 5), default=1)
    parser.add_argument("--size")
    parser.add_argument("--reference", action="append", default=[])
    args = parser.parse_args()
    if args.command == "generate" and not args.prompt_file:
        parser.error("generate 需要 --prompt-file")
    src = source(args.home, args.profile)
    items = models(src)
    visible = items if args.all else [m for m in items if m["imageCandidate"]]
    result = {"provider": src["provider"], "source": src["source"], "models": visible,
              "note": "候选模型不代表 Key 已有生图权限；名称识别不保证接口兼容"}
    if args.command == "select":
        if not visible:
            raise Failure("没有发现生图候选模型；可用 models --all 检查并依据供应商文档确认")
        result["model"] = visible[0]["id"] if len(visible) == 1 else select_model(visible, launch=not args.no_open)
    elif args.command == "generate":
        result = generate(args, src, items)
    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print('{"error":"操作已中断；如已提交生图，请先核对供应商记录"}')
        sys.exit(130)
    except Failure as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
    except Exception:
        # Never print provider response bodies, config text, tokens or tracebacks.
        print('{"error":"配置或响应格式不兼容，或本地文件操作失败；未自动重试"}')
        sys.exit(1)
