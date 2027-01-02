-- net-topology · ZTEPlus 社区插件后台（Lua 5.1 安全沙箱，基于官方统一底座 zteplus-box ≥ 2.6.0）
-- 只读聚合 host_api：/v1/network + /v1/devices + /v1/traffic/summary + /v1/traffic/devices
-- 实时链路：宿主事件桥 zte.host.on_event → 变更记录 + 管理端 SSE（serve_admin.sse / zte.http.sse_publish）
-- 兼容降级：底座不含 on_event / sse 时自动退回「10s 轮询比对 + 前端 5s 轮询」，功能不丢。

local TTL_SECONDS = 4         -- 数据新鲜窗口：页面轮询命中缓存时不重复打宿主
local HEARTBEAT_MS = 5000     -- 后台节奏：无请求时仍按 5s 刷新（变化记录 / 摘要 / SSE tick）
local TRAFFIC_TTL = 12        -- 出口实时速率（/v1/traffic/summary）刷新间隔
local DEV_TRAFFIC_TTL = 30    -- 终端流量账本（/v1/traffic/devices）刷新间隔，账本变化慢
local MAX_CHANGES = 30
local SSE_PATH = "/api/events"

local state = {
  at = 0,
  payload = nil,
  seen = {},          -- mac -> { online }（宿主事件与轮询共用，避免重复记账）
  names = {},         -- mac -> 展示名（事件负载只有 hostname，用最近快照补全）
  changes = {},
  seeded = false,
  summary_text = "",
  refresh_count = 0,
  last_error = nil,
  traffic = nil,      -- { wan = {...} }
  traffic_at = 0,
  dev_traffic = nil,  -- { today = {mac->{rx,tx,total}}, week = {...}, today_date, week_since }
  dev_traffic_at = 0,
  sse_on = false,
  events_on = false,
}

local function now()
  return os.time()
end

local function has_fn(tbl, key)
  return type(tbl) == "table" and type(tbl[key]) == "function"
end

-- 宿主 /v1/devices 形如 {ok=true, devices=[...]}，同时兼容直接返回数组
local function as_list(resp, key)
  local list = {}
  if type(resp) ~= "table" then
    return list
  end
  local raw = resp
  if type(resp[key]) == "table" then
    raw = resp[key]
  end
  for _, v in pairs(raw) do
    if type(v) == "table" then
      list[#list + 1] = v
    end
  end
  return list
end

-- 宿主 /v1/network 形如 {ok=true, network={...}}，同时兼容直接返回对象
local function as_object(resp, key)
  if type(resp) ~= "table" then
    return nil
  end
  if type(resp[key]) == "table" then
    return resp[key]
  end
  return resp
end

-- 与宿主 resolveDeviceName 同序：别名 → 原厂备注 → 主机名 → 厂商 → MAC
local function device_name(d)
  local n = d.alias
  if type(n) ~= "string" or n == "" then n = d.stock_alias end
  if type(n) ~= "string" or n == "" then n = d.hostname end
  if type(n) ~= "string" or n == "" then n = d.vendor end
  if type(n) ~= "string" or n == "" then n = tostring(d.mac or "未知设备") end
  return n
end

local function record_change(list, ev)
  table.insert(list, 1, ev)
  while #list > MAX_CHANGES do
    table.remove(list)
  end
end

local function sse_push(payload, event)
  if not state.sse_on then return end
  pcall(zte.http.sse_publish, payload, event)
end

-- 宿主 /v1/traffic/summary 形如 {ok=true, traffic={wan={...}, telemetry={...}}}；只保留出口数据
local function trim_traffic(resp)
  local t = as_object(resp, "traffic")
  if type(t) ~= "table" then return nil end
  local w = t.wan
  if type(w) ~= "table" then return nil end
  return {
    iface = w.iface,
    rx_bps = tonumber(w.rx_bps) or 0,
    tx_bps = tonumber(w.tx_bps) or 0,
    daily_rx_bytes = tonumber(w.daily_rx_bytes) or 0,
    daily_tx_bytes = tonumber(w.daily_tx_bytes) or 0,
    upload_download_ratio = tonumber(w.upload_download_ratio) or 0,
    conntrack_entries = tonumber(w.conntrack_entries) or 0,
    updated_at = w.updated_at,
  }
end

-- 宿主 /v1/traffic/devices 形如 {ok=true, report={days, since_date, until_date, devices=[...]}}
local function collect_dev_traffic(resp)
  local rep = as_object(resp, "report")
  local out = {}
  if type(rep) ~= "table" then return out, nil, nil end
  local list = rep.devices
  if type(list) ~= "table" then return out, rep.since_date, rep.until_date end
  for _, it in pairs(list) do
    if type(it) == "table" and type(it.mac) == "string" then
      local mac = string.lower(it.mac)
      out[mac] = {
        rx = tonumber(it.rx_bytes) or 0,
        tx = tonumber(it.tx_bytes) or 0,
        total = tonumber(it.total_bytes) or 0,
      }
    end
  end
  return out, rep.since_date, rep.until_date
end

-- 终端流量账本：今日（days=1）与近 7 天（days=7）各取一份，按 mac 建索引
local function refresh_dev_traffic(ts)
  if not has_fn(zte.host, "traffic_devices") then return end
  local ok1, today_raw = pcall(zte.host.traffic_devices, 1, false)
  local ok7, week_raw = pcall(zte.host.traffic_devices, 7, false)
  if not ok1 and not ok7 then return end
  local today, _, today_until = {}, nil, nil
  local week, week_since, week_until = {}, nil, nil
  if ok1 then today, _, today_until = collect_dev_traffic(today_raw) end
  if ok7 then week, week_since, week_until = collect_dev_traffic(week_raw) end
  state.dev_traffic = {
    today = today,
    week = week,
    today_date = today_until,
    week_since = week_since,
    week_until = week_until,
  }
  state.dev_traffic_at = ts
end

local function do_refresh()
  local ts = now()
  local warnings = {}
  local net_resp, nerr = zte.host.network()
  local dev_resp, derr = zte.host.devices()

  local network = as_object(net_resp, "network")
  if network == nil then
    warnings[#warnings + 1] = "网络状态不可用：" .. tostring(nerr or "宿主未返回 /v1/network")
    network = {}
  end

  local devices = as_list(dev_resp, "devices")
  if type(dev_resp) ~= "table" then
    warnings[#warnings + 1] = "设备列表不可用：" .. tostring(derr or "宿主未返回 /v1/devices")
  end

  local online, offline = 0, 0
  local seen_next = {}
  local names = {}
  for i = 1, #devices do
    local d = devices[i]
    local mac = d.mac
    if type(mac) == "string" and mac ~= "" then
      local is_online = d.online == true
      if is_online then
        online = online + 1
      else
        offline = offline + 1
      end
      names[mac] = device_name(d)
      local prev = state.seen[mac]
      if prev ~= nil then
        if is_online and not prev.online then
          record_change(state.changes, { t = ts, type = "online", mac = mac, name = device_name(d) })
        elseif (not is_online) and prev.online then
          record_change(state.changes, { t = ts, type = "offline", mac = mac, name = device_name(d) })
        end
      elseif state.seeded then
        record_change(state.changes, { t = ts, type = "new", mac = mac, name = device_name(d) })
      end
      seen_next[mac] = { online = is_online }
    end
  end
  state.seen = seen_next
  state.names = names
  state.seeded = true

  -- 出口实时速率：轻量，按 TRAFFIC_TTL 刷新
  if has_fn(zte.host, "traffic") and (state.traffic == nil or (ts - state.traffic_at) >= TRAFFIC_TTL) then
    local ok, traf = pcall(zte.host.traffic)
    if ok then
      local trimmed = trim_traffic(traf)
      if trimmed ~= nil then
        state.traffic = { wan = trimmed }
        state.traffic_at = ts
      end
    end
  end

  -- 终端流量账本：变化慢，按 DEV_TRAFFIC_TTL 刷新
  if state.dev_traffic == nil or (ts - state.dev_traffic_at) >= DEV_TRAFFIC_TTL then
    pcall(refresh_dev_traffic, ts)
  end

  local mesh = network.mesh
  local mesh_note = ""
  if type(mesh) == "table" then
    mesh_note = string.format(" · 副路由 %d/%d 在线", tonumber(mesh.online_count) or 0, tonumber(mesh.total_count) or 0)
  end
  local summary = string.format("终端 %d 台（在线 %d）%s", online + offline, online, mesh_note)
  if summary ~= state.summary_text then
    state.summary_text = summary
    pcall(zte.host.summary, summary)
  end

  state.payload = {
    ok = (#warnings == 0) or (#devices > 0),
    generated_at = ts,
    network = network,
    devices = devices,
    stats = { total = #devices, online = online, offline = offline },
    warnings = warnings,
  }
  state.at = ts
  state.refresh_count = state.refresh_count + 1
  return true
end

local function ensure_fresh(force)
  local ts = now()
  if state.payload == nil or force or (ts - state.at) >= TTL_SECONDS then
    local ok, err = pcall(do_refresh)
    if ok then
      state.last_error = nil
    else
      state.last_error = tostring(err)
      state.at = ts
      if state.payload == nil then
        state.payload = {
          ok = false,
          generated_at = ts,
          network = {},
          devices = {},
          stats = { total = 0, online = 0, offline = 0 },
          warnings = { "刷新失败：" .. tostring(err) },
        }
      end
    end
    return true
  end
  return false
end

-- 宿主事件：设备上下线 / 新设备 → 立即记账并 SSE 推送；WAN、USB 变化 → 提示前端刷新
local function on_host_event(ev)
  if type(ev) ~= "table" then return end
  local kind = tostring(ev.type or "")
  local p = ev.payload
  if type(p) ~= "table" then p = {} end

  if kind == "device_online" or kind == "device_offline" or kind == "device_new" then
    local mac = p.mac
    if type(mac) ~= "string" or mac == "" then return end
    local online = p.online == true
    if kind == "device_offline" then online = false end
    local ctype = (kind == "device_new") and "new" or (online and "online" or "offline")
    local prev = state.seen[mac]
    state.seen[mac] = { online = online }
    if prev ~= nil and prev.online == online then
      return -- 与最近已知状态一致（轮询已记过），不重复
    end
    local name = state.names[mac]
    if type(name) ~= "string" or name == "" then name = p.hostname end
    if type(name) ~= "string" or name == "" then name = mac end
    local t = now()
    record_change(state.changes, { t = t, type = ctype, mac = mac, name = name })
    sse_push({ type = "change", change = ctype, mac = mac, name = name, t = t }, "change")
    return
  end

  if kind == "wan_changed" or kind == "usb_mounted" or kind == "usb_detached" then
    sse_push({ type = "refresh", reason = kind }, "refresh")
  end
end

-- 页面关闭时仍保持节奏刷新，变化记录与状态摘要不断档；有 SSE 订阅者时顺带推送轻量 tick
zte.timer.every(HEARTBEAT_MS, function()
  local refreshed = ensure_fresh(false)
  if refreshed and state.sse_on then
    local n = 0
    if has_fn(zte.http, "sse_clients") then pcall(function() n = tonumber(zte.http.sse_clients()) or 0 end) end
    if n > 0 then
      sse_push({ type = "tick", t = now() }, "tick")
    end
  end
end)

-- 事件驱动：仅在底座提供 zte.host.on_event 时挂载（老底座自动退回轮询比对）
if has_fn(zte.host, "on_event") then
  local ok = pcall(function()
    zte.host.on_event(on_host_event)
  end)
  state.events_on = ok
end

-- SSE 路由：仅在底座支持时挂载（老底座忽略该键，前端见 404 自动回退轮询）
if type(zte.http) == "table" and has_fn(zte.http, "sse_publish") then
  state.sse_on = true
end

zte.http.serve_admin({
  web_dir = "web",
  sse = (state.sse_on and SSE_PATH) or nil,
  handler = function(req)
    local path = req.path or ""
    if req.method == "GET" and (path == "/api/topology" or path == "/api/topology/") then
      local force = req.query ~= nil and req.query.refresh == "1"
      ensure_fresh(force)
      local p = state.payload or {}
      return {
        status = 200,
        headers = { ["Cache-Control"] = "no-store" },
        json = {
          ok = p.ok == true,
          generated_at = p.generated_at or now(),
          network = p.network or {},
          devices = p.devices or {},
          stats = p.stats or { total = 0, online = 0, offline = 0 },
          warnings = p.warnings or {},
          changes = state.changes,
          traffic = state.traffic or {},
          device_traffic = state.dev_traffic or {},
          realtime = { sse = state.sse_on, events = state.events_on },
          server_time = now(),
          refresh_count = state.refresh_count,
        },
      }
    end
    if req.method == "GET" and (path == "/api/status" or path == "/api/status/") then
      local clients = 0
      if state.sse_on and has_fn(zte.http, "sse_clients") then
        pcall(function() clients = tonumber(zte.http.sse_clients()) or 0 end)
      end
      return {
        status = 200,
        json = {
          ok = state.last_error == nil,
          refreshed_at = state.at,
          refresh_count = state.refresh_count,
          changes = #state.changes,
          sse_clients = clients,
          sse = state.sse_on,
          events = state.events_on,
          error = state.last_error,
        },
      }
    end
    return { status = 404, json = { ok = false, error = "not found" } }
  end,
})
