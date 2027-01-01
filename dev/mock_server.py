"""本地预览服务：模拟 ZTEPlus 插件宿主（静态页 + rpkg-sdk + /api/topology）。

仅用于开发联调与截图，不随插件打包。
用法：python dev/mock_server.py [port]    默认 http://127.0.0.1:8787/
数据来源：dev/topology.json（由 dev/run_lua.py 真实执行 Lua 后端产出）
"""
import http.server
import json
import os
import sys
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


def sdk_asset(name):
    for base in ASSETS_CANDIDATES:
        p = os.path.join(base, name)
        if os.path.exists(p):
            return open(p, "rb").read()
    return None


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            return self.file(os.path.join(WEB, "index.html"))
        if path == "/api/topology":
            data = open(TOPOLOGY_FILE, "rb").read()
            return self.send(200, data)
        if path == "/api/status":
            return self.send(200, json.dumps({"ok": True, "refreshed_at": 0, "changes": 2}))
        if path == "/api/v1/rpkg-sdk/theme.css":
            b = sdk_asset("rpkg-theme.css")
            return self.send(200, b or b"", "text/css; charset=utf-8")
        if path == "/api/v1/rpkg-sdk/bridge.js":
            b = sdk_asset("rpkg-bridge.js")
            return self.send(200, b or b"", "application/javascript; charset=utf-8")
        if path == "/api/v1/rpkg-sdk/context":
            return self.send(200, json.dumps({"version": "2.4.4", "vendor": "zte", "lan_bridge": "br-lan"}))
        if path == "/embed.html":
            return self.file(os.path.join(HERE, "embed.html"))
        rel = path.lstrip("/")
        if "/" not in rel and ".." not in rel and os.path.exists(os.path.join(WEB, rel)):
            return self.file(os.path.join(WEB, rel))
        return self.send(404, json.dumps({"ok": False, "error": "not found"}))

    def file(self, fp):
        if not os.path.exists(fp):
            return self.send(404, "not found", "text/plain")
        ext = os.path.splitext(fp)[1]
        self.send(200, open(fp, "rb").read(), MIME.get(ext, "application/octet-stream"))


if __name__ == "__main__":
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("mock server on http://127.0.0.1:%d/" % PORT)
    srv.serve_forever()
