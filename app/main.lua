-- net-topology · ZTEPlus 社区插件后台（Lua 5.1 安全沙箱，基于 zteplus-box / zteplus-runtime）
-- 只读聚合 host_api：GET /v1/network + GET /v1/devices → 前端 GET /api/topology
-- 额外维护：设备上下线变化记录（最多 30 条，仅内存）与插件状态摘要（summary:write）。

local TTL_SECONDS = 4        -- 数据新鲜窗口：页面轮询命中缓存时不重复打宿主
local HEARTBEAT_MS = 10000   -- 页面关闭时仍按 10s 节奏刷新，保证变化记录与摘要连续
local MAX_CHANGES = 30

local state = {
  at = 0,
  payload = nil,
  seen = {},
  changes = {},
  seeded = false,
  summary_text = "",
  refresh_count = 0,
  last_error = nil,
}

local function now()
  return os.time()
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

local function do_refresh()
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

  local ts = now()
  local online, offline = 0, 0
  local seen_next = {}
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
  state.seeded = true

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
  end
end

-- 页面关闭时仍保持节奏刷新，变化记录与状态摘要不断档
zte.timer.every(HEARTBEAT_MS, function()
  ensure_fresh(false)
end)

zte.http.serve_admin({
  web_dir = "web",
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
          server_time = now(),
          refresh_count = state.refresh_count,
        },
      }
    end
    if req.method == "GET" and (path == "/api/status" or path == "/api/status/") then
      return {
        status = 200,
        json = {
          ok = state.last_error == nil,
          refreshed_at = state.at,
          refresh_count = state.refresh_count,
          changes = #state.changes,
          error = state.last_error,
        },
      }
    end
    return { status = 404, json = { ok = false, error = "not found" } }
  end,
})
