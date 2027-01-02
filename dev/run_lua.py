"""在本机用 Lua 5.1（lupa）直接执行 app/main.lua，验证后台逻辑并产出前端联调数据。

用法：python dev/run_lua.py  → 写出 dev/topology.json 与 dev/lua_check.txt
依赖：pip install lupa（仅本地测试用，插件本身不需要）

覆盖：
  A. 基础聚合（/v1/network + /v1/devices）+ 轮询比对变化记录
  B. 出口实时速率（traffic）/ 终端流量账本（device_traffic）/ 兼容降级（无 on_event 时）
  C. 新版底座路径（on_event + SSE 广播）：事件直达记录 + sse_publish 帧 + sse_clients
"""
import copy
import json
import os
import sys
from lupa import lua51

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LUA_PATH = os.path.join(ROOT, "app", "main.lua")

net_fixture = json.load(open(os.path.join(HERE, "fixture_network.json"), encoding="utf-8"))
dev_fixture = json.load(open(os.path.join(HERE, "fixture_devices.json"), encoding="utf-8"))

TRAFFIC_FIXTURE = {
    "ok": True,
    "traffic": {
        "wan": {
            "iface": "ppp0", "rx_bps": 24000000, "tx_bps": 3400000,
            "rx_bytes_total": 182000000000, "tx_bytes_total": 97000000000,
            "daily_rx_bytes": 1450000000, "daily_tx_bytes": 120000000,
            "upload_download_ratio": 0.083, "conntrack_entries": 486,
            "updated_at": "2027-01-01T10:05:02+08:00",
        },
        "telemetry": {"tier": "pro"},
    },
}

DEV_TRAFFIC_TODAY = {
    "ok": True,
    "report": {
        "days": 1, "since_date": "2027-01-01", "until_date": "2027-01-01",
        "devices": [
            {"mac": "cc:08:e0:e0:0f:ee", "name": "iPhone 17 Pro", "rx_bytes": 520000000, "tx_bytes": 21000000, "total_bytes": 541000000},
            {"mac": "a8:9c:ed:10:02:11", "name": "飞牛FnOS", "rx_bytes": 330000000, "tx_bytes": 80000000, "total_bytes": 410000000},
        ],
    },
}

DEV_TRAFFIC_WEEK = {
    "ok": True,
    "report": {
        "days": 7, "since_date": "2026-12-26", "until_date": "2027-01-01",
        "devices": [
            {"mac": "cc:08:e0:e0:0f:ee", "name": "iPhone 17 Pro", "rx_bytes": 3100000000, "tx_bytes": 180000000, "total_bytes": 3280000000},
            {"mac": "a8:9c:ed:10:02:11", "name": "飞牛FnOS", "rx_bytes": 2400000000, "tx_bytes": 620000000, "total_bytes": 3020000000},
        ],
    },
}


def to_py(v):
    if hasattr(v, "keys") and hasattr(v, "items") and not isinstance(v, dict):
        keys = list(v.keys())
        if not keys:
            return {}
        ints = []
        ok = True
        for k in keys:
            if isinstance(k, (int, float)) and float(k).is_integer():
                ints.append(int(k))
            else:
                ok = False
                break
        if ok and sorted(ints) == list(range(1, len(ints) + 1)):
            return [to_py(v[i]) for i in range(1, len(ints) + 1)]
        return {str(k): to_py(v[k]) for k in keys}
    return v


def boot(modern=True):
    """启动一个独立的 Lua 运行时实例。modern=False 模拟老底座（无 on_event / sse / traffic）。"""
    L = lua51.LuaRuntime(unpack_returned_tuples=True)
    state = {
        "network": copy.deepcopy(net_fixture), "devices": copy.deepcopy(dev_fixture),
        "traffic": copy.deepcopy(TRAFFIC_FIXTURE),
        "dev_today": copy.deepcopy(DEV_TRAFFIC_TODAY), "dev_week": copy.deepcopy(DEV_TRAFFIC_WEEK),
        "summaries": [], "timers": [], "timer_fns": [], "handler": None, "admin_opts": None,
        "calls": 0, "traffic_calls": 0, "dev_traffic_calls": 0, "events": [], "sse": [],
        "sse_clients": 0, "listeners": [],
    }

    def to_lua(obj):
        if isinstance(obj, dict):
            t = L.table()
            for k, v in obj.items():
                t[k] = to_lua(v)
            return t
        if isinstance(obj, (list, tuple)):
            t = L.table()
            for i, v in enumerate(obj, 1):
                t[i] = to_lua(v)
            return t
        return obj

    def host_network():
        state["calls"] += 1
        return to_lua(state["network"])

    def host_devices():
        return to_lua(state["devices"])

    def host_summary(text):
        state["summaries"].append(str(text))
        return True

    def host_traffic():
        state["traffic_calls"] += 1
        return to_lua(state["traffic"])

    def host_traffic_devices(days=7, daily=None):
        state["dev_traffic_calls"] += 1
        # Lua 调 (1, false) → lupa 收到 1, False；无参时默认 7
        d = int(days or 7)
        return to_lua(state["dev_today"] if d == 1 else state["dev_week"])

    def host_on_event(fn):
        state["listeners"].append(fn)
        return lambda: None

    def serve_admin(opts):
        state["handler"] = opts["handler"]
        state["admin_opts"] = opts

    host = L.table(network=host_network, devices=host_devices, summary=host_summary,
                   plugins=lambda: L.table(), notify=lambda *a: True)
    if modern:
        host["traffic"] = host_traffic
        host["traffic_devices"] = host_traffic_devices
        host["on_event"] = host_on_event

    http = L.table(serve_admin=serve_admin)
    if modern:
        http["sse_publish"] = lambda payload, event=None: state["sse"].append((str(event or ""), to_py(payload))) or state["sse_clients"]
        http["sse_clients"] = lambda: state["sse_clients"]

    # lupa 的 Python 回调是 userdata+__call，不是 Lua function；包一层使其在 Lua 中 type() == "function"
    L.execute("function __wrap(fn) return function(...) return fn(...) end end")
    wrap = L.eval("__wrap")
    for k in list(host.keys()):
        if callable(host[k]):
            host[k] = wrap(host[k])
    for k in list(http.keys()):
        if callable(http[k]):
            http[k] = wrap(http[k])

    L.globals().zte = L.table(
        host=host,
        timer=L.table(every=wrap(lambda ms, fn: (state["timers"].append(int(ms)), state["timer_fns"].append(fn)) and True or True),
                      after=wrap(lambda ms, fn: True)),
        http=http,
    )
    L.execute(open(LUA_PATH, encoding="utf-8").read())
    assert state["handler"] is not None, "serve_admin 未被调用"
    assert state["timers"], "未注册心跳定时器"
    return L, state


def set_clock(L, ts):
    L.execute("os.time = function() return %d end" % ts)


def call(L, state, path, query=None, method="GET"):
    req = L.table(method=method, path=path, body="", headers=L.table(), query=to_lua_req(L, query or {}))
    return to_py(state["handler"](req))


def to_lua_req(L, obj):
    t = L.table()
    for k, v in obj.items():
        t[k] = v
    return t


def pj(resp):
    assert resp.get("status") == 200, resp
    return resp["json"]


def find_dev(devs, mac):
    for d in devs:
        if d.get("mac") == mac:
            return d
    return None


# ============================================================
# A. 基础聚合 + 轮询比对（modern 底座）
# ============================================================
L, S = boot(modern=True)
admin0 = to_py(S["admin_opts"])
assert admin0.get("sse") == "/api/events", ("未挂载 SSE 路由", admin0)
assert len(S["listeners"]) == 1, "未注册 on_event 监听器"

devs = S["devices"]["devices"]
lamp_mac = "f0:c8:8b:d0:0e:dd"   # 米家台灯2
bell_mac = "50:ec:50:40:15:5e"   # 智能门铃
for mac in (lamp_mac, bell_mac):
    find_dev(devs, mac)["online"] = True
set_clock(L, 1767232500)  # 2027-01-01 09:55:00 +08:00
r1 = pj(call(L, S, "/api/topology"))
assert r1["ok"] is True, r1
assert len(r1["devices"]) == 21, len(r1["devices"])
assert r1["stats"]["online"] == 21 and r1["stats"]["offline"] == 0, r1["stats"]
assert len(r1["changes"]) == 0, r1["changes"]
assert r1["realtime"] == {"sse": True, "events": True}, r1["realtime"]

# 出口实时速率 + 终端流量账本
t = r1["traffic"]
assert t["wan"]["rx_bps"] == 24000000 and t["wan"]["tx_bps"] == 3400000, t
assert t["wan"]["daily_rx_bytes"] == 1450000000 and t["wan"]["conntrack_entries"] == 486, t
assert S["traffic_calls"] == 1 and S["dev_traffic_calls"] == 2, (S["traffic_calls"], S["dev_traffic_calls"])
dt = r1["device_traffic"]
assert dt["today"]["cc:08:e0:e0:0f:ee"]["total"] == 541000000, dt["today"]
assert dt["week"]["cc:08:e0:e0:0f:ee"]["rx"] == 3100000000, dt["week"]
assert dt["today_date"] == "2027-01-01" and dt["week_since"] == "2026-12-26", dt

# 米家台灯2 离线（轮询发现）
find_dev(devs, lamp_mac)["online"] = False
find_dev(devs, lamp_mac)["last_seen"] = "2027-01-01T09:56:30+08:00"
set_clock(L, 1767232620)  # 09:57:00
r2 = pj(call(L, S, "/api/topology", query={"refresh": "1"}))
assert [c["type"] for c in r2["changes"]] == ["offline"], r2["changes"]
assert r2["changes"][0]["name"] == "米家台灯2", r2["changes"][0]
# 时钟已推进 120s（> TRAFFIC_TTL=12），traffic 随刷新重取一次
assert S["traffic_calls"] == 2, S["traffic_calls"]
# TTL 内再请求不重复调用 traffic
set_clock(L, 1767232622)
pj(call(L, S, "/api/topology", query={"refresh": "1"}))
assert S["traffic_calls"] == 2, S["traffic_calls"]

# 智能门铃 离线 → 19 在线 / 2 离线
find_dev(devs, bell_mac)["online"] = False
set_clock(L, 1767232960)  # 10:02:40
r3 = pj(call(L, S, "/api/topology", query={"refresh": "1"}))
assert [c["type"] for c in r3["changes"]] == ["offline", "offline"], r3["changes"]
assert r3["stats"]["online"] == 19 and r3["stats"]["offline"] == 2, r3["stats"]
assert r3["network"]["mesh"]["nodes"][0]["name"] == "晴天AX3000"
assert len(r3["network"]["ports"]) == 6 and len(r3["network"]["radios"]) == 2
assert S["summaries"] and "在线 19" in S["summaries"][-1], S["summaries"]
assert S["calls"] >= 3, S["calls"]

# ============================================================
# 事件驱动：宿主 on_event 直达记录 + SSE 广播（此时页面轮询未发生）
# ============================================================
n_changes = len(r3["changes"])
S["sse_clients"] = 2
iphone_mac = "cc:08:e0:e0:0f:ee"
L.globals()  # noop
listener = S["listeners"][0]
ev_obj = L.table(mac=iphone_mac, online=False, hostname="iPhone")
ev = L.table(type="device_offline", time="2027-01-01T10:03:00+08:00", payload=ev_obj)
listener(ev)  # 直接调用 Lua 回调
assert len(S["sse"]) == 1, S["sse"]
ev_name, ev_payload = S["sse"][0]
assert ev_name == "change" and ev_payload["type"] == "change" and ev_payload["mac"] == iphone_mac, ev_payload
assert ev_payload["name"] == "iPhone 17 Pro", ev_payload  # 用快照里的展示名补全
# 事件已更新 seen：随后轮询不应再记一条
find_dev(S["devices"]["devices"], iphone_mac)["online"] = False
set_clock(L, 1767233100)
r4 = pj(call(L, S, "/api/topology", query={"refresh": "1"}))
assert len(r4["changes"]) == n_changes + 1, r4["changes"]
assert r4["changes"][0]["type"] == "offline" and r4["changes"][0]["mac"] == iphone_mac, r4["changes"][0]

# 重复事件（prev 已知同状态）不重复记账
listener(ev)
assert len(S["sse"]) == 1, "重复状态事件不应再推送"

# wan_changed → refresh 提示
wan_ev = L.table(type="wan_changed", payload=L.table(iface="ppp0", up=True))
listener(wan_ev)
assert S["sse"][-1][0] == "refresh" and S["sse"][-1][1]["reason"] == "wan_changed", S["sse"][-1]

# 心跳 tick：有订阅者时推送轻量 tick
S["sse"].clear()
S["timer_fns"][0]()  # 触发心跳（TTL 未过 → refreshed=false？强制推进时钟）
set_clock(L, 1767233160)
S["timer_fns"][0]()
assert any(e[0] == "tick" for e in S["sse"]), S["sse"]
S["sse_clients"] = 0
S["sse"].clear()
set_clock(L, 1767233220)
S["timer_fns"][0]()
assert not S["sse"], "无订阅者不应推送 tick"

# ============================================================
# B. 兼容降级：老底座（无 traffic / on_event / sse）
# ============================================================
L0, S0 = boot(modern=False)
admin0b = to_py(S0["admin_opts"])
assert not admin0b.get("sse"), ("老底座不应挂载 SSE", admin0b)
assert len(S0["listeners"]) == 0, "老底座不应注册 listener"
d0 = S0["devices"]["devices"]
for mac in (lamp_mac, bell_mac):
    find_dev(d0, mac)["online"] = True
set_clock(L0, 1767232500)
q1 = pj(call(L0, S0, "/api/topology"))
assert q1["ok"] is True and q1["realtime"] == {"sse": False, "events": False}, q1["realtime"]
assert q1["traffic"] == {} and q1["device_traffic"] == {}, (q1["traffic"], q1["device_traffic"])
find_dev(d0, lamp_mac)["online"] = False
set_clock(L0, 1767232620)
q2 = pj(call(L0, S0, "/api/topology", query={"refresh": "1"}))
assert [c["type"] for c in q2["changes"]] == ["offline"], "老底座轮询比对仍应工作"
st0 = pj(call(L0, S0, "/api/status"))
assert st0["sse"] is False and st0["events"] is False and st0["sse_clients"] == 0, st0

# ============================================================
# 404 与状态端点（modern）
# ============================================================
r404 = call(L, S, "/api/nope")
assert r404["status"] == 404, r404
st = pj(call(L, S, "/api/status"))
assert st["ok"] is True and st["changes"] == 3, st
assert st["sse"] is True and st["events"] is True, st
S["sse_clients"] = 1
st2 = pj(call(L, S, "/api/status"))
assert st2["sse_clients"] == 1, st2

# 联调数据（topology.json）写回「19 在线 / 2 离线」基准态（事件演示用的 iPhone 离线不落盘，避免污染前端 fixture）
json.dump(r3, open(os.path.join(HERE, "topology.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

report = []
report.append("lua51 runtime OK")
report.append("devices: %d online=%d offline=%d" % (len(r3["devices"]), r3["stats"]["online"], r3["stats"]["offline"]))
report.append("changes (r3): " + json.dumps(r3["changes"], ensure_ascii=False))
report.append("summaries: " + json.dumps(S["summaries"], ensure_ascii=False))
report.append("event path changes: " + json.dumps(r4["changes"], ensure_ascii=False))
report.append("traffic: " + json.dumps(r3["traffic"], ensure_ascii=False)[:200])
report.append("device_traffic today: %d, week: %d" % (len(r3["device_traffic"]["today"]), len(r3["device_traffic"]["week"])))
report.append("sse frames: " + json.dumps([e[0] for e in S["sse"]], ensure_ascii=False))
report.append("host_network calls: %d, traffic calls: %d, dev traffic calls: %d, timers: %s" % (
    S["calls"], S["traffic_calls"], S["dev_traffic_calls"], S["timers"]))
report.append("compat fallback: sse=%s events=%s changes=%s" % (st0["sse"], st0["events"], [c["type"] for c in q2["changes"]]))
report.append("topology.json bytes: %d" % os.path.getsize(os.path.join(HERE, "topology.json")))
open(os.path.join(HERE, "lua_check.txt"), "w", encoding="utf-8").write("\n".join(report) + "\n")
print("\n".join(report))
