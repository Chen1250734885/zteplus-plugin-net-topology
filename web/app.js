/* net-topology · 前端逻辑（无框架、无外链，遵守 script-src 'self' CSP） */
(function () {
  'use strict';

  /* ============================================================
   * 基础工具
   * ============================================================ */
  var SVGNS = 'http://www.w3.org/2000/svg';
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); }

  function addKids(el, kids) {
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k === null || k === undefined || k === false) continue;
      if (Array.isArray(k)) { addKids(el, k); continue; }
      if (typeof k === 'string' || typeof k === 'number') { el.appendChild(document.createTextNode(String(k))); continue; }
      if (k.nodeType) el.appendChild(k);
    }
  }

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    if (arguments.length > 2) addKids(el, Array.prototype.slice.call(arguments, 2));
    return el;
  }

  function icon(name, cls) {
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'ico' + (cls ? ' ' + cls : ''));
    svg.innerHTML = (window.LUCIDE && (window.LUCIDE[name] || window.LUCIDE['circle-help'])) || '';
    return svg;
  }

  function hydrateIcons(root) {
    $$('[data-ico]', root || document).forEach(function (el) {
      var svg = icon(el.getAttribute('data-ico'));
      if (el.parentNode) el.parentNode.replaceChild(svg, el);
    });
  }

  /* ============================================================
   * 格式化
   * ============================================================ */
  function trimNum(n) {
    if (n >= 100) return String(Math.round(n));
    if (n >= 10) return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
    return (Math.round(n * 100) / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }
  /* ============================================================
   * 网速显示单位（与宿主 v2.4.6 的 speed-unit 契约对齐）
   * - mbps 默认：固定两位小数 Mbps，不随数值跳单位
   * - mbs  ：固定两位小数 MB/s（1 MB/s = 8 Mbps，十进制）
   * - auto ：按 SI 动态换单位，与宿主旧版 speed() 行为一致
   * 偏好存 localStorage（键名与宿主一致 zteplus-speed-unit），宿主改动时自动跟随。
   * ============================================================ */
  // 独立键名：插件有自己的单位偏好，不跟随宿主流量页的设置（避免在宿主切 MB/s 时插件被动变化）
  var SPEED_UNIT_KEY = 'rpkg:net-topology:speed-unit';
  var SPEED_UNITS = [
    { value: 'mbps', label: 'Mbps' },
    { value: 'mbs', label: 'MB/s' },
    { value: 'auto', label: '自动' }
  ];
  function normSpeedUnit(u) { return (u === 'mbps' || u === 'mbs' || u === 'auto') ? u : 'mbps'; }
  function readSpeedUnit() {
    try { return normSpeedUnit(localStorage.getItem(SPEED_UNIT_KEY)); } catch (e) { return 'mbps'; }
  }
  function writeSpeedUnit(u) {
    u = normSpeedUnit(u);
    try { localStorage.setItem(SPEED_UNIT_KEY, u); } catch (e) {}
  }
  function speedFixed(v) { return v >= 1000 ? v.toFixed(1) : v.toFixed(2); }
  function fmtSpeed(bps, unit) {
    var safe = Number(bps);
    if (!isFinite(safe) || safe <= 0) safe = 0;
    unit = normSpeedUnit(unit || state.speedUnit);
    if (unit === 'mbps') return speedFixed(safe / 1e6) + ' Mbps';
    if (unit === 'mbs') return speedFixed(safe / 8e6) + ' MB/s';
    var power = safe >= 1 ? Math.min(3, Math.floor(Math.log10(safe) / 3)) : 0;
    var units = ['bps', 'Kbps', 'Mbps', 'Gbps'];
    return (safe / Math.pow(1000, power)).toFixed(power ? 2 : 0) + ' ' + units[power];
  }
  // 兼容旧调用点：统一走当前单位偏好
  function fmtBps(v) { return fmtSpeed(v, state.speedUnit); }
  function bpsParts(v) {
    var s = fmtSpeed(v, state.speedUnit);
    var m = /^([\d.]+)\s*(.*)$/.exec(s);
    return m ? [m[1], m[2]] : ['0', 'Mbps'];
  }
  function fmtLinkMbps(m) {
    m = Number(m) || 0;
    if (m <= 0) return '';
    if (m >= 1000) return trimNum(m / 1000) + ' Gbps';
    return Math.round(m) + ' Mbps';
  }
  // 字节量（流量账本）与宿主 web/src/model.ts 的 bytes() 同口径：1024 进制，B/KiB/MiB/GiB/TiB
  function fmtBytes(v) {
    v = Number(v) || 0;
    if (v < 1024) return Math.max(0, Math.round(v)) + ' B';
    var power = Math.min(4, Math.floor(Math.log(v) / Math.log(1024)));
    var n = v / Math.pow(1024, power);
    return n.toFixed(power >= 2 ? 2 : 1) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][power];
  }
  // 与宿主 web/src/dualwan.ts wanUploadRatio 同口径：上传 / 下载；rx=0 且 tx>0 为 ∞
  function fmtRatio(rxBytes, txBytes) {
    var rx = Math.max(0, Number(rxBytes) || 0), tx = Math.max(0, Number(txBytes) || 0);
    if (rx <= 0) return tx > 0 ? '∞' : '—';
    return Math.round(tx / rx * 100) + '%';
  }
  function fmtDur(sec) {
    sec = Number(sec) || 0;
    if (sec <= 0) return '';
    var d = Math.floor(sec / 86400), hr = Math.floor((sec % 86400) / 3600), mn = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + ' 天 ' + hr + ' 小时';
    if (hr > 0) return hr + ' 小时 ' + mn + ' 分';
    if (mn > 0) return mn + ' 分钟';
    return Math.max(1, Math.round(sec)) + ' 秒';
  }
  function fmtSignal(v) { return (v && v < 0) ? ('\u2212' + Math.round(Math.abs(v)) + ' dBm') : ''; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtClock(tsSec) {
    var d = new Date((Number(tsSec) || 0) * 1000);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function parseTime(v) {
    if (v === null || v === undefined || v === '') return 0;
    if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
    var t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  function fmtAgo(tsSec, nowSec) {
    var s = Math.max(0, (Number(nowSec) || Math.floor(Date.now() / 1000)) - (Number(tsSec) || 0));
    if (s < 5) return '刚刚';
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }
  function fmtSeenShort(v) {
    var ms = parseTime(v); if (!ms) return '';
    var ago = Math.floor((Date.now() - ms) / 1000);
    if (ago < 60) return '刚刚';
    if (ago < 3600) return Math.floor(ago / 60) + ' 分钟前';
    if (ago < 86400) return Math.floor(ago / 3600) + ' 小时前';
    return Math.floor(ago / 86400) + ' 天前';
  }
  function fmtSeenAbs(v) {
    var ms = parseTime(v); if (!ms) return '—';
    var d = new Date(ms), now = new Date();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.toDateString() === now.toDateString()) return '今天 ' + hm;
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + hm + '（' + fmtSeenShort(v) + '）';
  }

  /* ============================================================
   * 数据模型
   * ============================================================ */
  var BAND_ORDER = ['2.4G', '5G', '6G', 'MLO'];
  var BAND_LABEL = { '2.4G': 'Wi-Fi 2.4 GHz', '5G': 'Wi-Fi 5 GHz', '6G': 'Wi-Fi 6 GHz', 'MLO': 'Wi-Fi MLO' };
  var BAND_SHORT = { '2.4G': '2.4 GHz', '5G': '5 GHz', '6G': '6 GHz', 'MLO': 'MLO' };
  var ROLE_LABEL = {
    adblock_only: '域名过滤 + 原厂直连',
    direct_clean: '纯净直连',
    smart: '域名过滤 + 原厂直连（旧版兼容）',
    global: '域名过滤 + 原厂直连（旧版兼容）'
  };
  var HOST_ICON_KEYS = {
    phone: 'smartphone', laptop: 'laptop', tablet: 'tablet', tv: 'tv', gamepad: 'gamepad-2',
    nas: 'hard-drive', speaker: 'speaker', watch: 'watch', camera: 'camera', light: 'lightbulb',
    printer: 'printer', smarthome: 'house', iot: 'cpu', router: 'router', wired: 'cable', wifi: 'wifi'
  };

  function normBand(b) {
    if (!b) return '';
    var s = String(b).toUpperCase().replace(/\s|GHZ|HZ/g, '');
    if (s === '2.4G' || s === '24G' || s === '2G') return '2.4G';
    if (s === '5G') return '5G';
    if (s === '6G') return '6G';
    if (s === 'MLO') return 'MLO';
    return String(b);
  }
  function bandLabel(b) { return BAND_LABEL[b] || (b ? 'Wi-Fi ' + b : 'Wi-Fi'); }
  function bandShort(b) { return BAND_SHORT[b] || (b || ''); }

  // 与宿主 web/src/mesh.ts 的 deviceConnectionType 保持同序
  function connType(d) {
    if (!d) return '';
    if (d.connection_type === 'wired' || d.connection_type === 'wifi') return d.connection_type;
    if (d.rate_source === 'wifi' || (d.signal_dbm || 0) < 0 || d.wifi_mode || d.wifi_band) return 'wifi';
    if (/^(wlan|ath|ra|rai)/.test(d.interface || '') || /^wl\d+$/.test(d.interface || '')) return 'wifi';
    if (/^eth[1-8]$/.test(d.interface || '')) return 'wired';
    return '';
  }
  function devName(d) {
    if (!d) return '未知设备';
    return d.alias || d.stock_alias || d.hostname || d.vendor || d.mac || '未知设备';
  }
  // 设备的物理接入端口（丝印名 / LAN 标签）：宿主 /v1/devices 的 port_label 分两种——
  //   非 eth0 的 LAN 口：由 iface 推导的 "LANn"（如 LAN2）
  //   eth0（原厂 WAN 口，盲插改作 LAN 时）：DevInfo.DeviceSummary 的丝印（如 W-2.5-WAN）
  // 而 /v1/network ports[].port_summary 永远是丝印（E-1-LAN2 / W-2.5-WAN），两边字符串并不能直接相等。
  // 归属统一按 ethN 接口名（device.interface === port.name）；丝印/标签只用于展示。
  function lanLabel(d) {
    if (!d) return '';
    if (d.port_label) return String(d.port_label);
    // 只有有线设备才按 ethN 推导 LANn；真机上挂在副路由下的 Wi-Fi 设备 interface 也会写成 eth1
    if (connType(d) === 'wired' && /^eth[1-8]$/.test(d.interface || '')) return 'LAN' + String(d.interface).slice(3);
    return '';
  }
  // 从丝印里取 LAN 序号：E-2.5-LAN1 / E-1-LAN2 / LAN2 → 1 / 2；W-2.5-WAN → 0（不是 LAN 标称口）
  function silkLanIndex(s) {
    var str = String(s || '').trim();
    var m = /LAN\s*(\d+)\s*$/i.exec(str);
    if (m) return parseInt(m[1], 10);
    return 0;
  }
  // 是否「挂在副路由下面的设备」：这类设备宿主也会把 interface 报成主路由回程口（如 eth1），
  // 不能把它们算到主路由物理端口上（真机上 Mesh 子路由下的 Wi-Fi 插座就报 interface=eth1 + mesh_parent）。
  function isBehindSubRouter(d) {
    return !!(d && !d.is_mesh_node && (d.mesh_parent || d.mesh_parent_mac || d.behind_mesh));
  }
  // 主路由某块物理 LAN 口上的设备列表（可能多台，例如网桥下的两台 NAS）：
  //   - 端口 role=wan 时返回空（WAN 口接的是光猫/上级路由，不是局域网终端）；
  //   - 只认有线设备（connection_type=wired），且不认挂在副路由下面的终端；
  //   - 副路由本身（回程线插在主路由 LAN 口）算该口的设备，排在最前；
  //   - 归属按 interface === port.name（eth0 上挂着 Z4-10NT-2.5G，哪怕丝印是 W-2.5-WAN 被改作 LAN）；
  //   - 没有 interface 的老固件才用 port_label 与丝印的 LAN 序号互证。
  function portDevices(port, m) {
    var out = [];
    if (!port || !m) return out;
    if (String(port.role || '').toLowerCase() === 'wan') return out;
    var devs = (m.devices || []).slice();
    devs.sort(function (a, b) { return (a.is_mesh_node ? 0 : 1) - (b.is_mesh_node ? 0 : 1); });   // 副路由优先
    for (var i = 0; i < devs.length; i++) {
      var d = devs[i];
      if (connType(d) !== 'wired') continue;
      if (isBehindSubRouter(d)) continue;   // 副路由下挂的终端不在主路由端口
      if (port.name && String(d.interface || '') === String(port.name)) { out.push(d); continue; }
      // 没有 interface（老固件/仅 laninfo 行）时，用 port_label 与丝印的 LAN 序号互证
      if (!d.interface) {
        var n1 = silkLanIndex(d.port_label), n2 = silkLanIndex(port.port_summary);
        if (n1 && n2 && n1 === n2) out.push(d);
      }
    }
    return out;
  }
  function deviceForPort(port, m) {
    var list = portDevices(port, m);
    return list.length ? list[0] : null;
  }
  // 设备所在的主路由物理端口（interface 匹配；找不到返回 null）
  function portOfDevice(d, m) {
    if (!d || !m || !m.ports || !m.ports.length) return null;
    for (var i = 0; i < m.ports.length; i++) {
      var p = m.ports[i];
      if (String(p.role || '').toLowerCase() === 'wan') continue;
      if (String(p.name || '') === String(d.interface || '')) return p;
    }
    return null;
  }
  // 设备接入端口展示名：LAN 口用 "LANn"；原厂 WAN 丝印口被改作 LAN 时显示 "原 WAN 口"
  function portTextFor(d, m) {
    var p = portOfDevice(d, m);
    if (p) {
      var sum = String(p.port_summary || '');
      if (silkLanIndex(sum)) return 'LAN' + silkLanIndex(sum);
      if (/WAN/i.test(sum)) return '原 WAN 口';
      return sum || String(p.name || '');
    }
    return lanLabel(d) || '有线';
  }
  // 端口副标题：该口上的设备名（多台时 "A 等 N 台"）
  function portDevSub(devs) {
    if (!devs || !devs.length) return '';
    var first = devName(devs[0]);
    if (devs.length === 1) return first;
    return first + ' 等 ' + devs.length + ' 台';
  }
  function devRx(d) { return d.rate_source ? (Number(d.rx_bps) || 0) : (d.rx_bps_est != null ? (Number(d.rx_bps_est) || 0) : (Number(d.rx_bps) || 0)); }
  function devTx(d) { return d.rate_source ? (Number(d.tx_bps) || 0) : (d.tx_bps_est != null ? (Number(d.tx_bps_est) || 0) : (Number(d.tx_bps) || 0)); }
  function isOnline(d) { return !!(d && d.online === true); }
  function isPausedNow(d) { return !!(d && d.internet_paused === true); }
  function rateSourceLabel(src) {
    if (src === 'wifi') return '无线驱动计数';
    if (src === 'port') return '端口计数';
    if (src === 'laninfo') return 'LAN 信息计数';
    return '连接追踪估算';
  }

  function iconKeyFor(d) {
    if (d.icon && HOST_ICON_KEYS[d.icon]) return HOST_ICON_KEYS[d.icon];
    var hint = [d.alias, d.stock_alias, d.hostname, d.vendor].join(' ').toLowerCase();
    if (/ipad|tablet|matepad|平板/.test(hint)) return 'tablet';
    if (/watch|手表/.test(hint)) return 'watch';
    if (/synology|qnap|diskstation|\bnas\b|飞牛|fnos/.test(hint)) return 'hard-drive';
    if (/printer|打印机/.test(hint)) return 'printer';
    if (/camera|摄像|ipc[-_]|摄像头/.test(hint)) return 'camera';
    if (/yeelink|light|灯/.test(hint)) return 'lightbulb';
    if (/speaker|homepod|音箱|小爱/.test(hint)) return 'speaker';
    if (/ps[345]|xbox|playstation|nintendo|switch|steam\s*deck|游戏机/.test(hint)) return 'gamepad-2';
    if (/tv|电视|mibox|机顶盒/.test(hint)) return 'tv';
    if (d.smart_home) return 'house';
    if (/phone|iphone|redmi|android|pixel|手机/.test(hint)) return 'smartphone';
    if (/pc|book|desktop|laptop|台式|笔电|windows|macbook/.test(hint)) return 'laptop';
    if (d.is_mesh_node) return 'router';
    var c = connType(d);
    if (c === 'wifi') return 'wifi';
    if (c === 'wired') return 'cable';
    return 'monitor-smartphone';
  }

  function buildModel(data) {
    var net = (data && data.network) || {};
    var all = ((data && data.devices) || []).filter(function (d) { return d && d.mac && !d.internal; });
    var radios = Array.isArray(net.radios) ? net.radios : [];
    var ports = Array.isArray(net.ports) ? net.ports : [];
    var mesh = (net.mesh && typeof net.mesh === 'object') ? net.mesh : null;
    var meshDevices = all.filter(function (d) { return d.is_mesh_node; });
    var meshNodes = (mesh && Array.isArray(mesh.nodes)) ? mesh.nodes.slice() : [];
    if (!meshNodes.length && meshDevices.length) {
      meshNodes = meshDevices.map(function (d) {
        return { id: d.mac, name: devName(d), mac: d.mac, ip: d.ip, online: isOnline(d), backhaul: connType(d), port_label: lanLabel(d), interface: d.interface, client_count: 0, _fallback: true };
      });
    }
    meshNodes.forEach(function (n, i) { n._key = 'mesh:' + (n.id || n.mac || ('n' + i)); });
    meshNodes.forEach(function (n) {
      n._device = null;
      for (var i = 0; i < meshDevices.length; i++) {
        var d = meshDevices[i];
        if ((n.mac && d.mac && String(n.mac).toLowerCase() === String(d.mac).toLowerCase()) ||
            (n.name && (n.name === d.mesh_name || n.name === devName(d))) ||
            (n.alias && n.alias === devName(d))) { n._device = d; break; }
      }
    });
    function meshByRef(name, mac) {
      for (var i = 0; i < meshNodes.length; i++) {
        var n = meshNodes[i];
        if (mac && n.mac && String(n.mac).toLowerCase() === String(mac).toLowerCase()) return n;
        if (name && (n.name === name || n.alias === name || n.id === name)) return n;
      }
      return null;
    }
    var leaves = all.filter(function (d) { return !d.is_mesh_node; });
    leaves.forEach(function (d) {
      d._conn = connType(d);
      d._parent = '';
      if (d.mesh_parent || d.mesh_parent_mac) {
        var p = meshByRef(d.mesh_parent, d.mesh_parent_mac);
        if (p) d._parent = p._key;
      }
      if (!d._parent) {
        if (d._conn === 'wired') d._parent = 'wired';
        else if (d._conn === 'wifi') d._parent = 'band:' + (normBand(d.wifi_band) || 'unknown');
        else d._parent = 'other';
      }
    });

    /* ---------- 接入行（Mesh 节点 / 有线 / 频段 / 其它） ---------- */
    var rows = [];
    meshNodes.forEach(function (n) {
      var online = n.online !== false;
      var bh = String(n.backhaul || '').toLowerCase();
      var parts = [];
      if (!online) parts.push('已离线');
      else if (bh === 'wired') {
        parts.push('有线回程' + (n.port_label ? ' ' + n.port_label : ''));
        if (n.link_mbps) parts.push(fmtLinkMbps(n.link_mbps));
      } else if (bh === 'wireless') {
        parts.push('无线回程' + (n.band ? ' ' + n.band : ''));
        if (n.rssi_dbm) parts.push(fmtSignal(n.rssi_dbm));
        if (n.link_mbps) parts.push(fmtLinkMbps(n.link_mbps));
      } else parts.push('回程方式未知');
      rows.push({
        id: n._key, kind: 'mesh', title: n.alias || n.name || 'Mesh 子路由', sub: parts.join(' · '),
        glyph: 'router', tone: 'violet', node: n, device: n._device, online: online, backhaul: bh || 'unknown',
        leaves: leaves.filter(function (d) { return d._parent === n._key; }), radio: null
      });
    });

    var wiredLeaves = leaves.filter(function (d) { return d._parent === 'wired'; });
    if (wiredLeaves.length) {
      var nums = [];
      wiredLeaves.forEach(function (d) {
        // 端口编号以 /v1/network ports[] 丝印为准（eth2 的 port_label 是 LAN2，但丝印是 E-1-LAN2 → LAN2；
        // eth0 被盲插改作 LAN 时丝印是 W-2.5-WAN，不是 LAN 编号，不参与）。没有端口表时才退回 port_label。
        var p = portOfDevice(d, { ports: ports, devices: all });
        var v = p ? silkLanIndex(p.port_summary) : silkLanIndex(lanLabel(d) || '');
        if (v && nums.indexOf(v) < 0) nums.push(v);
      });
      nums.sort(function (a, b) { return a - b; });
      var range = '';
      if (nums.length === 1) range = 'LAN' + nums[0];
      else if (nums.length === 2) range = 'LAN' + nums[0] + '、' + nums[1];
      else if (nums.length > 2) {
        // 连续编号才写区间（LAN2–4），不连续则逐个列出（避免把中间没用的口也算进去）
        var contiguous = true;
        for (var k = 1; k < nums.length; k++) if (nums[k] !== nums[k - 1] + 1) { contiguous = false; break; }
        range = contiguous ? ('LAN' + nums[0] + '–' + nums[nums.length - 1]) : ('LAN' + nums.join('、'));
      }
      var speeds = wiredLeaves.map(function (d) { return Number(d.link_mbps) || 0; }).filter(function (v) { return v > 0; });
      var maxSpeed = speeds.length ? Math.max.apply(null, speeds) : 0;
      rows.push({
        id: 'wired', kind: 'wired', title: '有线' + (range ? ' ' + range : ''),
        sub: wiredLeaves.length + ' 台' + (maxSpeed ? ' · 最高 ' + fmtLinkMbps(maxSpeed) : ''),
        glyph: 'ethernet-port', tone: 'teal', leaves: wiredLeaves, radio: null, online: true
      });
    }

    var bandsSeen = [];
    function addBand(b) { if (b && bandsSeen.indexOf(b) < 0) bandsSeen.push(b); }
    radios.forEach(function (r) { addBand(normBand(r.band)); });
    leaves.forEach(function (d) { if (d._conn === 'wifi') addBand(normBand(d.wifi_band) || 'unknown'); });
    bandsSeen.sort(function (a, b) {
      var ia = BAND_ORDER.indexOf(a), ib = BAND_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    bandsSeen.forEach(function (b) {
      var rowLeaves = leaves.filter(function (d) { return d._parent === 'band:' + b; });
      var radio = null;
      for (var i = 0; i < radios.length; i++) if (normBand(radios[i].band) === b) { radio = radios[i]; break; }
      if (!rowLeaves.length && !radio) return;
      var parts2 = [];
      if (radio) {
        if (radio.channel) parts2.push('信道 ' + radio.channel);
        if (radio.width_mhz) parts2.push(radio.width_mhz + ' MHz');
      }
      parts2.push(rowLeaves.length + ' 台');
      rows.push({
        id: 'band:' + b, kind: 'band', band: b, title: b === 'unknown' ? 'Wi-Fi（频段未知）' : bandLabel(b),
        sub: parts2.join(' · '), glyph: 'wifi', tone: 'blue', leaves: rowLeaves, radio: radio, online: true
      });
    });

    var otherLeaves = leaves.filter(function (d) { return d._parent === 'other'; });
    if (otherLeaves.length) {
      rows.push({ id: 'other', kind: 'other', title: '接入方式未知', sub: otherLeaves.length + ' 台', glyph: 'circle-help', tone: 'muted', leaves: otherLeaves, radio: null, online: true });
    }

    /* ---------- 统计 ---------- */
    var onlineCount = all.filter(isOnline).length;
    var wiredCount = all.filter(function (d) { return connType(d) === 'wired'; }).length;
    var wifiCount = all.filter(function (d) { return connType(d) === 'wifi'; }).length;
    var meshWired = meshDevices.filter(function (d) { return connType(d) === 'wired'; }).length;
    var bandCount = {};
    leaves.forEach(function (d) { if (d._conn === 'wifi') { var b = normBand(d.wifi_band) || 'unknown'; bandCount[b] = (bandCount[b] || 0) + 1; } });
    var portUp = ports.filter(function (p) { return p.link_up; }).length;
    var rxSum = 0, txSum = 0;
    all.forEach(function (d) { rxSum += devRx(d); txSum += devTx(d); });
    var meshOnline = mesh && mesh.online_count != null ? mesh.online_count : meshNodes.filter(function (n) { return n.online !== false; }).length;
    var meshTotal = mesh && mesh.total_count != null ? mesh.total_count : meshNodes.length;
    var meshClients = 0;
    meshNodes.forEach(function (n) { meshClients += leaves.filter(function (d) { return d._parent === n._key; }).length; });

    var byMac = {};
    all.forEach(function (d) { byMac[d.mac] = d; });
    leaves.forEach(function (d) { byMac[d.mac] = d; });

    /* ---------- WAN 出口判定 ----------
     * 宿主（≥ v2.4.1，含 PR #64 的 LAN 网桥成员判定）在 /v1/network 的 ports[].role 里给出实际 WAN 口：
     *   dataplane.wan_port（手动）> LAN 网桥成员关系（唯一桥外物理口）> 原厂 wan_lport。
     * 但 port_summary 丝印来自 DevInfo.DeviceSummary，始终按出厂布局标注；改线/WAN·LAN 盲插重映射后，
     * 宿主 role=wan 会落在丝印为 LAN 的端口上（即「LAN 口复用为 WAN」，例如光猫接 LAN4 口）。
     * 因此：role=wan 为准（它包含桥成员这个硬事实），丝印只用于说明端口位置与「该口标称 LAN」；
     * 宿主没标 role=wan 时不按丝印猜口，只列候选供人工核对（保持 unknown）。
     * wan_iface 是逻辑接口（ppp0 等），很多部署下宿主不提供，仅用于补充说明。
     * 返回 { iface, port, device, source:'host'|'role'|'unknown', wanOnLanPort, silkWanPort, silkWanName,
     *        trusted, candidates, nameShort, speed, sub, hint, label }
     */
    function inferWAN() {
      var hostIface = String(net.wan_iface || '').trim();
      var byRole = null, bySilk = null;
      ports.forEach(function (p) {
        var sum = String(p.port_summary || '');
        if (!bySilk && /(^|[-_ ])WAN([-_ ]|$)/i.test(sum)) bySilk = p;
        if (!byRole && String(p.role || '').toLowerCase() === 'wan') byRole = p;
      });
      function silkKind(p) {
        var s = p ? String(p.port_summary || '') : '';
        if (/WAN/i.test(s)) return 'wan';
        if (/LAN/i.test(s)) return 'lan';
        return '';
      }
      // 物理端口归属设备：统一走 portDevices（role=wan 不归属；只认有线且不含副路由下挂终端）
      var portCtx = { devices: all, ports: ports };
      function deviceOnPort(port) {
        var list = portDevices(port, portCtx);
        return list.length ? list[0] : null;
      }
      var port = null, source = 'unknown';
      var wanOnLanPort = false;    // role=wan 落在丝印为 LAN 的端口上（LAN 口复用为 WAN / WAN·LAN 盲插重映射）
      var silkWanPort = null;      // 出厂丝印 WAN 口若已被改作 LAN，记录它供抽屉说明与端口卡标注
      if (byRole) {
        port = byRole;
        source = 'host';         // 端口已由宿主确定（role=wan），不算插件猜测
        wanOnLanPort = silkKind(byRole) === 'lan';
        if (wanOnLanPort && bySilk && bySilk !== byRole) silkWanPort = bySilk;
      } else if (bySilk && hostIface) {
        // 宿主给了逻辑接口但端口列表里没有 role=wan（旧固件/缺字段）：只作位置提示
        port = bySilk;
        source = 'host';
      }
      var dev = deviceOnPort(port);
      var trusted = source !== 'unknown';
      var speed = port ? fmtLinkMbps(port.max_speed_mbps) : '';
      var nameShort = port ? String(port.port_summary || port.name) : '';
      var silkWanName = silkWanPort ? String(silkWanPort.port_summary || silkWanPort.name) : '';

      /* 候选端口：仅在宿主未标出 WAN 口时给出，按启发式打分排序，供人工确认（不自动采纳）。
       * 依据：已连接但无局域网终端（上联侧在 LAN 设备表之外，如光猫/上级路由）＞ 丝印为 WAN 口
       * （但宿主未标 role=wan，可能已改作 LAN）＞ 丝印缺失（老固件无 DeviceSummary）＞ 2.5G 高速口。 */
      var candidates = [];
      if (!trusted && ports.length) {
        // 「缺丝印」只有在部分端口有丝印、个别缺失时才算线索；全机都没有丝印（老固件）时不算
        var silkCount = 0;
        ports.forEach(function (p) { if (String(p.port_summary || '').trim()) silkCount++; });
        var partialSilk = silkCount > 0 && silkCount < ports.length;
        ports.forEach(function (p) {
          var sum = String(p.port_summary || '');
          var role = String(p.role || '').toLowerCase();
          var pdev = deviceOnPort(p);
          var reasons = [];
          var score = 0;
          if (role === 'wan') {
            score += 100;
            reasons.push('宿主标 role=wan');
          }
          if (p.link_up && !pdev) {
            score += 30;
            reasons.push('已连接但未识别到局域网终端（可能上联光猫/上级路由）');
          }
          if (p === bySilk) {
            score += 20;
            reasons.push('机壳丝印为 WAN 口（但宿主未标 role=wan，可能已改作 LAN）');
          }
          if (partialSilk && !sum) {
            score += 10;
            reasons.push('固件未提供该口丝印（可能是 WAN）');
          }
          if ((Number(p.max_speed_mbps) || 0) >= 2500 && p.link_up) {
            score += 5;
            reasons.push('2.5 Gbps 高速口');
          }
          if (!reasons.length) return;   // 没有任何线索的口不列进候选，避免凑数
          candidates.push({
            port: p, device: pdev, score: score,
            label: (sum || p.name),
            roleLabel: role === 'wan' ? 'WAN' : (role === 'lan' ? 'LAN' : String(p.role || '端口')),
            speed: fmtLinkMbps(p.max_speed_mbps),
            linkUp: !!p.link_up,
            reasons: reasons
          });
        });
        candidates.sort(function (a, b) { return b.score - a.score; });
        candidates = candidates.slice(0, 5);
      }
      var sub = '';
      if (port && source === 'host' && hostIface) {
        sub = 'WAN · ' + hostIface + ' · ' + nameShort;
      } else if (port && wanOnLanPort) {
        sub = nameShort + ' 复用为 WAN' + (speed ? ' · ' + speed : '') + (port.link_up ? ' · 已接入' : ' · 未接入');
      } else if (port) {
        sub = nameShort + (speed ? ' · ' + speed : '') + (port.link_up ? ' · 已接入' : ' · 未接入');
      } else {
        sub = '未识别 WAN 接口';
      }
      var hint = '';
      if (source === 'host' && hostIface) {
        hint = '宿主 /v1/network 直接给出的 WAN 逻辑接口' + (port ? '；物理端口按宿主端口角色 role=wan 确定' : '') + '。';
      } else if (port && wanOnLanPort) {
        hint = '宿主端口角色 role=wan 落在 ' + nameShort + '：该口是 LAN 网桥之外唯一的物理上联口（宿主按 LAN 网桥成员关系判定），' +
          '丝印标称 LAN 口，属于 LAN 口复用为 WAN（WAN/LAN 盲插重映射 / 改线接光猫）。' +
          (silkWanName ? '出厂 WAN 丝印口 ' + silkWanName + ' 现已加入网桥作 LAN 使用。' : '');
      } else if (port) {
        hint = '宿主端口角色 role=wan 指向 ' + nameShort + '（' + (speed || '速率未知') + '）。';
      } else if (ports.length) {
        hint = '宿主未标出 role=wan 的物理端口（可能无法唯一确认 WAN 口，已回退逻辑接口计数），本插件不按丝印猜口。';
      } else {
        hint = '宿主未提供物理端口信息，且没有 WAN 逻辑接口。';
      }
      return {
        iface: hostIface, port: port, device: dev, source: source, trusted: trusted,
        wanOnLanPort: wanOnLanPort, silkWanPort: silkWanPort, silkWanName: silkWanName,
        candidates: candidates,
        nameShort: nameShort, speed: speed, sub: sub, hint: hint,
        label: hostIface || (nameShort ? nameShort + (speed ? ' · ' + speed : '') : '未识别')
      };
    }

    var wanInfo = inferWAN();

    /* ---------- 出口速率与终端流量（zte.host.traffic / traffic_devices，可选能力） ---------- */
    var traffic = (data && typeof data.traffic === 'object' && data.traffic) || {};
    var devTraffic = (data && typeof data.device_traffic === 'object' && data.device_traffic) || {};
    var todayMap = (devTraffic.today && typeof devTraffic.today === 'object') ? devTraffic.today : {};
    var weekMap = (devTraffic.week && typeof devTraffic.week === 'object') ? devTraffic.week : {};
    function memTraffic(mac) {
      var k = String(mac || '').toLowerCase();
      var t = todayMap[k], w = weekMap[k];
      if (!t && !w) return null;
      return { today: t || null, week: w || null };
    }
    var realtime = (data && typeof data.realtime === 'object' && data.realtime) || {};
    var wanTraffic = (traffic.wan && typeof traffic.wan === 'object') ? traffic.wan : null;

    return {
      net: net, ports: ports, radios: radios, mesh: mesh, meshNodes: meshNodes, devices: all, leaves: leaves, rows: rows, byMac: byMac,
      meshByRef: meshByRef, wan: wanInfo,
      traffic: traffic, wanTraffic: wanTraffic,
      deviceTraffic: devTraffic, memTraffic: memTraffic,
      realtime: realtime,
      stats: {
        total: all.length, online: onlineCount, offline: all.length - onlineCount,
        wired: wiredCount, wifi: wifiCount, meshWired: meshWired, bandCount: bandCount,
        portUp: portUp, portTotal: ports.length, rxSum: rxSum, txSum: txSum,
        meshOnline: meshOnline, meshTotal: meshTotal, meshClients: meshClients
      },
      changes: Array.isArray(data && data.changes) ? data.changes : [],
      warnings: Array.isArray(data && data.warnings) ? data.warnings : [],
      generatedAt: (data && data.generated_at) || 0
    };
  }

  /* ============================================================
   * 状态
   * ============================================================ */
  var state = {
    data: null, model: null, view: 'topo', filter: 'all', query: '',
    sel: null, zoom: 1, tx: 0, ty: 0, loadedAt: 0, loading: false, lastError: null,
    narrow: false,
    drawerOpen: false, drawerP: 1, drawerO: .35, drawerKick: null, lastFocus: null,
    gesture: 0, pendingRender: false,
    speedUnit: 'mbps',
    // 实时链路（SSE）：connected / fallback（底座不支持或不支持 SSE 时退回 5s 轮询）
    sse: 'off', sseSrc: null, sseRetryAt: 0, liveMode: 'poll'
  };
  // 手势进行中（拖拽画布 / 拖拽抽屉）暂停重建画布与抽屉 DOM：
  // 否则 5 秒自动刷新会把 pointerdown 命中的节点移出文档，浏览器随即派发 pointercancel 打断手势。
  function beginGesture() { state.gesture++; }
  function endGesture() {
    if (state.gesture > 0) state.gesture--;
    if (!state.gesture && state.pendingRender) { state.pendingRender = false; renderAll(); }
  }
  var PREF_KEY = 'rpkg:net-topology:view';

  function isNarrow() { return window.matchMedia('(max-width: 720px)').matches; }
  function mqNarrow() { return window.matchMedia('(max-width: 720px)'); }

  /* ============================================================
   * 流体物理引擎（Apple Design）
   * 弹簧：response（趋近目标的响应时间，秒）+ damping（阻尼比）。
   * 官方交互参数：抽屉 / 底部弹层 0.8 / 0.3s；通用落位 1.0 / 0.34s；动量接收 0.92 / 0.38s。
   * 支持中途打断（从当前值与速度重新起算）、速度移交（手势释放速度直接作为初速度）。
   * ============================================================ */
  var reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  function reducedMotion() { return !!reduceMq.matches; }
  var SPRING = {
    sheet: { damping: .8, response: .3 },
    settle: { damping: 1.0, response: .34 },
    momentum: { damping: .92, response: .38 },
    close: { damping: .95, response: .26 }
  };
  var springRafs = {};
  function cancelSpring(key) {
    if (springRafs[key]) { cancelAnimationFrame(springRafs[key]); springRafs[key] = 0; }
  }
  function springTo(key, cfg) {
    cancelSpring(key);
    var to = cfg.to, x = cfg.from, v = cfg.velocity || 0;
    if (reducedMotion() || !cfg.response) { cfg.update(to, 0); if (cfg.done) cfg.done(); return; }
    var w = 2 * Math.PI / cfg.response;
    var z = cfg.damping == null ? .8 : cfg.damping;
    var eps = cfg.eps != null ? cfg.eps : .35;      // 落位阈值（与值同单位，默认 0.35px）
    var veps = cfg.veps != null ? cfg.veps : 6;
    var last = performance.now();
    function step(now) {
      var dt = Math.min(.032, Math.max(.001, (now - last) / 1000));
      last = now;
      var a = -w * w * (x - to) - 2 * z * w * v;
      v += a * dt; x += v * dt;
      if (Math.abs(x - to) < eps && Math.abs(v) < veps) {
        springRafs[key] = 0;
        cfg.update(to, 0);
        if (cfg.done) cfg.done();
        return;
      }
      cfg.update(x, v);
      springRafs[key] = requestAnimationFrame(step);
    }
    springRafs[key] = requestAnimationFrame(step);
  }
  // 动量投射（Apple 官方公式）：decelerationRate 0.99 更干脆
  function projectMomentum(vpx, rate) {
    rate = rate || .99;
    return (vpx / 1000) * rate / (1 - rate);
  }
  // 橡胶边界：越界越多阻尼越强，不会硬截断
  function rubberBand(over, dim) {
    var c = .55;
    return (1 - 1 / ((over * c) / Math.max(1, dim) + 1)) * dim;
  }
  // 手势速度采样（px/s）
  function makeVelocity() {
    var buf = [];
    return {
      reset: function () { buf.length = 0; },
      push: function (x, y, t) { buf.push({ x: x, y: y, t: t }); if (buf.length > 6) buf.shift(); },
      v: function () {
        if (buf.length < 2) return { x: 0, y: 0 };
        var a = buf[0], b = buf[buf.length - 1], dt = (b.t - a.t) / 1000;
        if (dt < .008 || dt > .14) return { x: 0, y: 0 };
        return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
      }
    };
  }

  /* ============================================================
   * 筛选与匹配
   * ============================================================ */
  function deviceMatchesFilter(d, filter) {
    if (filter === 'all') return true;
    if (filter === 'online') return isOnline(d);
    if (filter === 'offline') return !isOnline(d);
    if (filter === 'wired') return connType(d) === 'wired';
    if (filter === 'wifi') return connType(d) === 'wifi';
    return true;
  }
  function rowState(row, filter) {
    var leaves = row.leaves.filter(function (d) { return deviceMatchesFilter(d, filter); });
    var show;
    if (filter === 'all') show = true;
    else if (filter === 'online') show = row.kind === 'mesh' ? row.online : leaves.length > 0;
    else if (filter === 'offline') show = leaves.length > 0;
    else if (filter === 'wired') {
      if (row.kind === 'wired') show = true;
      else if (row.kind === 'mesh') show = row.backhaul === 'wired' || leaves.length > 0;
      else show = leaves.length > 0;
    } else {
      if (row.kind === 'mesh') show = row.backhaul !== 'wired' || leaves.length > 0;
      else show = leaves.length > 0;
    }
    return { show: show, leaves: leaves };
  }
  function devMatchesQuery(d, q) {
    if (!q) return true;
    var s = [devName(d), d.alias, d.stock_alias, d.hostname, d.vendor, d.ip, d.mac, d.mesh_name].join(' ').toLowerCase();
    return s.indexOf(q) >= 0;
  }

  /* ============================================================
   * 选中 / 路径链
   * ============================================================ */
  function parentIdOfSel(sel) {
    if (!state.model || !sel) return '';
    if (sel.indexOf('dev:') === 0) {
      var d = state.model.byMac[sel.slice(4)];
      return d ? d._parent : '';
    }
    return '';
  }
  function selChain(sel) {
    if (!sel) return [];
    if (sel === 'wan') return ['wan', 'root'];
    if (sel === 'root') return ['root'];
    if (sel.indexOf('dev:') === 0) { var p = parentIdOfSel(sel); return p ? [sel, p, 'root'] : [sel]; }
    return [sel, 'root'];
  }
  function findMeshRow(id) {
    if (!state.model) return null;
    for (var i = 0; i < state.model.rows.length; i++) if (state.model.rows[i].id === id) return state.model.rows[i];
    return null;
  }

  function applyHighlight() {
    var scene = $('#scene'), svg = $('#edges');
    if (!scene || !svg) return;
    var chain = selChain(state.sel);
    scene.classList.toggle('has-sel', !!state.sel);
    $$('path', svg).forEach(function (p) {
      var f = p.getAttribute('data-from'), t = p.getAttribute('data-to');
      var hit = false;
      if (state.sel) {
        if (state.sel === 'root') hit = (f === 'root' || t === 'root');
        else if (state.sel === 'wan') hit = (f === 'wan' || t === 'wan');
        else hit = (chain.indexOf(f) >= 0 && chain.indexOf(t) >= 0) || f === state.sel;
      }
      p.classList.toggle('hl', hit);
    });
  }
  function syncSelectionUI() {
    $$('[data-sel]').forEach(function (el) { el.classList.toggle('sel', el.getAttribute('data-sel') === state.sel); });
    $$('.lrow').forEach(function (el) { el.classList.toggle('sel', el.getAttribute('data-sel') === state.sel); });
  }
  function select(id) {
    var next = id || null;
    if (next && !state.sel) state.lastFocus = document.activeElement;
    state.sel = next;
    var pop = $('#legendPop'); if (pop) pop.hidden = true;
    syncSelectionUI();
    renderDrawer();
    applyHighlight();
    if (state.sel) ensureVisible();
  }
  // 抽屉展开后若选中节点被遮挡，用弹簧把画布平移回可视区（不再瞬移）
  function ensureVisible() {
    if (state.view !== 'topo' || isNarrow() || !state.sel) return;
    var scene = $('#scene'), stage = $('#stage');
    if (!scene || !stage || stage.hidden) return;
    var target = null;
    $$('[data-sel]', scene).forEach(function (x) { if (x.getAttribute('data-sel') === state.sel) target = x; });
    if (!target) return;
    var sr = stage.getBoundingClientRect(), er = target.getBoundingClientRect();
    var pad = 16, moved = false;
    var tx = state.tx, ty = state.ty;
    var limitRight = sr.right - (376 + 8 + 8 + pad);   // 抽屉宽 376 + 两侧 8px 浮边 + 间距
    if (er.right > limitRight) { tx -= (er.right - limitRight); moved = true; }
    if (er.left < sr.left + pad) { tx += (sr.left + pad - er.left); moved = true; }
    if (er.bottom > sr.bottom - pad) { ty -= (er.bottom - (sr.bottom - pad)); moved = true; }
    if (er.top < sr.top + pad) { ty += ((sr.top + pad) - er.top); moved = true; }
    if (!moved) return;
    var b = panBounds(state.zoom);
    tx = clamp(tx, b.minX, b.maxX);
    ty = clamp(ty, b.minY, b.maxY);
    if (reducedMotion()) { state.tx = tx; state.ty = ty; applyTransform(); drawEdges(); applyHighlight(); return; }
    cancelSpring('panX'); cancelSpring('panY');
    springTo('panX', { from: state.tx, to: tx, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (x) { state.tx = x; applyTransform(); } });
    springTo('panY', { from: state.ty, to: ty, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (y) { state.ty = y; applyTransform(); },
      done: function () { drawEdges(); applyHighlight(); } });
  }

  /* ============================================================
   * 提示
   * ============================================================ */
  var toastTimer = 0;
  function showToast(msg, tone) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.setAttribute('data-tone', tone || 'ok');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 1800);
    if (window.ZTEPlusSDK && typeof window.ZTEPlusSDK.toast === 'function') {
      try { window.ZTEPlusSDK.toast(msg, tone || 'ok'); } catch (e) {}
    }
  }
  function copyText(text) {
    if (!text) return;
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? '已复制到剪贴板' : '复制失败，请手动选择', ok ? 'ok' : 'err');
      } catch (e) { showToast('复制失败', 'err'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showToast('已复制到剪贴板', 'ok'); }, fallback);
    } else fallback();
  }

  /* ============================================================
   * 渲染：顶部信息 / 横幅 / KPI / 筛选
   * ============================================================ */
  function renderHero() {
    var m = state.model;
    var net = m ? m.net : {};
    $('#heroModel').textContent = net.model || '未知机型';
    var tier = $('#heroTier');
    if (net.hw_tier) { tier.hidden = false; tier.textContent = '硬件档位 ' + net.hw_tier; } else { tier.hidden = true; }
    var sub = $('#heroSub'); clear(sub);
    function part(k, v) { if (v === null || v === undefined || v === '') return; sub.appendChild(h('span', null, k + ' ', h('b', { text: String(v) }))); }
    part('LAN', net.lan_ip || net.lan_cidr || '—');
    part('WAN 接口', (m && m.wan && m.wan.iface) ? m.wan.iface : ((m && m.wan && m.wan.trusted && m.wan.nameShort) ? m.wan.nameShort + (m.wan.wanOnLanPort ? '（LAN 口复用）' : '') : '—'));
    part('网桥', net.lan_bridge);
    part('厂商', net.host_vendor);
    sub.appendChild(h('span', null, '由 host_api 只读聚合'));
  }

  function renderBanner() {
    var box = $('#banner'); clear(box);
    var m = state.model;
    if (state.lastError) {
      box.appendChild(h('div', { class: 'hint red', role: 'status' }, icon('triangle-alert'), '无法连接插件服务：' + state.lastError + ' ', h('button', { type: 'button', class: 'btn ghost', onClick: function () { load(false); } }, '重试')));
      return;
    }
    if (!m) return;
    if (m.warnings.length) {
      box.appendChild(h('div', { class: 'hint amber', role: 'status' }, icon('circle-alert'), '部分数据不可用：' + m.warnings.join('；')));
    }
  }

  function renderKpis() {
    var wrap = $('#kpis'); clear(wrap);
    var m = state.model; if (!m) return;
    var s = m.stats;
    var bands = [];
    ['2.4G', '5G', '6G', 'MLO'].forEach(function (b) { if (s.bandCount[b]) bands.push(bandShort(b) + ' ' + s.bandCount[b]); });
    var tiles = [];

    tiles.push({
      k: '终端设备', ic: 'monitor-smartphone', v: String(s.total), unit: '台',
      d: '在线 ' + s.online + ' · 离线 ' + s.offline, click: function () { setFilter('all'); }
    });
    tiles.push({
      k: '无线终端', ic: 'wifi', v: String(s.wifi), unit: '台',
      d: bands.length ? bands.join(' · ') : '暂无无线终端', click: function () { setFilter('wifi'); }
    });
    tiles.push({
      k: '有线终端', ic: 'ethernet-port', v: String(s.wired), unit: '台',
      d: '直连 ' + Math.max(0, s.wired - s.meshWired) + ' 台' + (s.meshWired ? ' · 副路由 ' + s.meshWired + ' 台' : ''), click: function () { setFilter('wired'); }
    });
    if (s.meshTotal > 0) {
      tiles.push({
        k: 'Mesh 子路由', ic: 'router', v: s.meshOnline + '/' + s.meshTotal, unit: '在线',
        d: '挂载终端 ' + s.meshClients + ' 台', click: function () { var r = m.rows.filter(function (x) { return x.kind === 'mesh'; })[0]; if (r) select(r.id); }
      });
    } else {
      tiles.push({ k: 'Mesh 子路由', ic: 'router', v: '—', unit: '', d: '未检测到子路由', click: null });
    }
    if (s.portTotal > 0) {
      var wanN = m.ports.filter(function (p) { return p.role === 'wan'; }).length;
      tiles.push({
        k: '物理端口', ic: 'cable', v: s.portUp + '/' + s.portTotal, unit: '在用',
        d: wanN + ' WAN · ' + (s.portTotal - wanN) + ' LAN', click: function () { select('wired'); }
      });
    } else {
      tiles.push({ k: '物理端口', ic: 'cable', v: '—', unit: '', d: '宿主未提供网口字段', click: null });
    }

    var rx = bpsParts(s.rxSum), tx = bpsParts(s.txSum);
    var rateNote = '各终端速率合计';
    if (m.wanTraffic) rateNote = '各终端速率合计 · 出口另计';
    var rateTile = h('div', { class: 'kpi' },
      h('div', { class: 'k' }, icon('activity'), '终端实时速率'),
      h('div', { class: 'v col' },
        h('span', { class: 'dn' }, '↓ ' + rx[0], rx[1] ? h('small', { text: rx[1] }) : null),
        h('span', { class: 'up' }, '↑ ' + tx[0], tx[1] ? h('small', { text: tx[1] }) : null)
      ),
      h('div', { class: 'd', text: rateNote })
    );

    tiles.forEach(function (t) {
      var kids = [
        h('div', { class: 'k' }, icon(t.ic), t.k),
        h('div', { class: 'v' }, t.v, t.unit ? h('small', { text: t.unit }) : null),
        h('div', { class: 'd', text: t.d })
      ];
      wrap.appendChild(t.click ? h('button', { type: 'button', class: 'kpi', title: '点击筛选', onClick: t.click }, kids) : h('div', { class: 'kpi' }, kids));
    });
    wrap.appendChild(rateTile);
  }

  function renderFilters() {
    var wrap = $('#filters'); clear(wrap);
    var m = state.model; if (!m) return;
    var s = m.stats;
    var defs = [
      ['all', '全部', s.total], ['online', '在线', s.online], ['offline', '离线', s.offline],
      ['wired', '有线', s.wired], ['wifi', '无线', s.wifi]
    ];
    defs.forEach(function (d) {
      wrap.appendChild(h('button', {
        type: 'button', class: 'chip', 'aria-pressed': state.filter === d[0] ? 'true' : 'false', 'data-filter': d[0],
        onClick: function () { setFilter(d[0]); }
      }, d[1], h('span', { class: 'n', text: String(d[2]) })));
    });
  }
  function setFilter(f) {
    state.filter = f || 'all';
    $$('#filters .chip').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-filter') === state.filter ? 'true' : 'false'); });
    if (state.view === 'topo') { renderScene(); } else { renderList(); }
  }
  function setView(v) {
    state.view = v === 'list' ? 'list' : 'topo';
    try { localStorage.setItem(PREF_KEY, state.view); } catch (e) {}
    $$('#viewSeg button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-view') === state.view ? 'true' : 'false'); });
    var board = $('#board');
    board.setAttribute('data-view', state.view);
    $('#stage').hidden = state.view !== 'topo';
    $('#listwrap').hidden = state.view !== 'list';
    if (state.view === 'topo') { renderScene(); }
    else { renderList(); }
    renderFoot();
    syncSelectionUI();
    applyHighlight();
  }

  /* ============================================================
   * 渲染：拓扑画布
   * ============================================================ */
  function accessTextFor(d, m) {
    if (!d) return '';
    var c = connType(d);
    if (d.mesh_parent || d.mesh_parent_mac) {
      var p = m ? m.meshByRef(d.mesh_parent, d.mesh_parent_mac) : null;
      var pn = p ? (p.alias || p.name) : (d.mesh_parent || '副路由');
      if (c === 'wired') return '有线 ' + (portTextFor(d, m) || 'LAN') + ' · 经 ' + pn;
      return 'Wi-Fi ' + (bandShort(normBand(d.wifi_band)) || '') + ' · 经 ' + pn;
    }
    if (c === 'wired') return '有线 ' + (portTextFor(d, m) || 'LAN') + ' · 主路由';
    if (c === 'wifi') return 'Wi-Fi ' + (bandShort(normBand(d.wifi_band)) || '') + ' · 主路由';
    return '接入方式未知';
  }

  function leafMetaShort(d) {
    if (!isOnline(d)) return '离线';
    if (isPausedNow(d)) return '已暂停';
    var rx = devRx(d), tx = devTx(d);
    if (rx + tx > 0) return '↓ ' + fmtBps(rx) + ' ↑ ' + fmtBps(tx);
    if (connType(d) === 'wifi') return fmtSignal(d.signal_dbm) || 'Wi-Fi';
    if (connType(d) === 'wired') return (portTextFor(d, state.model) || '有线') + ' · 空闲';
    return '空闲';
  }

  function buildLeaf(d) {
    var online = isOnline(d), paused = isPausedNow(d);
    var rx = devRx(d), tx = devTx(d);
    var busy = online && !paused && (rx + tx) > 0;
    var small = h('small');
    if (!online) {
      var seen = fmtSeenShort(d.last_seen);
      small.textContent = '离线' + (seen ? ' · ' + seen : '');
    } else if (paused) {
      small.textContent = '已暂停上网';
    } else if (busy) {
      small.appendChild(h('span', { class: 'dn', text: '↓ ' + fmtBps(rx) }));
      small.appendChild(document.createTextNode(' · '));
      small.appendChild(h('span', { class: 'up', text: '↑ ' + fmtBps(tx) }));
    } else if (connType(d) === 'wifi') {
      small.textContent = fmtSignal(d.signal_dbm) || 'Wi-Fi';
    } else if (connType(d) === 'wired') {
      small.textContent = portTextFor(d, state.model) || '有线';
    } else {
      small.textContent = '空闲';
    }
    var cls = ['leaf'];
    if (!online) cls.push('off'); else if (paused) cls.push('paused');
    if (busy) cls.push('busy');
    return h('button', {
      type: 'button', class: cls.join(' '), 'data-sel': 'dev:' + d.mac, 'data-mac': d.mac,
      title: devName(d) + ' · ' + accessTextFor(d, state.model),
      onClick: function () { select('dev:' + d.mac); }
    },
      h('i', { class: 'dot' }),
      h('span', { class: 'lt' }, h('b', { text: devName(d) }), small),
      paused ? h('span', { class: 'badge amber', text: '暂停' }) : null
    );
  }

  function buildRow(row, leaves) {
    var el = h('div', { class: 'frow', 'data-row': row.id });
    if (row.kind === 'mesh' && row.backhaul === 'wireless') el.setAttribute('data-wireless', '1');
    var side;
    if (row.kind === 'mesh') {
      side = row.online
        ? h('span', { class: 'side' }, h('span', { class: 'cnt', text: row.leaves.length + ' 台' }), icon('chevron-right'))
        : h('span', { class: 'side' }, h('span', { class: 'badge amber', text: '离线' }));
    } else {
      side = h('span', { class: 'side' }, icon('chevron-right'));
    }
    var acc = h('button', {
      type: 'button', class: 'node access k-' + row.kind + (row.online === false ? ' offline' : ''), 'data-sel': row.id,
      title: row.title + ' · ' + row.sub, onClick: function () { select(row.id); }
    },
      h('span', { class: 'glyph' }, icon(row.glyph)),
      h('span', { class: 'nt' }, h('b', { text: row.title }), h('small', { text: row.sub })),
      side
    );
    el.appendChild(acc);
    var box = h('div', { class: 'leaves' });
    if (leaves.length) leaves.forEach(function (d) { box.appendChild(buildLeaf(d)); });
    else box.appendChild(h('span', { class: 'row-empty', text: row.kind === 'mesh' && !row.online ? '子路由离线，暂无挂载终端' : '暂无匹配终端' }));
    el.appendChild(box);
    return el;
  }

  function renderScene() {
    var m = state.model;
    var flow = $('#flow'), emptyEl = $('#stageEmpty');
    clear(flow); clear($('#edges'));
    if (!m) return;
    if (!m.devices.length) {
      emptyEl.hidden = false;
      emptyEl.textContent = '暂无设备数据：宿主未返回设备列表，或当前还没有设备接入。';
      $('#stageHint').hidden = true;
      return;
    }
    emptyEl.hidden = true;
    if (!$('#stage').hidden) $('#stageHint').hidden = isNarrow();

    var net = m.net;
    var wt = m.wanTraffic;
    flow.appendChild(h('button', {
      type: 'button', class: 'node wan', 'data-sel': 'wan', title: '查看 WAN 出口信息', onClick: function () { select('wan'); }
    },
      h('span', { class: 'glyph' }, icon('globe')),
      h('span', { class: 'nt' },
        h('b', { text: '互联网' }),
        h('small', { text: (m.wan && m.wan.sub) || '未识别 WAN 接口' }),
        wt ? h('span', { class: 'wrate' },
          h('span', { class: 'dn', text: '↓ ' + fmtSpeed(wt.rx_bps, state.speedUnit) }),
          h('span', { class: 'up', text: '↑ ' + fmtSpeed(wt.tx_bps, state.speedUnit) })
        ) : null
      )
    ));

    var main = h('div', { class: 'flow-main' });
    main.appendChild(h('button', {
      type: 'button', class: 'node root', 'data-sel': 'root', title: '查看主路由信息', onClick: function () { select('root'); }
    },
      h('span', { class: 'glyph' }, icon('router')),
      h('span', { class: 'nt' },
        h('b', { text: net.model || '主路由' }),
        h('small', { text: '主路由 · ' + (net.lan_ip || net.lan_cidr || '—') })
      )
    ));

    var branches = h('div', { class: 'branches' });
    var visible = 0;
    m.rows.forEach(function (row) {
      var st = rowState(row, state.filter);
      if (!st.show) return;
      visible++;
      branches.appendChild(buildRow(row, st.leaves));
    });
    if (!visible) branches.appendChild(h('div', { class: 'row-empty', text: '当前筛选条件下没有匹配的接入节点' }));
    main.appendChild(branches);
    flow.appendChild(main);

    applyQueryToScene();
    requestAnimationFrame(function () { fitStage(); clampPan(); drawEdges(); applyHighlight(); syncSelectionUI(); });
  }

  function applyQueryToScene() {
    var m = state.model, q = state.query;
    var scene = $('#scene');
    if (!scene || !m) return;
    var anyMatch = false;
    $$('.frow', scene).forEach(function (rowEl) {
      var rowMatch = false;
      $$('.leaf', rowEl).forEach(function (leafEl) {
        var mac = leafEl.getAttribute('data-mac');
        var d = m.byMac[mac];
        var hit = !q || (d && devMatchesQuery(d, q));
        leafEl.classList.toggle('dim', !!q && !hit);
        if (hit) rowMatch = true;
      });
      var accEl = $('.node.access', rowEl);
      var accHit = !q;
      if (q && accEl) {
        var row = findMeshRow(accEl.getAttribute('data-sel'));
        var txt = [accEl.textContent || '', row && row.node ? [row.node.ip, row.node.mac, row.node.model].join(' ') : ''].join(' ').toLowerCase();
        accHit = txt.indexOf(q) >= 0;
      }
      var show = rowMatch || accHit;
      if (show) anyMatch = true;
      if (accEl) accEl.classList.toggle('dim', !!q && !show);
      rowEl.classList.toggle('q-hit', !!q && show);
      // 叶子在查询不命中时仍保留（仅淡化），但整行都不命中时淡化行
      if (q && !show) rowEl.classList.add('row-dim'); else rowEl.classList.remove('row-dim');
    });
    var root = $('.node.root', scene), wan = $('.node.wan', scene);
    if (q) {
      var rootHit = anyMatch || (m.net.model && String(m.net.model).toLowerCase().indexOf(q) >= 0) || String(m.net.lan_ip || '').indexOf(q) >= 0;
      if (root) root.classList.toggle('dim', !rootHit);
      if (wan) wan.classList.toggle('dim', !anyMatch);
    } else {
      if (root) root.classList.remove('dim');
      if (wan) wan.classList.remove('dim');
      $$('.frow', scene).forEach(function (rowEl) { rowEl.classList.remove('row-dim'); });
    }
  }

  function fitStage() {
    if (state.view !== 'topo' || isNarrow()) return;
    var stage = $('#stage'), scene = $('#scene');
    if (!stage || !scene || stage.hidden) return;
    var need = scene.offsetHeight + 2;
    var hpx = Math.max(520, Math.min(860, need));
    stage.style.height = hpx + 'px';
  }

  function drawEdges() {
    var svg = $('#edges'), scene = $('#scene');
    if (!svg || !scene) return;
    clear(svg);
    if (!state.model || state.view !== 'topo' || isNarrow()) return;
    var k = state.zoom || 1;
    var sr = scene.getBoundingClientRect();
    var W = scene.clientWidth, H = scene.clientHeight;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    function rel(el) {
      var r = el.getBoundingClientRect();
      return { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
    }
    var wan = $('.node.wan', scene), root = $('.node.root', scene);
    if (!wan || !root) return;
    var segs = [];
    function seg(x1, y1, x2, y2, flow, from, to, wireless) {
      segs.push({ x1: x1, y1: y1, x2: x2, y2: y2, flow: !!flow, from: from || '', to: to || '', wireless: !!wireless });
    }
    function r1(n) { return Math.round(n * 10) / 10; }
    var wr = rel(wan), rr = rel(root);
    // 互联网 → 主路由
    seg(wr.x + wr.w + 1, wr.y + wr.h / 2, rr.x - 2, rr.y + rr.h / 2, true, 'wan', 'root');
    var rootOutX = rr.x + rr.w + 1, rootMidY = rr.y + rr.h / 2;
    var bus1 = rr.x + rr.w + 24;
    var accYs = [];
    $$('.frow', scene).forEach(function (rowEl) {
      var accEl = $('.node.access', rowEl);
      if (!accEl) return;
      var ar = rel(accEl), ay = ar.y + ar.h / 2;
      accYs.push(ay);
      var accId = accEl.getAttribute('data-sel');
      var wireless = rowEl.getAttribute('data-wireless') === '1';
      var busyRow = !!rowEl.querySelector('.leaf.busy');
      seg(bus1, ay, ar.x - 2, ay, busyRow, 'root', accId, wireless);
      var leafEls = $$('.leaf', rowEl);
      if (!leafEls.length) return;
      var bus2 = ar.x + ar.w + 15;
      seg(ar.x + ar.w + 1, ay, bus2, ay, busyRow, accId, accId);
      var ys = [];
      leafEls.forEach(function (l) {
        var lr = rel(l), ly = lr.y + lr.h / 2;
        ys.push(ly);
        seg(bus2, ly, lr.x - 2, ly, l.classList.contains('busy'), accId, l.getAttribute('data-sel'));
      });
      var ymin = Math.min.apply(null, [ay].concat(ys));
      var ymax = Math.max.apply(null, [ay].concat(ys));
      if (ymax - ymin > 1) seg(bus2, ymin, bus2, ymax, busyRow, accId, accId);
    });
    if (accYs.length) {
      seg(rootOutX, rootMidY, bus1, rootMidY, true, 'root', 'root');
      var ymin2 = Math.min.apply(null, [rootMidY].concat(accYs));
      var ymax2 = Math.max.apply(null, [rootMidY].concat(accYs));
      if (ymax2 - ymin2 > 1) seg(bus1, ymin2, bus1, ymax2, false, 'root', 'root');
    }
    segs.forEach(function (s) {
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', 'M' + r1(s.x1) + ',' + r1(s.y1) + ' L' + r1(s.x2) + ',' + r1(s.y2));
      var cls = [];
      if (s.wireless) cls.push('wireless');
      if (s.flow) cls.push('flow');
      if (cls.length) p.setAttribute('class', cls.join(' '));
      p.setAttribute('data-from', s.from);
      p.setAttribute('data-to', s.to);
      svg.appendChild(p);
    });
  }

  function renderFoot() {
    var foot = $('#foot'); clear(foot);
    var m = state.model;
    if (!m) return;
    if (state.view === 'topo' && !isNarrow()) {
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'dot g' }), '在线'));
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'dot a' }), '已暂停'));
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'dot m' }), '离线（虚线框）'));
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'ln' }), '实线 = 有线'));
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'ln dash' }), '虚线 = 无线回程'));
      foot.appendChild(h('span', { class: 'lg' }, h('i', { class: 'ln flow' }), '流动虚线 = 当前有流量'));
      foot.appendChild(h('span', { class: 'sp' }));
      foot.appendChild(h('span', { text: '只读视图 · 数据来自 host_api' }));
    } else {
      foot.appendChild(h('span', { text: '共 ' + m.stats.total + ' 台设备 · 在线 ' + m.stats.online + ' · 离线 ' + m.stats.offline }));
      foot.appendChild(h('span', { class: 'sp' }));
      foot.appendChild(h('span', { text: state.view === 'topo' ? '点击卡片查看详情' : '点击设备行查看详情' }));
    }
  }

  /* ============================================================
   * 变焦 / 平移（逐帧弹簧 + 动量投射 + 橡胶边界）
   * ============================================================ */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function panBounds(k) {
    var stage = $('#stage'), scene = $('#scene');
    var sw = stage.clientWidth, sh = stage.clientHeight;
    // 抽屉展开时右侧被浮层占用：把可视宽度收窄，画布仍可向左平移把最右侧节点带到浮层左边
    var inset = (state.drawerOpen && !isNarrow()) ? 392 : 0;
    var vw = Math.max(240, sw - inset);
    var cw = scene.offsetWidth * k, ch = scene.offsetHeight * k;
    var minX, maxX, minY, maxY;
    if (cw <= vw) { minX = maxX = (vw - cw) / 2; } else { minX = vw - cw; maxX = 0; }
    if (ch <= sh + 1) { minY = maxY = 0; } else { minY = sh - ch; maxY = 0; }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }
  // 抽屉收起后，若视图还停在“为浮层让位”的偏移上，弹簧回正
  function settlePanToBounds() {
    if (state.view !== 'topo' || isNarrow()) return;
    var b = panBounds(state.zoom);
    var tx = clamp(state.tx, b.minX, b.maxX), ty = clamp(state.ty, b.minY, b.maxY);
    if (Math.abs(tx - state.tx) < .5 && Math.abs(ty - state.ty) < .5) return;
    if (reducedMotion()) { state.tx = tx; state.ty = ty; applyTransform(); drawEdges(); applyHighlight(); return; }
    springTo('panX', { from: state.tx, to: tx, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (x) { state.tx = x; applyTransform(); } });
    springTo('panY', { from: state.ty, to: ty, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (y) { state.ty = y; applyTransform(); },
      done: function () { drawEdges(); applyHighlight(); } });
  }
  function softClamp(v, min, max, dim) {
    if (v < min) return min - rubberBand(min - v, dim);
    if (v > max) return max + rubberBand(v - max, dim);
    return v;
  }
  function applyTransform() {
    var scene = $('#scene');
    if (!scene) return;
    if (isNarrow()) { scene.style.transform = ''; }
    else scene.style.transform = 'translate3d(' + state.tx.toFixed(2) + 'px,' + state.ty.toFixed(2) + 'px,0) scale(' + state.zoom.toFixed(4) + ')';
    var pct = $('#zoomPct'); if (pct) pct.textContent = Math.round(state.zoom * 100) + '%';
  }
  function clampPan() {
    var b = panBounds(state.zoom);
    state.tx = clamp(state.tx, b.minX, b.maxX);
    state.ty = clamp(state.ty, b.minY, b.maxY);
    applyTransform();
  }
  // 滚轮：直接操纵、即时响应（可随时被下一帧输入接管）
  function zoomAt(mx, my, factor) {
    cancelSpring('zoom'); cancelSpring('panX'); cancelSpring('panY');
    var k0 = state.zoom;
    var k1 = clamp(k0 * factor, .6, 2.2);
    if (k1 === k0) return;
    state.tx = mx - (mx - state.tx) * (k1 / k0);
    state.ty = my - (my - state.ty) * (k1 / k0);
    state.zoom = k1;
    clampPan();
    drawEdges();
    applyHighlight();
  }
  // 按钮缩放：以视口中心为锚点的弹簧动画（中途可被滚轮 / 拖拽打断）
  function animateZoom(factor) {
    var stage = $('#stage');
    var mx = stage.clientWidth / 2, my = stage.clientHeight / 2;
    var k0 = state.zoom, k1 = clamp(k0 * factor, .6, 2.2);
    if (k1 === k0) return;
    if (reducedMotion()) { zoomAt(mx, my, k1 / k0); return; }
    cancelSpring('zoom');
    var ax = (mx - state.tx) / k0, ay = (my - state.ty) / k0;
    springTo('zoom', { from: k0, to: k1, damping: SPRING.settle.damping, response: SPRING.settle.response,
      eps: .0003, veps: .006,
      update: function (k) {
        state.zoom = k;
        state.tx = mx - ax * k; state.ty = my - ay * k;
        var b = panBounds(k);
        state.tx = clamp(state.tx, b.minX, b.maxX);
        state.ty = clamp(state.ty, b.minY, b.maxY);
        applyTransform();
      },
      done: function () { drawEdges(); applyHighlight(); }
    });
  }
  function resetView() {
    cancelSpring('zoom'); cancelSpring('panX'); cancelSpring('panY');
    if (reducedMotion()) { state.zoom = 1; state.tx = 0; state.ty = 0; applyTransform(); drawEdges(); applyHighlight(); return; }
    springTo('zoom', { from: state.zoom, to: 1, damping: SPRING.settle.damping, response: SPRING.settle.response,
      eps: .0003, veps: .006,
      update: function (k) { state.zoom = k; applyTransform(); },
      done: function () { state.zoom = 1; applyTransform(); drawEdges(); applyHighlight(); }
    });
    springTo('panX', { from: state.tx, to: 0, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (x) { state.tx = x; applyTransform(); } });
    springTo('panY', { from: state.ty, to: 0, damping: SPRING.settle.damping, response: SPRING.settle.response,
      update: function (y) { state.ty = y; applyTransform(); } });
  }

  function bindStage() {
    var stage = $('#stage');
    var drag = null, vel = makeVelocity(), lastMoveAt = 0;
    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || isNarrow() || state.view !== 'topo') return;
      if (e.target.closest && e.target.closest('button')) return;
      e.preventDefault();   // 阻止拖动画布时触发文本选择 / 原生拖拽（否则浏览器会发 pointercancel 打断手势）
      // 中途打断：从屏幕上的实时位置接管，而不是等上一次惯性结束
      cancelSpring('panX'); cancelSpring('panY'); cancelSpring('zoom');
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: state.tx, ty: state.ty, moved: false };
      beginGesture();
      vel.reset(); vel.push(e.clientX, e.clientY, performance.now());
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      stage.classList.add('panning');
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      var b = panBounds(state.zoom);
      state.tx = softClamp(drag.tx + dx, b.minX, b.maxX, stage.clientWidth);
      state.ty = softClamp(drag.ty + dy, b.minY, b.maxY, stage.clientHeight);
      applyTransform();
      vel.push(e.clientX, e.clientY, performance.now());
    });
    function endDrag(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      var d = drag, moved = d.moved;
      drag = null;
      stage.classList.remove('panning');
      try { stage.releasePointerCapture(e.pointerId); } catch (err) {}
      endGesture();
      if (!moved) return;
      lastMoveAt = performance.now();
      var v = vel.v();
      var b = panBounds(state.zoom);
      var over = state.tx < b.minX - .5 || state.tx > b.maxX + .5 || state.ty < b.minY - .5 || state.ty > b.maxY + .5;
      if (reducedMotion()) { clampPan(); drawEdges(); applyHighlight(); return; }
      var txTo, tyTo, damp, resp, vx, vy;
      if (over) {
        // 越界：先松手回弹（橡胶 → 弹簧落位，不反弹）
        txTo = clamp(state.tx, b.minX, b.maxX); tyTo = clamp(state.ty, b.minY, b.maxY);
        damp = 1.0; resp = .32; vx = 0; vy = 0;
      } else {
        // 动量投射：按释放速度投影终点，再夹在可视范围内
        txTo = clamp(state.tx + projectMomentum(v.x, .99), b.minX, b.maxX);
        tyTo = clamp(state.ty + projectMomentum(v.y, .99), b.minY, b.maxY);
        damp = SPRING.momentum.damping; resp = SPRING.momentum.response; vx = v.x; vy = v.y;
      }
      springTo('panX', { from: state.tx, to: txTo, velocity: vx, damping: damp, response: resp,
        update: function (x) { state.tx = x; applyTransform(); } });
      springTo('panY', { from: state.ty, to: tyTo, velocity: vy, damping: damp, response: resp,
        update: function (y) { state.ty = y; applyTransform(); },
        done: function () { drawEdges(); applyHighlight(); } });
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', function (e) {
      if (isNarrow() || state.view !== 'topo') return;
      e.preventDefault();
      var rect = stage.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });
    stage.addEventListener('click', function (e) {
      if (performance.now() - lastMoveAt < 260) return;   // 拖拽结束后的那次 click 不当作“点空白”
      if (e.target.closest && e.target.closest('button')) return;
      if (state.sel) select(null);
      var pop = $('#legendPop'); if (pop) pop.hidden = true;
    });
  }

  /* ============================================================
   * 渲染：列表视图
   * ============================================================ */
  function meshAccessText(d, m) {
    if (!d.is_mesh_node) return '';
    for (var i = 0; i < m.meshNodes.length; i++) {
      var n = m.meshNodes[i];
      if (n._device !== d) continue;
      var bh = String(n.backhaul || '').toLowerCase();
      if (bh === 'wired') return '副路由 · 有线回程' + (n.port_label ? ' ' + n.port_label : '');
      if (bh === 'wireless') return '副路由 · 无线回程' + (n.band ? ' ' + n.band : '');
      return '副路由 · 回程未知';
    }
    return '副路由';
  }
  function selIdForDevice(d, m) {
    if (d.is_mesh_node) {
      for (var i = 0; i < m.meshNodes.length; i++) if (m.meshNodes[i]._device === d) return m.meshNodes[i]._key;
    }
    return 'dev:' + d.mac;
  }
  function renderList() {
    var wrap = $('#listwrap'); clear(wrap);
    var m = state.model; if (!m) return;
    var q = state.query;
    var list = m.devices.filter(function (d) { return deviceMatchesFilter(d, state.filter) && devMatchesQuery(d, q); });
    list.sort(function (a, b) {
      var ao = isOnline(a) ? 0 : 1, bo = isOnline(b) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      var ar = devRx(a) + devTx(a), br = devRx(b) + devTx(b);
      if (br !== ar) return br - ar;
      return devName(a).localeCompare(devName(b), 'zh-CN');
    });
    if (!list.length) {
      wrap.appendChild(h('div', { class: 'empty', text: q ? '没有匹配「' + q + '」的设备' : '当前筛选条件下没有设备' }));
      return;
    }
    var rows = [];
    list.forEach(function (d) {
      var online = isOnline(d), paused = isPausedNow(d);
      var rx = devRx(d), tx = devTx(d);
      var sid = selIdForDevice(d, m);
      var stateCls = 'lstate' + (!online ? ' off' : (paused ? ' paused' : ''));
      var stateText = !online ? '离线' : (paused ? '已暂停' : '在线');
      rows.push(h('tr', {
        class: 'lrow', 'data-sel': sid, title: '点击查看详情', onClick: function () { select(sid); }
      },
        h('td', null, h('div', { class: 'ldev' },
          h('span', { class: 'glyph' }, icon(iconKeyFor(d))),
          h('span', { style: { minWidth: '0' } }, h('b', { text: devName(d) }), h('small', { text: [d.ip, String(d.mac || '').toUpperCase()].filter(Boolean).join(' · ') }))
        )),
        h('td', null, h('span', { class: stateCls }, h('i', { class: 'dot' }), stateText)),
        h('td', null, h('span', { class: 'lnum', text: meshAccessText(d, m) || accessTextFor(d, m) })),
        h('td', null, (rx + tx > 0)
          ? h('div', { class: 'lrate' }, h('span', { class: 'dn', text: '↓ ' + fmtBps(rx) }), h('span', { class: 'up', text: '↑ ' + fmtBps(tx) }))
          : h('span', { class: 'lnum', style: { color: 'var(--muted)' }, text: '空闲' })),
        h('td', null, h('span', { class: 'lnum', text: connType(d) === 'wifi' ? (fmtSignal(d.signal_dbm) || '—') : '—' })),
        h('td', null, h('span', { class: 'lnum', text: d.conn_count != null ? String(d.conn_count) : '—' }))
      ));
    });
    wrap.appendChild(h('table', { class: 'ltable' },
      h('thead', null, h('tr', null,
        h('th', { text: '设备' }), h('th', { text: '状态' }), h('th', { text: '接入方式' }), h('th', { text: '实时速率' }), h('th', { text: '信号' }), h('th', { text: '连接数' })
      )),
      h('tbody', null, rows)
    ));
  }

  /* ============================================================
   * 渲染：详情抽屉
   * ============================================================ */
  function facts(rows) {
    var wrap = h('div');
    rows.forEach(function (r) {
      if (!r) return;
      var val = (typeof r[1] === 'string' || typeof r[1] === 'number') ? h('span', { class: 'v' + (r[2] ? ' ' + r[2] : ''), text: String(r[1]) }) : h('span', { class: 'v' + (r[2] ? ' ' + r[2] : '') }, r[1]);
      wrap.appendChild(h('div', { class: 'fact' }, h('span', { class: 'k', text: r[0] }), val));
    });
    return wrap;
  }
  function dsec(title, iconName, kids) {
    return h('div', { class: 'dsec' }, h('h4', null, iconName ? icon(iconName) : null, title), kids);
  }
  function spdBox(cls, icName, label, v) {
    var p = bpsParts(v);
    return h('div', { class: 'sp ' + cls }, h('span', null, icon(icName), label), h('b', null, p[0], p[1] ? h('small', { text: p[1] }) : null));
  }
  function speedBlock(d) {
    return h('div', { class: 'spd' }, spdBox('dn', 'arrow-down', '下载', devRx(d)), spdBox('up', 'arrow-up', '上传', devTx(d)));
  }
  function copyBtn(label, value) {
    return h('button', { type: 'button', class: 'btn ghost', title: value, onClick: function () { copyText(value); } }, icon('copy'), label);
  }
  function miniList(list) {
    var wrap = h('div', { class: 'mini-list' });
    list.forEach(function (d) {
      wrap.appendChild(h('button', {
        type: 'button', class: 'mini' + (isOnline(d) ? '' : ' off'), onClick: function () { select('dev:' + d.mac); }
      },
        h('i', { class: 'dot' }),
        h('span', { class: 'nm', text: devName(d) }),
        h('span', { class: 'rt', text: leafMetaShort(d) }),
        h('span', { class: 'chev' }, icon('chevron-right'))
      ));
    });
    return wrap;
  }
  function deviceTags(d) {
    var tags = [];
    if (d.role && ROLE_LABEL[d.role]) tags.push(h('span', { class: 'badge', text: ROLE_LABEL[d.role] }));
    if (d.smart_home) tags.push(h('span', { class: 'badge violet', text: '智能家居' }));
    if (d.uu_coexist) tags.push(h('span', { class: 'badge blue', text: '网易 UU 共存' }));
    if (d.ignore_high_upload) tags.push(h('span', { class: 'badge muted', text: '已忽略高上传提示' }));
    if (isPausedNow(d)) tags.push(h('span', { class: 'badge amber', text: '已暂停上网' }));
    if (d.adblock_bypass) tags.push(h('span', { class: 'badge teal', text: '跳过域名过滤' }));
    return tags;
  }

  function buildDeviceBody(body, d, m) {
    var online = isOnline(d), paused = isPausedNow(d);
    if (online) body.appendChild(speedBlock(d));
    if (paused) body.appendChild(h('div', { class: 'hint amber', text: '已暂停上网' + (d.pause_until ? ' · 预计 ' + fmtClock(d.pause_until) + ' 恢复' : '') }));
    if (!online) body.appendChild(h('div', { class: 'hint', text: '设备当前离线' + (d.last_seen ? '，最近在线时间：' + fmtSeenAbs(d.last_seen) : '') + '。' }));

    var c = connType(d), band = normBand(d.wifi_band);
    var connFacts = [['接入方式', accessTextFor(d, m)]];
    if (d.ip) connFacts.push(['IP 地址', d.ip, 'mono']);
    connFacts.push(['MAC 地址', String(d.mac || '').toUpperCase(), 'mono']);
    if (c === 'wifi') {
      if (fmtSignal(d.signal_dbm)) connFacts.push(['信号强度', fmtSignal(d.signal_dbm)]);
      if (d.link_mbps) connFacts.push(['协商速率', fmtLinkMbps(d.link_mbps)]);
      if (d.wifi_mode) connFacts.push(['Wi-Fi 模式', d.wifi_mode]);
    }
    if (c === 'wired') {
      var ptext = portTextFor(d, m);
      if (ptext) connFacts.push(['接入端口', ptext]);
      if (d.link_mbps) connFacts.push(['协商速率', fmtLinkMbps(d.link_mbps)]);
    }
    if (d.interface) connFacts.push(['接口', d.interface]);
    if (d.conn_count != null) connFacts.push(['连接数', d.conn_count + ' 条']);
    if (online && d.uptime_seconds) connFacts.push(['在线时长', fmtDur(d.uptime_seconds)]);
    if (!online && d.last_seen) connFacts.push(['最近在线', fmtSeenAbs(d.last_seen)]);
    connFacts.push(['速率来源', rateSourceLabel(d.rate_source)]);
    body.appendChild(dsec('接入与身份', 'network', facts(connFacts)));

    // 终端流量账本（zte.host.traffic_devices）：今日 / 近 7 天；底座未提供该终端条目时整段不出现
    var mt = m.memTraffic ? m.memTraffic(d.mac) : null;
    if (mt && ((mt.today && mt.today.total != null) || (mt.week && mt.week.total != null))) {
      var tf = [];
      if (mt.today) tf.push(['今日下载', fmtBytes(mt.today.rx)], ['今日上传', fmtBytes(mt.today.tx)]);
      if (mt.week) tf.push(['近 7 天合计', fmtBytes(mt.week.total)]);
      var range = m.deviceTraffic && m.deviceTraffic.week_since && m.deviceTraffic.week_until
        ? m.deviceTraffic.week_since + ' 至 ' + m.deviceTraffic.week_until : '';
      var tsec = dsec('流量 · 今日 / 7 天', 'activity', facts(tf));
      if (range) tsec.appendChild(h('div', { class: 'dnote', text: '统计区间 ' + range + '（宿主流量账本，1024 进制）。' }));
      body.appendChild(tsec);
    }

    var metaFacts = [];
    if (d.hostname && d.hostname !== devName(d)) metaFacts.push(['主机名', d.hostname]);
    if (d.vendor) metaFacts.push(['厂商', d.vendor]);
    if (d.stock_alias && d.stock_alias !== devName(d)) metaFacts.push(['原厂备注', d.stock_alias]);
    var tags = deviceTags(d);
    if (tags.length) metaFacts.push(['标签与策略', h('span', { class: 'tags', style: { justifyContent: 'flex-end' } }, tags)]);
    if (metaFacts.length) body.appendChild(dsec('备注与策略', 'tag', facts(metaFacts)));

    var acts = [];
    if (d.ip) acts.push(copyBtn('复制 IP', d.ip));
    acts.push(copyBtn('复制 MAC', String(d.mac || '').toUpperCase()));
    if (acts.length) body.appendChild(h('div', { class: 'act-row' }, acts));
  }

  function buildMeshBody(body, row, m) {
    var n = row.node || {};
    var bh = String(n.backhaul || row.backhaul || '').toLowerCase();
    var f = [['角色', 'Mesh 子路由']];
    if (n.model || n.stock_name) f.push(['型号', n.model || n.stock_name]);
    if (bh === 'wired') {
      f.push(['回程方式', '有线回程']);
      if (n.port_label) f.push(['上级端口', String(n.port_label)]);
      if (n.interface) f.push(['接口', n.interface]);
      if (n.link_mbps) f.push(['链路速率', fmtLinkMbps(n.link_mbps)]);
    } else if (bh === 'wireless') {
      f.push(['回程方式', '无线回程' + (n.band ? ' · ' + n.band : '')]);
      if (n.rssi_dbm) f.push(['回程信号', fmtSignal(n.rssi_dbm)]);
      if (n.link_mbps) f.push(['链路速率', fmtLinkMbps(n.link_mbps)]);
    } else f.push(['回程方式', '未知']);
    if (n.ip) f.push(['IP 地址', n.ip, 'mono']);
    if (n.mac) f.push(['MAC 地址', String(n.mac).toUpperCase(), 'mono']);
    if (n.parent_name) f.push(['上级节点', n.parent_name]);
    if (n.hops) f.push(['跳数', n.hops + ' 跳']);
    if (n.client_count != null) f.push(['挂载终端', n.client_count + ' 台']);
    if (n.uptime_seconds) f.push(['在线时长', fmtDur(n.uptime_seconds)]);
    if (n.stock_name) f.push(['原厂名称', n.stock_name]);
    body.appendChild(dsec('节点信息', 'router', facts(f)));

    var clients = row.leaves || [];
    body.appendChild(dsec('挂载终端 · ' + clients.length + ' 台', 'monitor-smartphone',
      clients.length ? miniList(clients) : h('div', { class: 'dnote', text: row.online ? '当前没有设备挂在该子路由下。' : '子路由离线，终端信息可能不完整。' })));

    if (row.device) {
      var d = row.device;
      body.appendChild(dsec('宿主机统计', 'activity', facts([
        ['实时速率', '↓ ' + fmtBps(devRx(d)) + ' · ↑ ' + fmtBps(devTx(d))],
        ['连接数', (d.conn_count != null ? d.conn_count : 0) + ' 条']
      ])));
    }
    var acts = [];
    if (n.ip) acts.push(copyBtn('复制 IP', n.ip));
    if (n.mac) acts.push(copyBtn('复制 MAC', String(n.mac).toUpperCase()));
    if (acts.length) body.appendChild(h('div', { class: 'act-row' }, acts));
  }

  function buildBandBody(body, row, m) {
    var radio = row.radio;
    var f = [];
    if (radio) {
      if (radio.iface) f.push(['射频接口', radio.iface]);
      if (radio.band) f.push(['频段', radio.band]);
      if (radio.channel) f.push(['信道', String(radio.channel)]);
      if (radio.width_mhz) f.push(['频宽', radio.width_mhz + ' MHz']);
      if (radio.tx_power_dbm) f.push(['发射功率', radio.tx_power_dbm + ' dBm']);
      if (radio.client_count != null) f.push(['主机计数终端', radio.client_count + ' 台']);
      if (radio.mlo) f.push(['MLO', '支持']);
    }
    if (f.length) body.appendChild(dsec('射频信息', 'wifi', facts(f)));
    else body.appendChild(h('div', { class: 'hint', text: '宿主未返回该频段的射频信息（/v1/network radios），仅展示已关联终端。' }));
    var leaves = row.leaves || [];
    body.appendChild(dsec('关联终端 · ' + leaves.length + ' 台', 'monitor-smartphone',
      leaves.length ? miniList(leaves) : h('div', { class: 'dnote', text: '当前没有终端关联在该频段。' })));
  }

  function buildWiredBody(body, row, m) {
    var leaves = row.leaves || [];
    var lanPorts = m.ports.filter(function (p) { return p.role === 'lan'; });
    if (lanPorts.length) {
      var portRows = lanPorts.map(function (p) {
        var devs = portDevices(p, m);
        return [p.port_summary || p.name, (p.link_up ? '已连接' : '未连接') + ' · ' + fmtLinkMbps(p.max_speed_mbps) + (devs.length ? ' · ' + portDevSub(devs) : '')];
      });
      body.appendChild(dsec('LAN 端口', 'ethernet-port', facts(portRows)));
    }
    body.appendChild(dsec('有线终端 · ' + leaves.length + ' 台', 'cable',
      leaves.length ? miniList(leaves) : h('div', { class: 'dnote', text: '当前没有有线终端。' })));
  }

  function buildRootBody(body, m) {
    var net = m.net;
    body.appendChild(dsec('主路由', 'router', facts([
      ['型号', net.model || '—'],
      ['角色', '主路由' + (net.host_vendor ? ' · ' + net.host_vendor : '')],
      net.lan_ip ? ['LAN IP', net.lan_ip, 'mono'] : null,
      net.lan_cidr ? ['LAN 网段', net.lan_cidr, 'mono'] : null,
      net.lan_bridge ? ['网桥接口', net.lan_bridge] : null,
      net.wan_iface ? ['WAN 接口', net.wan_iface] : null,
      net.hw_tier ? ['硬件档位', net.hw_tier] : null,
      net.dns_port ? ['本地 DNS 端口', String(net.dns_port)] : null
    ])));

    var s = m.stats;
    body.appendChild(dsec('承载概况', 'activity', facts([
      ['终端设备', s.total + ' 台（在线 ' + s.online + ' · 离线 ' + s.offline + '）'],
      ['无线 / 有线', s.wifi + ' 台 / ' + s.wired + ' 台'],
      ['挂载 Mesh 子路由', s.meshTotal ? (s.meshOnline + '/' + s.meshTotal + ' 在线 · ' + s.meshClients + ' 台终端') : '无'],
      ['物理端口', s.portTotal ? (s.portUp + '/' + s.portTotal + ' 在用') : '宿主未提供'],
      ['射频', m.radios.length ? m.radios.map(function (r) { return r.band + (r.channel ? ' CH' + r.channel : ''); }).join(' · ') : '宿主未提供']
    ])));

    body.appendChild(dsec('终端实时速率', 'zap', facts([
      ['下载', fmtBps(s.rxSum) + '（各终端合计）'],
      ['上传', fmtBps(s.txSum) + '（各终端合计）']
    ])));
  }

  function buildWanBody(body, m) {
    var net = m.net;
    var wan = m.wan || {};
    var wp = wan.port || null;
    var byRole = m.ports.filter(function (p) { return String(p.role || '').toLowerCase() === 'wan'; });

    var f = [];
    f.push(['WAN 接口', wan.iface ? wan.iface : (wan.trusted && wan.nameShort ? wan.nameShort + '（端口）' : '未识别')]);
    if (wp) {
      f.push(['WAN 物理端口', (wp.port_summary || wp.name) + ' · ' + fmtLinkMbps(wp.max_speed_mbps) + (wp.link_up ? ' · 已接入' : ' · 未接入')]);
      if (wan.wanOnLanPort) {
        f.push(['端口形态', 'LAN 口复用为 WAN（' + wan.nameShort + ' 丝印标称 LAN）']);
        f.push(['依据', '宿主端口角色 role=wan（按 LAN 网桥成员关系判定，' + (net.lan_bridge || 'br0') + ' 之外唯一物理上联口）']);
        if (wan.silkWanName) f.push(['原 WAN 丝印口', wan.silkWanName + ' · 现作 LAN（已加入网桥）']);
      } else {
        f.push(['依据', '宿主端口角色 role=wan' + (wan.iface ? ' + /v1/network wan_iface' : '')]);
      }
    } else if (wan.source === 'host') {
      f.push(['依据', '宿主 /v1/network wan_iface']);
    }
    if (net.lan_bridge) f.push(['下游网桥', net.lan_bridge]);
    if (net.host_vendor) f.push(['主机厂商', net.host_vendor]);
    body.appendChild(dsec('出口信息', 'globe', facts(f)));

    // 出口流量与速率（zte.host.traffic → /v1/traffic/summary）；底座未提供时整段不出现
    var wt = m.wanTraffic;
    if (wt) {
      body.appendChild(h('div', { class: 'spd' },
        h('div', { class: 'sp dn' }, h('span', null, icon('arrow-down'), '实时下载'), h('b', null, fmtSpeed(wt.rx_bps, state.speedUnit))),
        h('div', { class: 'sp up' }, h('span', null, icon('arrow-up'), '实时上传'), h('b', null, fmtSpeed(wt.tx_bps, state.speedUnit)))
      ));
      body.appendChild(dsec('今日流量', 'globe', facts([
        ['今日下载', fmtBytes(wt.daily_rx_bytes)],
        ['今日上传', fmtBytes(wt.daily_tx_bytes)],
        ['上下行比', fmtRatio(wt.daily_rx_bytes, wt.daily_tx_bytes)],
        wt.conntrack_entries ? ['连接跟踪', wt.conntrack_entries + ' 条'] : null
      ])));
    }

    if (wp) {
      var rows = [[wp.port_summary || wp.name, (wp.link_up ? '已连接' : '未连接') + ' · ' + fmtLinkMbps(wp.max_speed_mbps) + (wan.device ? ' · ' + devName(wan.device) : '')]];
      var sec = dsec('WAN 物理端口', 'ethernet-port', facts(rows));
      if (wan.device) {
        sec.appendChild(h('div', { class: 'dnote' }, '上联侧识别到设备：',
          h('button', { type: 'button', class: 'btn ghost', onClick: function () { select('dev:' + wan.device.mac); } }, devName(wan.device))));
      }
      body.appendChild(sec);
    } else if (byRole.length) {
      body.appendChild(dsec('端口角色标记为 WAN', 'ethernet-port', facts(byRole.map(function (p) {
        return [p.port_summary || p.name, (p.link_up ? '已连接' : '未连接') + ' · ' + fmtLinkMbps(p.max_speed_mbps)];
      }))));
    }

    // 无法确认出口时，列出「可能的上联端口」供人工到机器前面板核对（不自动采纳，不改变拓扑）
    if (!wan.trusted && wan.candidates && wan.candidates.length) {
      var candWrap = h('div', { class: 'cand-list' });
      wan.candidates.forEach(function (c, i) {
        var p = c.port;
        var title = c.device ? ('查看挂在该端口上的 ' + devName(c.device)) : (p.link_up ? '查看有线终端' : '该端口未连接设备');
        candWrap.appendChild(h('button', {
          type: 'button', class: 'cand' + (i === 0 ? ' top' : ''),
          title: title,
          'aria-label': '候选端口 ' + c.label + '，' + (c.linkUp ? '已连接' : '未连接') + (c.speed ? '，' + c.speed : '') + '：' + (c.reasons.join('；') || '无'),
          onClick: function () {
            var dev = c.device;
            if (dev) select('dev:' + dev.mac);
            else if (p.link_up) select('wired');
          }
        },
          h('span', { class: 'cn' },
            h('b', { text: c.label }),
            h('small', { text: (c.linkUp ? '已连接' : '未连接') + (c.speed ? ' · ' + c.speed : '') + (c.roleLabel === 'WAN' ? ' · 宿主角色 WAN' : '') })
          ),
          h('span', { class: 'cs' }, c.reasons.length ? c.reasons.join('；') : '无可用依据')
        ));
      });
      var csec = dsec('可能的 WAN 口（供核对）', 'circle-help', candWrap);
      csec.appendChild(h('div', { class: 'dnote', text: '宿主没有标出 role=wan 的物理端口（可能无法唯一确认 WAN 口）；按端口线索列出候选，请对照路由器机身网口丝印确认。候选不会自动用于拓扑。' }));
      body.appendChild(csec);
    }

    if (wan.hint) body.appendChild(h('div', { class: 'dnote', text: wan.hint }));
    body.appendChild(h('div', { class: 'dnote', text: '仅展示宿主 host_api 提供的只读信息，不修改路由器配置；宽带账号、拨号凭据与公网 IP 不在读取范围。' }));
  }

  /* ============================================================
   * 抽屉：流体展开 / 收缩 / 拖拽关闭（Apple sheet 参数：阻尼 0.8 · 响应 0.3s）
   * ============================================================ */
  function drawerOffsets() {
    var dr = $('#drawer');
    if (isNarrow()) return { x: 0, y: Math.max(380, (dr.offsetHeight || 460) + 48) };
    return { x: (dr.offsetWidth || 376) + 28, y: 0 };
  }
  function setDrawerProgress(p, o) {
    var dr = $('#drawer'), off = drawerOffsets();
    state.drawerP = p;
    state.drawerO = o == null ? (1 - .6 * Math.min(1, Math.max(0, p))) : o;
    dr.style.transform = 'translate3d(' + (off.x * p).toFixed(2) + 'px,' + (off.y * p).toFixed(2) + 'px,0)';
    dr.style.opacity = String(state.drawerO);
  }
  function syncScrim(on) {
    var sc = $('#scrim'); if (!sc) return;
    if (on && isNarrow()) {
      sc.hidden = false;
      requestAnimationFrame(function () { if (state.drawerOpen) sc.classList.add('on'); });
    } else {
      sc.classList.remove('on');
      setTimeout(function () { if (!state.drawerOpen) sc.hidden = true; }, 300);
    }
  }
  function focusDrawer() {
    var btn = $('#drawer .drawer-head .iconbtn');
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { try { btn.focus(); } catch (e2) {} } }
  }
  function restoreFocus() {
    var el = state.lastFocus;
    state.lastFocus = null;
    if (el && el.isConnected && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (e) {} }
  }
  // 展开：从触发方向滑入；若上一次收缩动画尚未结束，从当前露出位置接续（可中途打断）
  function openDrawerFluid() {
    var dr = $('#drawer');
    var wasHidden = dr.hidden;
    state.drawerOpen = true;
    dr.dataset.open = '1';
    cancelSpring('drawer');
    dr.hidden = false;
    var p0 = (wasHidden || state.drawerP >= 1) ? 1 : state.drawerP;
    if (p0 >= 1) setDrawerProgress(1, .35);
    syncScrim(true);
    focusDrawer();
    if (reducedMotion()) { setDrawerProgress(0, 1); return; }
    var travel = isNarrow() ? drawerOffsets().y : drawerOffsets().x;
    springTo('drawer', { from: p0, to: 0, damping: SPRING.sheet.damping, response: SPRING.sheet.response,
      eps: .35 / travel, veps: 8 / travel,
      update: function (p) { setDrawerProgress(p); },
      done: function () { setDrawerProgress(0, 1); }
    });
  }
  // 收起：与入场路径对称；支持传入当前进度与释放速度（拖拽 / 轻扫关闭时移交动量）
  function closeDrawerFluid() {
    var dr = $('#drawer');
    if (!state.drawerOpen) {
      if (state.drawerKick) state.drawerKick = null;
      if (!springRafs.drawer) { dr.hidden = true; clear(dr); }
      return;
    }
    state.drawerOpen = false;
    dr.dataset.open = '0';
    cancelSpring('drawer');
    settlePanToBounds();
    var kick = state.drawerKick; state.drawerKick = null;
    var p0 = kick ? kick.p : state.drawerP;
    var vel = kick ? kick.v : 0;
    syncScrim(false);
    if (reducedMotion()) { setDrawerProgress(1, .35); dr.hidden = true; restoreFocus(); return; }
    var travel = isNarrow() ? drawerOffsets().y : drawerOffsets().x;
    springTo('drawer', { from: p0, to: 1, velocity: vel, damping: SPRING.close.damping, response: SPRING.close.response,
      eps: .35 / travel, veps: 8 / travel,
      update: function (p) { setDrawerProgress(p); },
      done: function () {
        if (!state.drawerOpen) { dr.hidden = true; setDrawerProgress(1, .35); clear(dr); }
        restoreFocus();
      }
    });
  }
  // 拖拽关闭：1:1 跟手 + 抓取偏移 + 反方向橡胶阻力 + 释放时动量投射决定关闭或弹回
  function bindDrawerDrag() {
    var dr = $('#drawer');
    var drag = null;
    dr.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !state.drawerOpen) return;
      if (e.target.closest && e.target.closest('button')) return;
      if (!(e.target.closest && (e.target.closest('.drawer-head') || e.target.closest('.grabber')))) return;
      var axis = isNarrow() ? 'y' : 'x';
      cancelSpring('drawer');
      drag = { id: e.pointerId, axis: axis, x: e.clientX, y: e.clientY, baseP: state.drawerP, p: state.drawerP,
               vel: makeVelocity(), off: drawerOffsets() };
      beginGesture();
      drag.vel.push(e.clientX, e.clientY, performance.now());
      try { dr.setPointerCapture(e.pointerId); } catch (err) {}
      dr.classList.add('dragging');
    });
    dr.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var delta = drag.axis === 'y' ? (e.clientY - drag.y) : (e.clientX - drag.x);
      var size = drag.axis === 'y' ? drag.off.y : drag.off.x;
      var p = drag.baseP + delta / size;
      if (p < 0) p = -rubberBand(-p * size, 220) / size * .4;
      else if (p > 1) p = 1 + rubberBand((p - 1) * size, 170) / size;
      drag.p = p;
      setDrawerProgress(p);
      drag.vel.push(e.clientX, e.clientY, performance.now());
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; drag = null;
      dr.classList.remove('dragging');
      try { dr.releasePointerCapture(e.pointerId); } catch (err) {}
      endGesture();
      var v = d.vel.v();
      var vAxis = d.axis === 'y' ? v.y : v.x;
      var size = d.axis === 'y' ? d.off.y : d.off.x;
      var p = d.p;
      var projected = p + projectMomentum(vAxis, .99) / size;
      if (reducedMotion()) {
        if (projected > .5) { state.drawerP = p; state.drawerKick = { p: 1, v: 0 }; select(null); }
        else { setDrawerProgress(0, 1); }
        return;
      }
      if (projected > .42 || vAxis > 700) {
        state.drawerKick = { p: p, v: vAxis / size };   // 速度移交：剩余路程沿用松手速度
        select(null);
      } else {
        springTo('drawer', { from: p, to: 0, velocity: vAxis / size, damping: SPRING.sheet.damping, response: SPRING.sheet.response,
          eps: .35 / size, veps: 8 / size,
          update: function (q) { setDrawerProgress(q); },
          done: function () { setDrawerProgress(0, 1); }
        });
      }
    }
    dr.addEventListener('pointerup', end);
    dr.addEventListener('pointercancel', end);
  }

  function renderDrawer() {
    var dr = $('#drawer');
    if (!dr) return;
    var m = state.model;
    if (!m || !state.sel || !state.data) {
      delete dr.dataset.sel;
      if (state.drawerOpen) closeDrawerFluid();
      else if (dr.hidden) clear(dr);
      return;
    }
    var prevSel = dr.dataset.sel;
    var prevScroll = 0;
    var oldBody = $('.drawer-body', dr);
    if (oldBody && prevSel === state.sel) prevScroll = oldBody.scrollTop;

    var sel = state.sel, head = null, build = null;
    if (sel === 'wan') {
      head = { glyph: 'globe', tone: 'teal', title: '互联网出口', sub: (m.wan && m.wan.sub) || '未识别 WAN 接口' };
      build = function (body) { buildWanBody(body, m); };
    } else if (sel === 'root') {
      head = { glyph: 'router', tone: 'primary', title: m.net.model || '主路由', sub: '主路由 · ' + (m.net.lan_ip || '—') };
      build = function (body) { buildRootBody(body, m); };
    } else if (sel.indexOf('dev:') === 0) {
      var d = m.byMac[sel.slice(4)];
      if (d) {
        var online = isOnline(d), paused = isPausedNow(d);
        head = {
          glyph: iconKeyFor(d), tone: online ? (paused ? 'amber' : 'blue') : 'muted',
          title: devName(d), sub: (online ? (paused ? '已暂停上网' : '在线') : '离线') + ' · ' + accessTextFor(d, m)
        };
        build = function (body) { buildDeviceBody(body, d, m); };
      }
    } else {
      var row = findMeshRow(sel);
      if (row) {
        if (row.kind === 'mesh') {
          head = { glyph: 'router', tone: row.online ? 'violet' : 'amber', title: row.title, sub: row.sub };
          build = function (body) { buildMeshBody(body, row, m); };
        } else if (row.kind === 'band') {
          head = { glyph: 'wifi', tone: 'blue', title: row.title, sub: row.sub };
          build = function (body) { buildBandBody(body, row, m); };
        } else if (row.kind === 'wired') {
          head = { glyph: 'ethernet-port', tone: 'teal', title: row.title, sub: row.sub };
          build = function (body) { buildWiredBody(body, row, m); };
        } else {
          head = { glyph: 'circle-help', tone: 'muted', title: row.title, sub: row.sub };
          build = function (body) {
            body.appendChild(dsec('终端 · ' + row.leaves.length + ' 台', 'monitor-smartphone', miniList(row.leaves)));
          };
        }
      }
    }
    if (!head) {
      delete dr.dataset.sel;
      if (state.drawerOpen) closeDrawerFluid();
      return;
    }

    clear(dr);
    dr.appendChild(h('div', { class: 'grabber', 'aria-hidden': 'true' }));
    dr.appendChild(h('div', { class: 'drawer-head' },
      h('span', { class: 'dglyph ' + head.tone }, icon(head.glyph)),
      h('div', { class: 'dtitle' }, h('b', { text: head.title }), h('small', { text: head.sub })),
      h('button', { type: 'button', class: 'iconbtn', title: '关闭（Esc）', 'aria-label': '关闭详情', onClick: function () { select(null); } }, icon('x'))
    ));
    var body = h('div', { class: 'drawer-body' });
    build(body);
    dr.appendChild(body);
    dr.dataset.sel = state.sel;
    if (prevScroll) body.scrollTop = prevScroll;
    if (!state.drawerOpen) openDrawerFluid();
  }

  /* ============================================================
   * 渲染：底部信息卡（端口 / 频段 / Mesh / 最近变化）
   * ============================================================ */
  function infoCard(iconName, title, badgeText, children) {
    return h('section', { class: 'card info' },
      h('div', { class: 'card-head' },
        h('h3', null, icon(iconName), title),
        badgeText ? h('span', { class: 'badge muted', text: badgeText }) : null
      ),
      children
    );
  }

  function portsCard(m) {
    var kids = [];
    if (!m.ports.length) {
      kids.push(h('div', { class: 'empty-sm', text: '宿主未提供物理端口信息（需要 ZTEPlus v2.4.4+ 的 /v1/network ports 字段）。' }));
    } else {
      var wanPort = m.wan && m.wan.port;
      var silkWan = m.wan && m.wan.silkWanPort;
      m.ports.forEach(function (p) {
        var devs = portDevices(p, m);
        var dev = devs.length ? devs[0] : null;
        var tag = String(p.role || 'port').toUpperCase();
        var tip = '';
        var subText = p.link_up ? (devs.length ? portDevSub(devs) : '已连接') : '未连接';
        if (wanPort && p === wanPort) {
          if (m.wan.wanOnLanPort) {
            tip = '宿主 role=wan：按 LAN 网桥成员关系判定为物理上联口，丝印标称 LAN 口（LAN 口复用为 WAN / WAN·LAN 盲插重映射）';
            subText = 'LAN 口复用为 WAN';
          } else { tip = '宿主端口角色 role=wan'; }
        } else if (silkWan && p === silkWan) {
          tip = '出厂丝印为 WAN 口，现加入 LAN 网桥作 LAN 使用（宿主 role=lan）';
          subText = '原 WAN 口' + (devs.length ? ' · ' + portDevSub(devs) : '');
        }
        kids.push(h('button', {
          type: 'button', class: 'irow', title: tip || (dev ? ('查看 ' + devName(dev)) : (p.link_up ? '查看有线终端' : '该端口未连接设备')),
          onClick: function () { if (dev) select('dev:' + dev.mac); else if (p.role === 'lan') select('wired'); }
        },
          h('i', { class: 'dot' + (p.link_up ? '' : ' off') }),
          h('span', { class: 'nm' },
            h('b', { text: (p.port_summary || p.name) + ' · ' + tag }),
            h('small', { text: subText })
          ),
          h('span', { class: 'val' }, fmtLinkMbps(p.max_speed_mbps) || '—')
        ));
      });
    }
    return infoCard('ethernet-port', '物理端口', m.stats.portUp + '/' + m.stats.portTotal + ' 在用', kids);
  }

  function radiosCard(m) {
    var kids = [];
    if (!m.radios.length) {
      kids.push(h('div', { class: 'empty-sm', text: m.stats.wifi ? '宿主未提供射频信息（radios），拓扑按终端频段自动归组。' : '当前没有无线终端。' }));
      if (m.stats.wifi) {
        Object.keys(m.stats.bandCount).forEach(function (b) {
          kids.push(h('button', { type: 'button', class: 'irow', onClick: function () { select('band:' + b); } },
            h('i', { class: 'dot' }),
            h('span', { class: 'nm' }, h('b', { text: bandLabel(b) }), h('small', { text: '信道信息不可用' })),
            h('span', { class: 'val' }, h('b', { text: m.stats.bandCount[b] + ' 台' }))
          ));
        });
      }
    } else {
      m.radios.forEach(function (r) {
        var b = normBand(r.band) || r.band || '';
        var parts = [];
        if (r.channel) parts.push('信道 ' + r.channel);
        if (r.width_mhz) parts.push(r.width_mhz + ' MHz');
        if (r.tx_power_dbm) parts.push(r.tx_power_dbm + ' dBm');
        if (r.mlo) parts.push('MLO');
        var brow = findMeshRow('band:' + (b || 'unknown'));
        var n = brow ? brow.leaves.length : 0;
        kids.push(h('button', { type: 'button', class: 'irow', onClick: function () { select('band:' + (b || 'unknown')); } },
          h('i', { class: 'dot' }),
          h('span', { class: 'nm' }, h('b', { text: bandLabel(b) + (r.iface ? ' · ' + r.iface : '') }), h('small', { text: parts.join(' · ') || '射频信息有限' })),
          h('span', { class: 'val' }, h('b', { text: n + ' 台' }))
        ));
      });
    }
    return infoCard('wifi', '无线频段', m.radios.length ? m.radios.length + ' 个射频' : '', kids);
  }

  function meshCard(m) {
    var kids = [];
    m.meshNodes.forEach(function (n) {
      var row = findMeshRow(n._key);
      kids.push(h('button', { type: 'button', class: 'irow', onClick: function () { select(n._key); } },
        h('i', { class: 'dot' + (n.online === false ? ' off' : '') }),
        h('span', { class: 'nm' }, h('b', { text: n.alias || n.name || 'Mesh 子路由' }), h('small', { text: row ? row.sub : '' })),
        h('span', { class: 'val' }, h('b', { text: (row ? row.leaves.length : 0) + ' 台' }))
      ));
    });
    return infoCard('router', 'Mesh 子路由', m.stats.meshOnline + '/' + m.stats.meshTotal + ' 在线', kids);
  }

  function changesCard(m) {
    var kids = [];
    var list = m.changes.slice(0, 8);
    if (!list.length) {
      var src = (m.realtime && m.realtime.events) ? '宿主事件直达（device_online / device_offline / device_new）' : '后台每 10 秒轮询比对在线状态';
      kids.push(h('div', { class: 'empty-sm', text: '自插件启动以来暂无设备上线 / 离线记录。记录来源：' + src + '。' }));
    } else {
      list.forEach(function (c) {
        var label = c.type === 'online' ? '上线' : (c.type === 'offline' ? '离线' : '新设备');
        var ic = c.type === 'online' ? 'arrow-up' : (c.type === 'offline' ? 'arrow-down' : 'plus');
        kids.push(h('div', { class: 'chg ' + (c.type === 'online' ? 'on' : c.type === 'offline' ? 'off' : 'new') },
          h('span', { class: 't', text: fmtClock(c.t) }),
          h('span', { class: 'ic' }, icon(ic)),
          h('span', { class: 'nm', text: c.name || c.mac || '未知设备' }),
          h('span', { class: 'w', text: label })
        ));
      });
    }
    return infoCard('history', '最近变化', m.changes.length ? '共 ' + m.changes.length + ' 条' : '', kids);
  }

  function renderCards() {
    var wrap = $('#cards'); clear(wrap);
    var m = state.model; if (!m) return;
    wrap.appendChild(portsCard(m));
    wrap.appendChild(radiosCard(m));
    if (m.meshNodes.length) wrap.appendChild(meshCard(m));
    wrap.appendChild(changesCard(m));
  }

  function renderFootPage() {
    var el = $('#pageFoot'); clear(el);
    var m = state.model;
    var dataText = '数据：host_api /v1/network · /v1/devices';
    if (m && m.wanTraffic) dataText += ' · /v1/traffic/summary';
    if (m && m.deviceTraffic && m.deviceTraffic.today) dataText += ' · /v1/traffic/devices';
    el.appendChild(h('span', { text: dataText + '（只读）' }));
    if (m && m.generatedAt) el.appendChild(h('span', { text: '快照时间 ' + fmtClock(m.generatedAt) + ':' + pad2(new Date(m.generatedAt * 1000).getSeconds()) }));
    el.appendChild(h('span', { text: '插件不会修改路由器配置' }));
    el.appendChild(h('span', { text: '端口 / 频段 / Mesh 字段需要 ZTEPlus v2.4.4+ 与 zteplus-box ≥ 2.6.0' }));
  }

  /* ============================================================
   * 自动刷新 & 加载
   * ============================================================ */
  function renderAll() {
    renderHero();
    renderBanner();
    renderKpis();
    renderFilters();
    $('#board').setAttribute('data-view', state.view);
    $('#stage').hidden = state.view !== 'topo';
    $('#listwrap').hidden = state.view !== 'list';
    if (state.view === 'topo') renderScene(); else renderList();
    renderCards();
    renderFoot();
    renderFootPage();
    renderDrawer();
    applyTransform();
    syncSelectionUI();
    applyHighlight();
  }

  function fetchApi(path) {
    var sdk = window.ZTEPlusSDK;
    if (sdk && typeof sdk.api === 'function') return sdk.api(path);
    return fetch(path, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function load(force) {
    if (state.loading) { state.pendingForce = state.pendingForce || !!force; return; }
    state.loading = true;
    var btn = $('#btnRefresh');
    if (btn) btn.classList.add('spin');
    var path = 'api/topology' + (force ? '?refresh=1' : '');
    fetchApi(path).then(function (data) {
      if (!data || typeof data !== 'object') throw new Error('返回数据格式异常');
      state.data = data;
      state.model = buildModel(data);
      state.loadedAt = Date.now();
      state.lastError = null;
      if (state.sel) {
        // 选中对象已不存在时关闭抽屉
        var alive = state.sel === 'wan' || state.sel === 'root' || state.model.byMac[state.sel.slice(4)] || findMeshRow(state.sel);
        if (!alive) state.sel = null;
      }
      if (state.gesture > 0) state.pendingRender = true;   // 手势优先：松手后再重建，避免 pointercancel 打断
      else renderAll();
      updateTicker();   // 立即反映「更新于 0 秒前」，不等下一次 1s 心跳
      // 首次拿到快照后决定实时链路：后端报告支持 SSE → 尝试 EventSource；否则保持 5s 轮询
      if (state.sse === 'off' && state.model && state.model.realtime) {
        if (state.model.realtime.sse) startSse(false);
        else setSseState('fallback');
      }
    }).catch(function (err) {
      state.lastError = (err && err.message) ? err.message : String(err);
      renderBanner();
    }).then(function () {
      state.loading = false;
      if (btn) btn.classList.remove('spin');
      if (state.pendingForce) { state.pendingForce = false; load(true); }
    });
  }

  var tickTimer = 0;
  function updateTicker() {
    var upd = $('#heroUpd'), live = $('#heroLive'), liveText = $('#heroLiveText');
    if (state.lastError) {
      if (live) { live.style.color = 'var(--red)'; live.removeAttribute('data-mode'); }
      if (liveText) liveText.textContent = '连接中断';
      if (upd) upd.textContent = '';
      return;
    }
    if (live) {
      live.style.color = '';
      if (state.sse === 'on') live.setAttribute('data-mode', 'on');
      else if (state.sse === 'fallback') live.setAttribute('data-mode', 'fallback');
      else if (state.sse === 'connecting') live.setAttribute('data-mode', 'connecting');
      else live.removeAttribute('data-mode');
    }
    if (liveText) {
      if (state.sse === 'on') liveText.textContent = '实时推送';
      else if (state.sse === 'fallback') liveText.textContent = '每 5 秒刷新 · 实时不可用';
      else if (state.sse === 'connecting') liveText.textContent = '正在连接实时推送…';
      else liveText.textContent = '每 5 秒刷新';
    }
    if (upd) upd.textContent = state.loadedAt ? ('更新于 ' + Math.max(0, Math.round((Date.now() - state.loadedAt) / 1000)) + ' 秒前') : '';
  }

  /* ============================================================
   * 实时链路：管理端 SSE（serve_admin.sse / zte.http.sse_publish）
   * - 只在后端报告 realtime.sse 时尝试；底座不支持 / 浏览器不支持 / 连接被拒
   *   （如超过 4 个订阅者 → 503）→ 自动回退 5 秒轮询，30s 后再试一次。
   * - change：设备上下线事件直达 → 立即刷新并轻提示；refresh：WAN/USB 变化 → 刷新；
   *   tick：5s 心跳 → 读插件缓存（不打宿主）。
   * ============================================================ */
  var sseRetryTimer = 0;
  function sseUrl() {
    var sdk = window.ZTEPlusSDK;
    if (sdk && typeof sdk.apiBase === 'function') {
      var base = sdk.apiBase();
      if (base) return base.replace(/\/+$/, '') + '/api/events';
      return '/api/events';
    }
    return 'api/events';
  }
  function setSseState(s) {
    state.sse = s;
    updateTicker();
  }
  function closeSse() {
    if (state.sseSrc) { try { state.sseSrc.close(); } catch (e) {} state.sseSrc = null; }
    clearTimeout(sseRetryTimer);
  }
  function scheduleSseRetry(ms) {
    clearTimeout(sseRetryTimer);
    sseRetryTimer = setTimeout(function () { startSse(true); }, ms);
  }
  function startSse(force) {
    if (state.sse === 'on' || state.sse === 'connecting') return;
    if (!force && !(state.model && state.model.realtime && state.model.realtime.sse)) return;
    if (typeof window.EventSource !== 'function') { setSseState('fallback'); return; }
    closeSse();
    var url;
    try { url = sseUrl(); } catch (e) { setSseState('fallback'); return; }
    setSseState('connecting');
    var es;
    try { es = new EventSource(url); } catch (e) { setSseState('fallback'); return; }
    state.sseSrc = es;
    es.onopen = function () { if (state.sseSrc === es) setSseState('on'); };
    es.onerror = function () {
      if (state.sseSrc !== es) return;
      try { es.close(); } catch (e) {}
      state.sseSrc = null;
      setSseState('fallback');
      scheduleSseRetry(30000);
    };
    es.addEventListener('change', function (ev) {
      if (state.sseSrc !== es) return;
      var d = null;
      try { d = JSON.parse(ev.data); } catch (e) { d = null; }
      if (d && d.name) {
        var act = d.change === 'online' ? '上线' : (d.change === 'offline' ? '离线' : '新接入');
        showToast(d.name + ' ' + act, d.change === 'offline' ? 'warn' : 'ok');
      }
      load(true);
    });
    es.addEventListener('refresh', function () {
      if (state.sseSrc !== es) return;
      load(false);
    });
    es.addEventListener('tick', function () {
      if (state.sseSrc !== es) return;
      load(false);
    });
  }

  /* ============================================================
   * 事件绑定 & 启动
   * ============================================================ */
  function bindUi() {
    $$('#viewSeg button').forEach(function (b) {
      b.addEventListener('click', function () { setView(b.getAttribute('data-view')); });
    });
    var input = $('#searchInput'), clearBtn = $('#searchClear');
    var debounce = 0;
    input.addEventListener('input', function () {
      var v = input.value.trim().toLowerCase();
      clearBtn.hidden = !input.value;
      clearTimeout(debounce);
      debounce = setTimeout(function () {
        state.query = v;
        if (state.view === 'topo') { applyQueryToScene(); drawEdges(); applyHighlight(); }
        else renderList();
      }, 120);
    });
    clearBtn.addEventListener('click', function () {
      input.value = ''; clearBtn.hidden = true; state.query = '';
      if (state.view === 'topo') { applyQueryToScene(); drawEdges(); applyHighlight(); } else renderList();
      input.focus();
    });

    $('#btnRefresh').addEventListener('click', function () { load(true); });
    $('#btnLegend').addEventListener('click', function (e) {
      e.stopPropagation();
      var pop = $('#legendPop');
      pop.hidden = !pop.hidden;
    });
    $('#zoomIn').addEventListener('click', function () { animateZoom(1.15); });
    $('#zoomOut').addEventListener('click', function () { animateZoom(1 / 1.15); });
    $('#zoomFit').addEventListener('click', function () { resetView(); });
    var scrim = $('#scrim');
    if (scrim) scrim.addEventListener('click', function () { if (state.sel) select(null); });

    document.addEventListener('click', function (e) {
      var pop = $('#legendPop');
      if (pop && !pop.hidden && !(e.target.closest && (e.target.closest('#legendPop') || e.target.closest('#btnLegend')))) pop.hidden = true;
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var pop = $('#legendPop');
        if (pop && !pop.hidden) { pop.hidden = true; return; }
        if (state.sel) select(null);
      }
    });

    var resizeTimer = 0, lastNarrow = isNarrow();
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var narrow = isNarrow();
        if (narrow !== lastNarrow) {
          lastNarrow = narrow;
          state.narrow = narrow;
          if (state.view === 'topo') renderScene(); else renderList();
          if (state.drawerOpen) { cancelSpring('drawer'); setDrawerProgress(0, 1); }
        }
        fitStage();
        clampPan();
        drawEdges();
        applyHighlight();
      }, 140);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) load(false);
    });

    buildLegendPop();
  }

  function buildUnitSel() {
    var sel = $('#unitSel');
    if (!sel) return;
    clear(sel);
    SPEED_UNITS.forEach(function (o) {
      sel.appendChild(h('option', { value: o.value, text: o.label }));
    });
    sel.value = state.speedUnit;
    sel.setAttribute('aria-label', '网速单位（当前 ' + (SPEED_UNITS.filter(function (o) { return o.value === state.speedUnit; })[0] || {}).label + '）');
    sel.addEventListener('change', function () {
      state.speedUnit = normSpeedUnit(sel.value);
      writeSpeedUnit(state.speedUnit);
      renderAll();
    });
  }
  // 跨标签页同步同一偏好（键为插件专属，不会与宿主流量页互相影响）
  window.addEventListener('storage', function (e) {
    if (e.key !== SPEED_UNIT_KEY && e.key !== null) return;
    var next = readSpeedUnit();
    if (next === state.speedUnit) return;
    state.speedUnit = next;
    var sel = $('#unitSel'); if (sel) sel.value = next;
    if (state.model) renderAll();
  });

  function buildLegendPop() {
    var pop = $('#legendPop');
    if (!pop) return;
    clear(pop);
    pop.appendChild(h('h5', { text: '图例与数据说明' }));
    pop.appendChild(h('div', { class: 'row' }, h('i', { class: 'dot g', style: { width: '7px', height: '7px', borderRadius: '50%', background: 'var(--green)', display: 'inline-block' } }), '绿色圆点 = 在线终端'));
    pop.appendChild(h('div', { class: 'row' }, h('i', { class: 'dot a', style: { width: '7px', height: '7px', borderRadius: '50%', background: 'var(--amber)', display: 'inline-block' } }), '琥珀色圆点 = 已暂停上网'));
    pop.appendChild(h('div', { class: 'row' }, h('i', { style: { width: '7px', height: '7px', borderRadius: '50%', background: 'var(--muted)', display: 'inline-block' } }), '灰色圆点 + 虚线框 = 离线终端'));
    pop.appendChild(h('div', { class: 'row' }, h('span', { class: 'ln', style: { width: '22px', borderTop: '2px solid var(--muted)', display: 'inline-block' } }), '实线 = 有线链路'));
    pop.appendChild(h('div', { class: 'row' }, h('span', { style: { width: '22px', borderTop: '2px dashed var(--muted)', display: 'inline-block' } }), '虚线 = 无线回程'));
    pop.appendChild(h('div', { class: 'row' }, h('span', { style: { width: '22px', borderTop: '2px dashed var(--primary)', display: 'inline-block' } }), '流动虚线 = 链路当前有流量'));
    pop.appendChild(h('p', { style: { margin: '8px 0 0', paddingTop: '8px', borderTop: '1px solid var(--line)' }, text: '拓扑由插件后台聚合 host_api 的 /v1/network 与 /v1/devices 生成：主路由 → 接入点（Mesh 子路由 / 有线端口 / 2.4 GHz、5 GHz 射频）→ 终端。全程只读，不修改路由器配置。' }));
    pop.appendChild(h('p', { style: { margin: '6px 0 0' }, text: '点击任意节点或终端打开右侧详情面板；单击空白处或按 Esc 关闭。' }));
  }

  function init() {
    hydrateIcons(document);
    var btnRef = $('#btnRefresh'); if (btnRef) btnRef.appendChild(icon('refresh-cw'));
    var legendBtn = $('#btnLegend'); if (legendBtn) legendBtn.appendChild(icon('info'));
    var zOut = $('#zoomOut'); if (zOut) zOut.appendChild(icon('minus'));
    var zIn = $('#zoomIn'); if (zIn) zIn.appendChild(icon('plus'));
    var zFit = $('#zoomFit'); if (zFit) zFit.appendChild(icon('scan'));
    var sc = $('#searchClear'); if (sc) sc.appendChild(icon('x'));
    var hg = $('#heroGlyph'); if (hg) hg.appendChild(icon('waypoints'));

    try {
      var saved = localStorage.getItem(PREF_KEY);
      if (saved === 'list' || saved === 'topo') state.view = saved;
    } catch (e) {}
    state.speedUnit = readSpeedUnit();
    buildUnitSel();
    state.narrow = isNarrow();
    var emptyEl = $('#stageEmpty');
    emptyEl.hidden = false;
    emptyEl.textContent = '正在读取宿主网络信息…';

    bindUi();
    bindStage();
    bindDrawerDrag();
    updateTicker();
    load(false);
    setInterval(function () { updateTicker(); }, 1000);
    // 5s 轮询兜底：SSE 已连上时由 tick / change / refresh 事件驱动，不再轮询
    setInterval(function () { if (!document.hidden && state.sse !== 'on') load(false); }, 5000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
