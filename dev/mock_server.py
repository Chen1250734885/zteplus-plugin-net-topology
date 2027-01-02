"""本地预览服务：模拟 ZTEPlus 插件宿主（静态页 + rpkg-sdk + /api/topology + SSE）。

仅用于开发联调与截图，不随插件打包。
用法：python dev/mock_server.py [port]    默认 http://127.0.0.1:8787/
数据来源：dev/topology.json（由 dev/run_lua.py 真实执行 Lua 后端产出）
测试控制：
  GET  /api/events    管理端 SSE（模拟 serve_admin.sse）：: connected + 定期 : ping；
                      最多 4 个并发订阅者，超过返回 503 sse_client_limit（与运行时一致）
  POST /__test/sse    body 为事件负载（JSON），header X-Test-Event 指定事件名（change/refresh/tick）
  POST /__test/mode   {"sse": true|false} 切换 /api/topology 的 realtime 与 /api/events 可用性
"""
import http.server
import json
import os
import queue
import sys
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WEB = os.path.join(ROOT, "web")
ASSETS_CANDIDATES = [
    os.path.join(ROOT, "..", "work", "repo", "src", "zteplus", "internal", "server", "assets"),
    os.path.join(ROOT, "_sdk"),
]
TOPOLOGY_FILE = os.path.join(HERE, "topology.json")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787

MIME = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png",
}

MAX_SSE_CLIENTS = 4
SSE = {"clients": [], "enabled": True}
LOCK = threading.Lock()


def sdk_asset(name):
    for base in ASSETS_CANDIDATES:
        p = os.path.join(base, name)
        if os.path.exists(p):
            return open(p, "rb").read()
    return None


def load_topology():
    data = json.load(open(TOPOLOGY_FILE, encoding="utf-8"))
    rt = data.get("realtime") if isinstance(data.get("realtime"), dict) else {}
    rt["sse"] = bool(SSE["enabled"])
    rt["events"] = True
    data["realtime"] = rt
    return data


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def send(self, code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n).decode("utf-8") if n else ""
        if parsed.path == "/__test/mode":
            try:
                body = json.loads(raw or "{}")
            except Exception:
                body = {}
            if "sse" in body:
                SSE["enabled"] = bool(body["sse"])
            return self.send(200, json.dumps({"ok": True, "sse": SSE["enabled"]}))
        if parsed.path == "/__test/sse":
            ev = self.headers.get("X-Test-Event") or "message"
            with LOCK:
                clients = list(SSE["clients"])
            for q in clients:
                try:
                    q.put_nowait((ev, raw))
                except Exception:
                    pass
            return self.send(200, json.dumps({"ok": True, "delivered": len(clients), "event": ev}))
        return self.send(404, json.dumps({"ok": False, "error": "not found"}))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            return self.file(os.path.join(WEB, "index.html"))
        if path == "/api/topology":
            return self.send(200, load_topology())
        if path == "/api/status":
            with LOCK:
                n = len(SSE["clients"])
            return self.send(200, json.dumps({"ok": True, "refreshed_at": 0, "changes": 2, "sse": SSE["enabled"], "events": True, "sse_clients": n}))
        if path == "/api/events":
            return self.serve_sse()
        if path == "/api/v1/rpkg-sdk/theme.css":
            b = sdk_asset("rpkg-theme.css")
            return self.send(200, b or b"", "text/css; charset=utf-8")
        if path == "/api/v1/rpkg-sdk/bridge.js":
            b = sdk_asset("rpkg-bridge.js")
            return self.send(200, b or b"", "application/javascript; charset=utf-8")
        if path == "/api/v1/rpkg-sdk/context":
            return self.send(200, json.dumps({"version": "2.6.0", "vendor": "zte", "lan_bridge": "br-lan"}))
        if path == "/embed.html":
            return self.file(os.path.join(HERE, "embed.html"))
        rel = path.lstrip("/")
        if "/" not in rel and ".." not in rel and os.path.exists(os.path.join(WEB, rel)):
            return self.file(os.path.join(WEB, rel))
        return self.send(404, json.dumps({"ok": False, "error": "not found"}))

    def serve_sse(self):
        if not SSE["enabled"]:
            return self.send(404, json.dumps({"ok": False, "error": "sse disabled"}))
        with LOCK:
            if len(SSE["clients"]) >= MAX_SSE_CLIENTS:
                return self.send(503, json.dumps({"ok": False, "error": "sse_client_limit"}))
            q = queue.Queue()
            SSE["clients"].append(q)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(b": connected\n\n")
            self.wfile.flush()
            last = time.time()
            while True:
                try:
                    ev, payload = q.get(timeout=1.0)
                    frame = ""
                    if ev:
                        frame += "event: " + ev + "\n"
                    for line in str(payload).replace("\r\n", "\n").split("\n"):
                        frame += "data: " + line + "\n"
                    frame += "\n"
                    self.wfile.write(frame.encode("utf-8"))
                    self.wfile.flush()
                except queue.Empty:
                    # 1s 心跳：既是 SSE 心跳，也用来及时发现客户端已断开并释放订阅名额
                    if time.time() - last > 1:
                        self.wfile.write(b": ping\n\n")
                        self.wfile.flush()
                        last = time.time()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            with LOCK:
                try:
                    SSE["clients"].remove(q)
                except ValueError:
                    pass
            self.close_connection = True

    def file(self, fp):
        if not os.path.exists(fp):
            return self.send(404, "not found", "text/plain")
        ext = os.path.splitext(fp)[1]
        self.send(200, open(fp, "rb").read(), MIME.get(ext, "application/octet-stream"))


if __name__ == "__main__":
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("mock server on http://127.0.0.1:%d/" % PORT)
    srv.serve_forever()
