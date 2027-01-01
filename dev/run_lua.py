"""在本机用 Lua 5.1（lupa）直接执行 app/main.lua，验证后台逻辑并产出前端联调数据。

用法：python dev/run_lua.py  → 写出 dev/topology.json 与 dev/lua_check.txt
依赖：pip install lupa（仅本地测试用，插件本身不需要）
"""
import copy
import json
import os
import sys
from lupa import lua51, lua_type

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LUA_PATH = os.path.join(ROOT, "app", "main.lua")

net_fixture = json.load(open(os.path.join(HERE, "fixture_network.json"), encoding="utf-8"))
dev_fixture = json.load(open(os.path.join(HERE, "fixture_devices.json"), encoding="utf-8"))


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


L = lua51.LuaRuntime(unpack_returned_tuples=True)
state = {"network": net_fixture, "devices": dev_fixture, "summaries": [], "timers": [], "handler": None, "calls": 0}


def to_lua(obj):
    """递归把 Python 对象转为真正的 Lua 表（lupa 的 table_from 不递归嵌套容器）。"""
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


L.globals().zte = L.table(
    host=L.table(network=host_network, devices=host_devices, summary=host_summary,
                 plugins=lambda: L.table(), notify=lambda *a: True),
    timer=L.table(every=lambda ms, fn: state["timers"].append(int(ms)) or True, after=lambda ms, fn: True),
    http=L.table(serve_admin=lambda opts: state.__setitem__("handler", opts["handler"]) or None),
)

L.execute(open(LUA_PATH, encoding="utf-8").read())
assert state["handler"] is not None, "serve_admin 未被调用"
assert state["timers"], "未注册心跳定时器"


def set_clock(ts):
    L.execute("os.time = function() return %d end" % ts)


def call(path, query=None, method="GET"):
    req = L.table(method=method, path=path, body="", headers=L.table(), query=to_lua(query or {}))
    return to_py(state["handler"](req))


def pj(resp):
    assert resp.get("status") == 200, resp
    return resp["json"]


def find_dev(devs, mac):
    for d in devs:
        if d.get("mac") == mac:
            return d
    return None


devs = copy.deepcopy(dev_fixture["devices"])
lamp_mac = "f0:c8:8b:d0:0e:dd"   # 米家台灯2
bell_mac = "50:ec:50:40:15:5e"   # 智能门铃

# ---- 1) 初始播种：两台原本在线的设备（后续依次离线，形成变化记录）----
for mac in (lamp_mac, bell_mac):
    find_dev(devs, mac)["online"] = True
state["devices"] = {"ok": True, "devices": devs}
set_clock(1767232500)  # 2027-01-01 09:55:00 +08:00
r1 = pj(call("/api/topology"))
assert r1["ok"] is True, r1
assert len(r1["devices"]) == 21, len(r1["devices"])
assert r1["stats"]["online"] == 21 and r1["stats"]["offline"] == 0, r1["stats"]
assert len(r1["changes"]) == 0, r1["changes"]

# ---- 2) 米家台灯2 离线 ----
find_dev(devs, lamp_mac)["online"] = False
find_dev(devs, lamp_mac)["last_seen"] = "2027-01-01T09:56:30+08:00"
set_clock(1767232620)  # 09:57:00
r2 = pj(call("/api/topology", query={"refresh": "1"}))
assert [c["type"] for c in r2["changes"]] == ["offline"], r2["changes"]
assert r2["changes"][0]["name"] == "米家台灯2", r2["changes"][0]

# ---- 3) 智能门铃 离线 → 得到与 fixture 一致的最终状态（19 在线 / 2 离线）----
find_dev(devs, bell_mac)["online"] = False
set_clock(1767232960)  # 10:02:40
r3 = pj(call("/api/topology", query={"refresh": "1"}))
assert [c["type"] for c in r3["changes"]] == ["offline", "offline"], r3["changes"]
assert r3["stats"]["online"] == 19 and r3["stats"]["offline"] == 2, r3["stats"]
assert r3["network"]["mesh"]["nodes"][0]["name"] == "晴天AX3000"
assert len(r3["network"]["ports"]) == 6 and len(r3["network"]["radios"]) == 2
assert state["summaries"] and "在线 19" in state["summaries"][-1], state["summaries"]
assert state["calls"] >= 3, state["calls"]

# ---- 4) 404 与状态端点 ----
r404 = call("/api/nope")
assert r404["status"] == 404, r404
st = pj(call("/api/status"))
assert st["ok"] is True and st["changes"] == 2, st

json.dump(r3, open(os.path.join(HERE, "topology.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

report = []
report.append("lua51 runtime OK")
report.append("devices: %d online=%d offline=%d" % (len(r3["devices"]), r3["stats"]["online"], r3["stats"]["offline"]))
report.append("changes: " + json.dumps(r3["changes"], ensure_ascii=False))
report.append("summaries: " + json.dumps(state["summaries"], ensure_ascii=False))
report.append("host_network calls: %d, timers: %s" % (state["calls"], state["timers"]))
report.append("topology.json bytes: %d" % os.path.getsize(os.path.join(HERE, "topology.json")))
open(os.path.join(HERE, "lua_check.txt"), "w", encoding="utf-8").write("\n".join(report) + "\n")
print("\n".join(report))
