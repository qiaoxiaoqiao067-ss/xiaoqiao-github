"""Owner-only loopback bridge. No file paths, commands, scripts or project text from clients."""

import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.umask(0o077)
home = Path.cwd()
space = (home / "workspace").read_text().strip()
assert re.fullmatch(r"[0-9a-f-]{36}", space)


def signing_key():
    config = Path(os.environ.get("DRAMA_CONFIG", Path.home() / "workbench/.env.local"))
    secret = next(
        v.split("=", 1)[1]
        for v in config.read_text().splitlines()
        if v.startswith("SUPABASE_SERVICE_ROLE_KEY=")
    )
    return hmac.digest(
        secret.strip().strip("\"'").encode(), b"drama/local-video/v1", "sha256"
    )


key = signing_key()
origin = "https://xiaoqiao-github.vercel.app"
port = 48672
lock = threading.Lock()
jobs = {}
cache = home / "jobs"
cache.mkdir(exist_ok=True)
for old in cache.iterdir():
    if (
        old.is_dir()
        and re.fullmatch("[0-9a-f]{64}", old.name)
        and time.time() - old.stat().st_mtime > 86400
    ):
        shutil.rmtree(old)


def verify(header):
    if not header.startswith("Bearer "):
        return
    payload, _, sig = header[7:].rpartition(".")
    if not re.fullmatch("[a-f0-9]{64}", sig) or not hmac.compare_digest(
        hmac.digest(key, payload.encode(), "sha256").hex(), sig
    ):
        return
    ws, _project, _version, episode, digest, issued = payload.split(".")
    if ws != space or not -60000 <= time.time() * 1000 - int(issued) <= 600000:
        return
    return (
        hashlib.sha256(payload.rsplit(".", 1)[0].encode()).hexdigest(),
        digest,
        episode,
    )


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, code=200):
        buf = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(buf)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()
        self.wfile.write(buf)

    def dispatch(self):
        if (
            self.headers.get("Origin") != origin
            or self.headers.get("Host") != f"127.0.0.1:{port}"
            or self.path != "/episode"
        ):
            return self.send_error(403)
        if self.command == "OPTIONS":
            return self.send({})
        ticket = verify(self.headers.get("Authorization", ""))
        if not ticket:
            return self.send(
                {"error": "视频授权失效。请检查 Mac 的工作区配置和时间，再重新提交。"},
                403,
            )
        name, digest, num = ticket
        work = cache / name
        src = work / "input.video"
        status = work / "state.json"
        if self.command == "POST":
            length = self.headers.get("Content-Length", "")
            if not length.isdigit() or not 0 < int(length) <= 360 * 1024 * 1024:
                return self.send({"error": "视频大小无效。"}, 413)
            self.connection.settimeout(60)
            remaining = int(length)
            sha = hashlib.sha256()
            with tempfile.TemporaryFile(dir=home) as f:
                while remaining:
                    chunk = self.rfile.read(min(1 << 20, remaining))
                    if not chunk:
                        return
                    sha.update(chunk)
                    f.write(chunk)
                    remaining -= len(chunk)
                if sha.hexdigest() != digest:
                    return self.send({"error": "视频校验失败，请重选文件。"}, 400)
                with lock:
                    if name in jobs and jobs[name].poll() is None:
                        return self.send({"label": "已接回本集任务"})
                    if any(p.poll() is None for p in jobs.values()):
                        return self.send(
                            {"error": "本机正在拉片，请等上一集处理结束。"}, 409
                        )
                    work.mkdir(exist_ok=True)
                    if (work / "done.json").exists():
                        return self.send(
                            {"result": json.loads((work / "done.json").read_text())}
                        )
                    f.seek(0)
                    with src.open("wb") as output:
                        shutil.copyfileobj(f, output)
                    status.unlink(missing_ok=True)
                    with (work / "process.log").open("ab") as log:
                        jobs[name] = subprocess.Popen(
                            [
                                sys.executable,
                                str(Path(__file__).with_name("extract.py").resolve()),
                                num,
                            ],
                            cwd=work,
                            env={
                                k: os.environ[k]
                                for k in (
                                    "HOME",
                                    "USER",
                                    "PATH",
                                    "LANG",
                                    "TMPDIR",
                                    "LOGNAME",
                                    "DRAMA_CODEX_BIN",
                                )
                                if k in os.environ
                            },
                            stdout=log,
                            stderr=log,
                            start_new_session=True,
                        )
                    return self.send({"label": "已校验视频，正在读取音画"})
        with lock:
            p = jobs.get(name)
            if self.command == "DELETE":
                if p and p.poll() is None:
                    os.killpg(p.pid, 15)
                    src.unlink(missing_ok=True)
                return self.send({"stopped": True})
            if (work / "done.json").exists():
                return self.send(
                    {"result": json.loads((work / "done.json").read_text())}
                )
            state = json.loads(status.read_text()) if status.exists() else {}
            if (not p or p.poll() is not None) and not state.get("error"):
                state = {"error": "任务中断，请选择同一视频续跑。"}
            return self.send(state)

    do_GET = do_POST = do_DELETE = do_OPTIONS = dispatch


print("video bridge ready", flush=True)
ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
