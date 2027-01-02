/* 交互自测：基础行为 + Apple 流体交互（弹簧入场/拖拽关闭/动量投射/橡胶边界/减弱动效） */
import puppeteer from 'puppeteer-core'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const BASE = 'http://127.0.0.1:8787/'
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true })

const errors = []
const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function newPage(w = 1200, h = 1000, opts = {}) {
  const page = await browser.newPage()
  await page.setViewport({ width: w, height: h, isMobile: !!opts.mobile, hasTouch: !!opts.mobile })
  const features = [{ name: 'prefers-color-scheme', value: 'dark' }]
  if (opts.reducedMotion) features.push({ name: 'prefers-reduced-motion', value: 'reduce' })
  await page.emulateMediaFeatures(features)
  await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('rpkg:net-topology:view') } catch (e) {} })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()) })
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await sleep(800)
  return page
}

function checker() {
  const list = []
  async function check(name, fn) {
    try {
      const detail = await fn()
      list.push({ name, ok: true, detail })
    } catch (e) {
      list.push({ name, ok: false, detail: e.message })
    }
  }
  return { list, check }
}

async function emptyPoint(page) {
  return page.evaluate(() => {
    const st = document.getElementById('stage'), r = st.getBoundingClientRect()
    for (let fy = 0.92; fy >= 0.08; fy -= 0.04) {
      for (let fx = 0.04; fx <= 0.96; fx += 0.03) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy
        const el = document.elementFromPoint(x, y)
        if (el && el !== st && !(el.closest && el.closest('button')) && !(el.closest && el.closest('.drawer'))) return { x, y }
      }
    }
    return null
  })
}

function txy(str) {
  const m = /matrix\(([^)]+)\)/.exec(str || '')
  if (!m) return { x: 0, y: 0, scale: 1 }
  const p = m[1].split(',').map(Number)
  return { x: p[4], y: p[5], scale: p[0] }
}

/* ============================ 桌面：基础行为 + 流体交互 ============================ */
{
  const page = await newPage(1200, 1000)
  const { list, check } = checker()

  await check('初始渲染：4 个接入节点 / 20 个终端 chip / 21 台设备', async () => {
    const r = await page.evaluate(() => ({
      rows: document.querySelectorAll('.frow').length,
      leaves: document.querySelectorAll('.leaf').length,
      kpi: document.querySelector('#kpis .kpi .v').textContent.trim(),
      edges: document.querySelectorAll('.edges path').length,
      flow: document.querySelectorAll('.edges path.flow').length,
    }))
    if (r.rows !== 4 || r.leaves !== 20 || !r.kpi.startsWith('21') || r.edges < 15 || r.flow < 4) throw new Error(JSON.stringify(r))
    return r
  })

  await check('筛选「离线」：只剩 2 个离线终端与 2 个频段行', async () => {
    await page.evaluate(() => document.querySelector('#filters .chip[data-filter="offline"]').click())
    const r = await page.evaluate(() => ({
      leaves: document.querySelectorAll('.leaf').length,
      off: document.querySelectorAll('.leaf.off').length,
      rows: document.querySelectorAll('.frow').length,
    }))
    if (r.leaves !== 2 || r.off !== 2 || r.rows !== 2) throw new Error(JSON.stringify(r))
    return r
  })

  await check('筛选「有线」：3 个有线终端 + 保留副路由行，连线无悬空', async () => {
    await page.evaluate(() => document.querySelector('#filters .chip[data-filter="wired"]').click())
    const r = await page.evaluate(() => {
      const ids = new Set(Array.from(document.querySelectorAll('[data-sel]')).map((e) => e.getAttribute('data-sel')))
      const paths = Array.from(document.querySelectorAll('.edges path'))
      return {
        leaves: document.querySelectorAll('.leaf').length,
        rows: Array.from(document.querySelectorAll('.frow')).map((x) => x.getAttribute('data-row')),
        dangling: paths.filter((p) => !ids.has(p.getAttribute('data-from')) || !ids.has(p.getAttribute('data-to'))).length,
      }
    })
    if (r.leaves !== 3 || r.rows.indexOf('wired') < 0 || r.rows.indexOf('mesh:node-1') < 0 || r.dangling !== 0) throw new Error(JSON.stringify(r))
    return r
  })

  await check('搜索 iphone：淡化 19 个终端、命中 1 个，清空恢复', async () => {
    await page.evaluate(() => document.querySelector('#filters .chip[data-filter="all"]').click())
    await page.type('#searchInput', 'iphone')
    await sleep(320)
    const r = await page.evaluate(() => ({ dim: document.querySelectorAll('.leaf.dim').length, total: document.querySelectorAll('.leaf').length }))
    await page.click('#searchClear')
    await sleep(280)
    const after = await page.evaluate(() => document.querySelectorAll('.leaf.dim').length)
    if (r.dim !== r.total - 1 || after !== 0) throw new Error(JSON.stringify({ r, after }))
    return r
  })

  await check('抽屉弹簧入场：约 40ms 时仍在途中 → 约 0.45s 后落位（sheet 0.8 / 0.3s）', async () => {
    await page.click('.leaf[data-mac="a8:9c:ed:10:02:11"]')
    await sleep(40)
    const early = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, tf: getComputedStyle(document.getElementById('drawer')).transform }))
    const e = txy(early.tf)
    await sleep(750)
    const late = await page.evaluate(() => ({
      hidden: document.getElementById('drawer').hidden,
      tf: getComputedStyle(document.getElementById('drawer')).transform,
      title: document.querySelector('#drawer .dtitle b').textContent,
      sel: document.querySelectorAll('.leaf.sel').length,
      hl: document.querySelectorAll('.edges path.hl').length,
      focus: document.activeElement && document.activeElement.getAttribute('aria-label'),
    }))
    const l = txy(late.tf)
    if (early.hidden || e.x < 60) throw new Error('入场未从右侧滑入: ' + JSON.stringify({ early, e }))
    if (late.hidden || Math.abs(l.x) > 1.5 || late.title !== '飞牛FnOS' || late.sel !== 1 || late.hl < 2) throw new Error(JSON.stringify({ late, l }))
    if (late.focus !== '关闭详情') throw new Error('打开后焦点未落到关闭按钮: ' + late.focus)
    return { earlyX: Math.round(e.x), lateX: Math.round(l.x), focus: late.focus }
  })

  await check('Esc 关闭：弹簧退出后隐藏并归还焦点', async () => {
    await page.keyboard.press('Escape')
    await sleep(100)
    const mid = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, tf: getComputedStyle(document.getElementById('drawer')).transform }))
    await sleep(800)
    const end = await page.evaluate(() => ({
      hidden: document.getElementById('drawer').hidden,
      sel: document.querySelectorAll('.leaf.sel').length,
      focusIsLeaf: (document.activeElement && document.activeElement.classList.contains('leaf')) || false,
    }))
    if (mid.hidden) throw new Error('关闭过快（没有退出动画）')
    if (!(txy(mid.tf).x > 5)) throw new Error('退出动画未开始向右滑动: ' + mid.tf)
    if (!end.hidden || end.sel !== 0) throw new Error(JSON.stringify(end))
    return { midX: Math.round(txy(mid.tf).x), end }
  })

  await check('点击主路由 / 副路由 / 频段 / 有线 / 出口节点均可打开对应抽屉', async () => {
    const out = {}
    const sels = ['.node.root', '.node.access[data-sel="mesh:node-1"]', '.node.access[data-sel="band:5G"]', '.node.access[data-sel="wired"]', '.node.wan']
    for (const sel of sels) {
      await page.evaluate((s) => document.querySelector(s).click(), sel)
      await sleep(650)
      out[sel] = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, title: document.querySelector('#drawer .dtitle b').textContent }))
      if (out[sel].hidden) throw new Error('drawer not open for ' + sel)
      await page.keyboard.press('Escape')
      await sleep(650)
    }
    return out
  })

  await check('WAN 判定：宿主 role=wan 在 WAN 丝印口时直接采用，副标题含逻辑接口', async () => {
    await page.evaluate(() => document.querySelector('.node.wan').click())
    await sleep(700)
    const r = await page.evaluate(() => ({
      sub: document.querySelector('.node.wan small').textContent,
      facts: [...document.querySelectorAll('#drawer .fact')].map(f => f.querySelector('.k').textContent + '=' + f.querySelector('.v').textContent),
    }))
    if (!/^WAN · ppp0 · W-2\.5-WAN/.test(r.sub)) throw new Error('节点副标题不是「逻辑接口 · 物理口」: ' + r.sub)
    if (!r.facts.some(x => x.includes('WAN 接口=ppp0'))) throw new Error('抽屉 WAN 接口不是 ppp0: ' + JSON.stringify(r.facts))
    if (r.facts.some(x => x.indexOf('（推断）') >= 0)) throw new Error('有宿主 role=wan 时不应标推断: ' + JSON.stringify(r.facts))
    await page.keyboard.press('Escape')
    await sleep(650)
    return r
  })

  await check('网速单位：默认 Mbps、可切 MB/s 与自动，选择写入 localStorage', async () => {
    await page.evaluate(() => { try { localStorage.removeItem('rpkg:net-topology:speed-unit') } catch (e) {} })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await sleep(700)
    const sel = await page.$('#unitSel')
    if (!sel) throw new Error('缺 #unitSel')
    const opts = await page.evaluate(() => [...document.getElementById('unitSel').options].map(o => o.value))
    if (opts.join(',') !== 'mbps,mbs,auto') throw new Error('选项异常: ' + opts)
    await page.select('#unitSel', 'mbs')
    await sleep(400)
    const mbsText = await page.evaluate(() => [...document.querySelectorAll('.kpi')].pop().querySelector('.v').textContent)
    if (!/MB\/s/.test(mbsText)) throw new Error('MB/s 未生效: ' + mbsText)
    const stored = await page.evaluate(() => localStorage.getItem('rpkg:net-topology:speed-unit'))
    if (stored !== 'mbs') throw new Error('未写入偏好: ' + stored)
    await page.evaluate(() => { try { localStorage.removeItem('rpkg:net-topology:speed-unit') } catch (e) {} })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await sleep(700)
    return { opts, mbsText: mbsText.replace(/\s+/g, ' ').trim(), stored }
  })

  await check('速率排版：KPI 数值与单位留 4px、抽屉单位 5px、终端/列表速率词距拉开', async () => {
    const r = await page.evaluate(() => {
      const dn = document.querySelector('#kpis .kpi .v.col .dn')
      const sm = dn.querySelector('small')
      const rng = document.createRange()
      const tn = dn.firstChild
      rng.setStart(tn, 0); rng.setEnd(tn, tn.textContent.length)
      const numRect = rng.getBoundingClientRect()
      const kpiGap = sm ? +(sm.getBoundingClientRect().left - numRect.right).toFixed(2) : -1
      const leafDn = document.querySelector('.leaf small .dn')
      return {
        kpiGap,
        kpiDisplay: getComputedStyle(dn).display,
        leafWs: leafDn ? getComputedStyle(leafDn).wordSpacing : '',
        leafFs: leafDn ? parseFloat(getComputedStyle(leafDn).fontSize) : 0,
      }
    })
    if (r.kpiGap < 3.5) throw new Error('KPI 数值与单位间距过小: ' + JSON.stringify(r))
    if (r.kpiDisplay !== 'flex') throw new Error('KPI 速率行未用 flex 排布: ' + r.kpiDisplay)
    if (!(parseFloat(r.leafWs) > 0)) throw new Error('终端速率行未拉开词距: ' + JSON.stringify(r))
    // 抽屉速率块单位间距 5px
    await page.click('.leaf[data-mac="a8:9c:ed:10:02:11"]')
    await sleep(700)
    const spd = await page.evaluate(() => {
      const el = document.querySelector('#drawer .spd .sp b small')
      return el ? getComputedStyle(el).marginLeft : ''
    })
    await page.keyboard.press('Escape')
    await sleep(650)
    if (spd !== '5px') throw new Error('抽屉速率单位间距异常: ' + spd)
    return { ...r, spdMargin: spd }
  })

  await check('抽屉头部向右拖拽：1:1 跟手，超过阈值后携带速度关闭', async () => {
    await page.click('.leaf[data-mac="cc:08:e0:e0:0f:ee"]')
    await sleep(700)
    const hb = await page.evaluate(() => { const r = document.querySelector('#drawer .drawer-head').getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2 } })
    await page.mouse.move(hb.x + 40, hb.y)
    await page.mouse.down()
    await page.mouse.move(hb.x + 120, hb.y, { steps: 5 })
    const dragX = await page.evaluate(() => {
      const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(document.getElementById('drawer')).transform)
      return m ? Number(m[1].split(',')[4]) : 0
    })
    await page.mouse.move(hb.x + 210, hb.y, { steps: 4 })
    await page.mouse.up()
    await sleep(850)
    const end = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, sel: document.querySelectorAll('.leaf.sel').length }))
    if (Math.abs(dragX - 80) > 14) throw new Error('拖拽未 1:1 跟手: dx=' + dragX)
    if (!end.hidden || end.sel !== 0) throw new Error(JSON.stringify(end))
    return { dragX: Math.round(dragX), end }
  })

  await check('小幅拖拽未过阈值 → 弹簧回弹复位（不关闭）', async () => {
    await page.click('.leaf[data-mac="cc:08:e0:e0:0f:ee"]')
    await sleep(700)
    const hb = await page.evaluate(() => { const r = document.querySelector('#drawer .drawer-head').getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2 } })
    await page.mouse.move(hb.x + 40, hb.y)
    await page.mouse.down()
    await page.mouse.move(hb.x + 75, hb.y, { steps: 8 })
    await sleep(100)                         // 停顿后松手 → 速度≈0
    await page.mouse.up()
    await sleep(800)
    const end = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, tf: getComputedStyle(document.getElementById('drawer')).transform, sel: document.querySelectorAll('.leaf.sel').length }))
    if (end.hidden || end.sel !== 1 || Math.abs(txy(end.tf).x) > 1.5) throw new Error(JSON.stringify(end))
    await page.keyboard.press('Escape')
    await sleep(650)
    return { settledX: Math.round(txy(end.tf).x) }
  })

  await check('缩放按钮走弹簧（可观察到中间值，最终 132%）', async () => {
    await page.click('#zoomIn')
    await sleep(70)
    const mid = await page.evaluate(() => document.getElementById('zoomPct').textContent)
    await sleep(800)
    await page.click('#zoomIn')
    await sleep(800)
    const z = await page.evaluate(() => document.getElementById('zoomPct').textContent)
    if (!(parseInt(mid, 10) > 100 && parseInt(mid, 10) < 132)) throw new Error('缩放未见弹簧中间态: ' + mid)
    if (z !== '132%') throw new Error('最终缩放异常: ' + z)
    return { mid, z }
  })

  await check('画布动量投射：快速甩动松手后继续滑行并在边界内落位', async () => {
    const box = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })
    const read = () => page.evaluate(() => {
      const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(document.getElementById('scene').style.transform) || []
      return { x: Number(m[1] || 0), y: Number(m[2] || 0) }
    })
    const pt = await emptyPoint(page)
    if (!pt) throw new Error('找不到空白画布点')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.move(pt.x - 100, pt.y, { steps: 4 })
    await page.mouse.up()
    const atRelease = await read()
    await sleep(140)
    const after = await read()
    await sleep(950)
    const settled = await read()
    if (!(after.x < atRelease.x - 3)) throw new Error('松手后未继续滑行（无动量）: ' + JSON.stringify({ atRelease, after }))
    // 边界随当前缩放比例变化（上一用例连点两次 +15%，实际 zoom=1.3225），从 transform 里读真实缩放后按实现公式核对
    const b = await page.evaluate(() => {
      const st = document.getElementById('stage'), sc = document.getElementById('scene')
      const m = /scale\(([\d.]+)\)/.exec(sc.style.transform)
      const k = m ? Number(m[1]) : 1
      const cw = sc.offsetWidth * k
      return { k, minX: cw <= st.clientWidth ? (st.clientWidth - cw) / 2 : st.clientWidth - cw }
    })
    if (settled.x < b.minX - 1.5 || settled.x > 0.6) throw new Error('落位越界: ' + JSON.stringify({ settled, bounds: b }))
    return { atRelease, after, settled }
  })

  await check('橡胶边界：放大态向边界外拖拽被阻尼，松手回弹归位；重置视图回 100%', async () => {
    const box = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })
    const read = () => page.evaluate(() => {
      const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(document.getElementById('scene').style.transform) || []
      return { x: Number(m[1] || 0), y: Number(m[2] || 0) }
    })
    await page.click('#zoomFit')
    await sleep(850)
    await page.click('#zoomIn')
    await sleep(800)
    const pt = await emptyPoint(page)
    if (!pt) throw new Error('找不到空白画布点')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.move(pt.x + 100, pt.y, { steps: 6 })
    await sleep(120)
    const mid = await read()
    await sleep(90)
    await page.mouse.up()
    await sleep(950)
    const back = await read()
    await page.click('#zoomFit')
    await sleep(900)
    const fit = await page.evaluate(() => ({ pct: document.getElementById('zoomPct').textContent, tf: document.getElementById('scene').style.transform }))
    if (!(mid.x > 4 && mid.x < 65)) throw new Error('越界拖拽未呈现橡胶阻尼: ' + JSON.stringify(mid))
    if (Math.abs(back.x) > 1) throw new Error('松手未回弹归位: ' + JSON.stringify(back))
    const norm = String(fit.tf).replace(/\s+/g, '')
    if (fit.pct !== '100%' || !/scale\(1(\.0+)?\)/.test(norm) || !/^translate3d\(0(\.0+)?px,0(\.0+)?px/.test(norm)) throw new Error('重置视图异常: ' + JSON.stringify(fit))
    return { mid, back, fit }
  })

  await check('图例气泡：点击打开，点击外部关闭', async () => {
    await page.click('#btnLegend')
    const open = await page.evaluate(() => !document.getElementById('legendPop').hidden)
    await page.mouse.click(700, 40)
    const closed = await page.evaluate(() => document.getElementById('legendPop').hidden)
    if (!open || !closed) throw new Error(JSON.stringify({ open, closed }))
    return true
  })

  await check('列表视图：21 行、点击行打开抽屉、切回拓扑', async () => {
    await page.click('#viewSeg button[data-view="list"]')
    await sleep(280)
    const r = await page.evaluate(() => ({
      rows: document.querySelectorAll('.lrow').length,
      stageHidden: document.getElementById('stage').hidden,
      zoomerHidden: getComputedStyle(document.getElementById('zoomer')).display === 'none',
    }))
    if (r.rows !== 21 || !r.stageHidden || !r.zoomerHidden) throw new Error(JSON.stringify(r))
    await page.click('.lrow')
    await sleep(750)
    const d = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, title: document.querySelector('#drawer .dtitle b').textContent }))
    if (d.hidden || !d.title) throw new Error(JSON.stringify(d))
    await page.keyboard.press('Escape')
    await sleep(700)
    await page.click('#viewSeg button[data-view="topo"]')
    await sleep(450)
    const back = await page.evaluate(() => ({ leaves: document.querySelectorAll('.leaf').length, edges: document.querySelectorAll('.edges path').length }))
    if (back.leaves !== 20 || back.edges < 15) throw new Error(JSON.stringify(back))
    return { r, d, back }
  })

  await check('自动刷新：5 秒轮询后仍保持选中态与抽屉（不重播入场动画）', async () => {
    await page.click('.leaf[data-mac="cc:08:e0:e0:0f:ee"]')
    await sleep(750)
    await sleep(5600)
    const r = await page.evaluate(() => ({
      sel: document.querySelectorAll('.leaf.sel').length,
      title: document.querySelector('#drawer .dtitle b').textContent,
      hidden: document.getElementById('drawer').hidden,
      tf: getComputedStyle(document.getElementById('drawer')).transform,
      upd: document.getElementById('heroUpd').textContent,
    }))
    if (r.sel !== 1 || r.title !== 'iPhone 17 Pro' || r.hidden || Math.abs(txy(r.tf).x) > 1.5) throw new Error(JSON.stringify(r))
    return { title: r.title, upd: r.upd }
  })

  results.push(...list)
  await page.close()
}

/* ============================ 实时链路 + 出口/终端流量（运行时 v1.1.0 新能力） ============================ */
{
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 1000 })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await sleep(1600)
  const { list, check } = checker()

  await check('SSE 实时：徽标显示「实时推送」，互联网节点与 KPI 带出口速率', async () => {
    const r = await page.evaluate(() => ({
      liveText: document.getElementById('heroLiveText').textContent,
      mode: document.getElementById('heroLive').getAttribute('data-mode'),
      wrate: document.querySelector('.node.wan .wrate') ? document.querySelector('.node.wan .wrate').textContent : '',
      kpiNote: [...document.querySelectorAll('.kpi .d')].pop().textContent,
      overflow: (() => { const d = [...document.querySelectorAll('.kpi .d')].pop(); return d.scrollWidth > d.clientWidth + 1 })(),
    }))
    if (r.liveText !== '实时推送' || r.mode !== 'on') throw new Error('未进入 SSE 实时模式: ' + JSON.stringify(r))
    if (!/↓ 24\.00 Mbps/.test(r.wrate) || !/↑ 3\.40 Mbps/.test(r.wrate)) throw new Error('互联网节点缺出口实时速率: ' + r.wrate)
    if (!/出口另计/.test(r.kpiNote) || r.overflow) throw new Error('KPI 注释异常: ' + JSON.stringify(r))
    return r
  })

  await check('出口抽屉：实时速率块 + 今日流量（下载/上传/上下行比/连接跟踪）', async () => {
    await page.evaluate(() => document.querySelector('.node.wan').click())
    await sleep(750)
    const r = await page.evaluate(() => ({
      spd: [...document.querySelectorAll('#drawer .spd .sp')].map((x) => x.textContent.replace(/\s+/g, '').trim()),
      facts: [...document.querySelectorAll('#drawer .fact')].map((f) => f.querySelector('.k').textContent + '=' + f.querySelector('.v').textContent),
    }))
    if (!r.spd.some((x) => /实时下载24\.00Mbps/.test(x)) || !r.spd.some((x) => /实时上传3\.40Mbps/.test(x))) throw new Error('出口速率块异常: ' + JSON.stringify(r.spd))
    for (const key of ['今日下载=1.35 GiB', '今日上传=114.44 MiB', '上下行比=8%', '连接跟踪=486 条']) {
      if (!r.facts.includes(key)) throw new Error('缺出口流量字段 ' + key + ': ' + JSON.stringify(r.facts))
    }
    await page.keyboard.press('Escape')
    await sleep(650)
    return { spd: r.spd }
  })

  await check('终端抽屉：今日 / 近 7 天流量区块（只对有账本条目的终端出现）', async () => {
    await page.evaluate(() => document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]').click())
    await sleep(750)
    const has = await page.evaluate(() => ({
      secs: [...document.querySelectorAll('#drawer .dsec h4')].map((x) => x.textContent.trim()),
      facts: [...document.querySelectorAll('#drawer .fact')].map((f) => f.querySelector('.k').textContent + '=' + f.querySelector('.v').textContent),
      note: [...document.querySelectorAll('#drawer .dnote')].map((x) => x.textContent).join(' | '),
    }))
    if (!has.secs.some((x) => /流量 · 今日 \/ 7 天/.test(x))) throw new Error('缺流量区块: ' + JSON.stringify(has.secs))
    for (const key of ['今日下载=314.71 MiB', '今日上传=76.29 MiB', '近 7 天合计=2.81 GiB']) {
      if (!has.facts.includes(key)) throw new Error('缺终端流量字段 ' + key + ': ' + JSON.stringify(has.facts))
    }
    if (!/统计区间 2026-12-26 至 2027-01-01/.test(has.note)) throw new Error('缺统计区间说明: ' + has.note)
    await page.keyboard.press('Escape')
    await sleep(650)
    return { secs: has.secs }
  })

  await check('SSE change 事件：收到即提示 + 立即刷新（不等 5 秒轮询）', async () => {
    // 记录前一次刷新计数，推一条 change 事件后观察是否触发 /api/topology 刷新与 toast
    await page.evaluate(() => {
      window.__fetches = []
      const of = window.fetch
      window.fetch = function (...a) { window.__fetches.push([String(a[0]), Date.now()]); return of.apply(this, a) }
    })
    const before = await page.evaluate(() => ({
      upd: document.getElementById('heroUpd').textContent,
      toastHidden: document.getElementById('toast').hidden,
      live: document.getElementById('heroLiveText').textContent,
    }))
    await sleep(1200)
    const t0 = Date.now()
    await page.evaluate(async () => {
      await fetch('/__test/sse', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Event': 'change' }, body: JSON.stringify({ type: 'change', change: 'offline', mac: 'cc:08:e0:e0:0f:ee', name: 'iPhone 17 Pro', t: Math.floor(Date.now() / 1000) }) })
    })
    await sleep(700)
    const after = await page.evaluate(() => ({
      toast: document.getElementById('toast').textContent,
      toastHidden: document.getElementById('toast').hidden,
      upd: document.getElementById('heroUpd').textContent,
      liveText: document.getElementById('heroLiveText').textContent,
      fetches: window.__fetches,
      sel: document.querySelectorAll('.leaf.sel').length,
      err: document.getElementById('banner').textContent.slice(0, 120),
    }))
    if (after.toastHidden || !/iPhone 17 Pro 离线/.test(after.toast)) throw new Error('change 事件未触发提示: ' + JSON.stringify(after))
    if (!/^更新于 [0-2] 秒前$/.test(after.upd)) throw new Error('change 事件未触发立即刷新: ' + JSON.stringify({ before, after, t0, now: Date.now() }))
    return { before, after, latencyMs: (after.fetches[1] || [0, 0])[1] - t0 }
  })

  results.push(...list)
  await page.close()
}

/* ============================ SSE 不可用（503 客户端上限等）→ 自动回退 5s 轮询 ============================ */
{
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 1000 })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    if (req.url().includes('/api/events')) {
      return req.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'sse_client_limit' }) })
    }
    req.continue()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await sleep(1800)
  const { list, check } = checker()

  await check('SSE 被拒（503 客户端上限）→ 自动回退 5 秒轮询并继续刷新', async () => {
    const r = await page.evaluate(() => ({
      liveText: document.getElementById('heroLiveText').textContent,
      mode: document.getElementById('heroLive').getAttribute('data-mode'),
      leaves: document.querySelectorAll('.leaf').length,
    }))
    if (r.mode !== 'fallback' || !/每 5 秒刷新/.test(r.liveText)) throw new Error('未回退到轮询: ' + JSON.stringify(r))
    if (r.leaves !== 20) throw new Error('回退后页面未正常渲染: ' + JSON.stringify(r))
    const upd1 = await page.evaluate(() => document.getElementById('heroUpd').textContent)
    await sleep(5600)
    const upd2 = await page.evaluate(() => document.getElementById('heroUpd').textContent)
    if (upd2 === upd1) throw new Error('回退后 5s 轮询未继续刷新: ' + upd1 + ' / ' + upd2)
    return { ...r, upd1, upd2 }
  })

  results.push(...list)
  await page.close()
}

/* ============================ 真机形态：LAN 口复用为 WAN（WAN·LAN 盲插重映射） ============================ */
{
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 1000 })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await page.setRequestInterception(true)
  let payload = null
  page.on('request', async (req) => {
    if (req.url().includes('/api/topology')) {
      if (!payload) {
        payload = await (await fetch(req.url())).json()
        payload.network.wan_iface = ''
        for (const x of payload.network.ports) x.role = x.name === 'eth4' ? 'wan' : 'lan'
        payload.devices = payload.devices.filter(d => d.interface !== 'eth4' && d.interface !== 'eth0')
        for (const d of payload.devices) {
          if (d.interface === 'eth2') d.port_label = 'E-2-LAN2'
          if (d.interface === 'eth3') d.port_label = 'E-3-LAN3'
          if (d.interface === 'eth1') d.port_label = 'E-1-LAN1'
        }
        payload.devices.push({ mac: 'aa:bb:cc:dd:ee:01', ip: '192.168.5.124', alias: 'Z4-10NT-2.5G', online: true,
          connection_type: 'wired', interface: 'eth0', port_label: 'W-2.5-WAN', link_mbps: 2500, rx_bps: 1200000, tx_bps: 400000, rate_source: 'port', signal_dbm: 0 })
      }
      req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) })
    } else req.continue()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await sleep(800)
  const { list, check } = checker()

  await check('LAN 口复用为 WAN：以宿主 role=wan 为准（eth4 / E-4-LAN4），丝印 WAN 口标为「原 WAN 口」', async () => {
    const r = await page.evaluate(() => ({
      wanSub: document.querySelector('.node.wan small').textContent,
      hero: document.getElementById('heroSub').textContent,
      nodes: [...document.querySelectorAll('.node.access .nt b')].map(x => x.textContent),
      ports: [...document.querySelectorAll('.cards .info.card')[0].querySelectorAll('.irow')].map(e => e.querySelector('.nm b').textContent + ' | ' + e.querySelector('.nm small').textContent),
    }))
    if (!/^E-4-LAN4 复用为 WAN · 1 Gbps · 已接入$/.test(r.wanSub)) throw new Error('互联网节点未按 role=wan 取 eth4: ' + r.wanSub)
    if (!/E-4-LAN4（LAN 口复用）/.test(r.hero)) throw new Error('顶栏 WAN 接口未标 LAN 口复用: ' + r.hero)
    if (!r.ports.some(x => /^E-4-LAN4 · WAN \| LAN 口复用为 WAN$/.test(x))) throw new Error('端口卡 WAN 标签异常: ' + JSON.stringify(r.ports))
    if (!r.ports.some(x => /^W-2\.5-WAN · LAN \| 原 WAN 口( · .+)?$/.test(x))) throw new Error('原 WAN 丝印口标签异常: ' + JSON.stringify(r.ports))
    // 有线分组标题按真实 LAN 端口丝印算（eth2=E-2-LAN2、eth3=E-3-LAN3 → LAN2、3），
    // 且 W-2.5-WAN 的「2」绝不参与（它已被盲插改作 LAN，不是 LAN 编号）
    if (!r.nodes.some(x => x === '有线 LAN2、3')) throw new Error('有线分组标题未按真实 LAN 端口丝印计算: ' + JSON.stringify(r.nodes))
    await page.evaluate(() => document.querySelector('.node.wan').click())
    await sleep(700)
    const facts = await page.evaluate(() => [...document.querySelectorAll('#drawer .fact')].map(f => f.querySelector('.k').textContent + '=' + f.querySelector('.v').textContent))
    if (!facts.some(x => x.includes('端口形态=LAN 口复用为 WAN'))) throw new Error('抽屉缺端口形态说明: ' + JSON.stringify(facts))
    if (!facts.some(x => x.includes('原 WAN 丝印口=W-2.5-WAN'))) throw new Error('抽屉缺原 WAN 口说明: ' + JSON.stringify(facts))
    await page.keyboard.press('Escape')
    await sleep(650)
    return r
  })

  await check('LAN 口复用为 WAN：宿主无 role=wan 时不按丝印猜口，改列候选端口', async () => {
    payload.network.wan_iface = ''
    for (const x of payload.network.ports) x.role = 'lan'
    // 通过刷新按钮强制重新拉取（mock 的 /api/topology?refresh=1 同一响应）
    await page.click('#btnRefresh')
    await sleep(900)
    const r = await page.evaluate(() => ({
      wanSub: document.querySelector('.node.wan small').textContent,
      hero: document.getElementById('heroSub').textContent,
      cands: [...document.querySelectorAll('#drawer .cand')].map(e => e.querySelector('.cn b').textContent + ' | ' + e.querySelector('.cs').textContent),
    }))
    if (!/未识别 WAN 接口/.test(r.wanSub)) throw new Error('无 role=wan 时不应按丝印猜口: ' + r.wanSub)
    await page.evaluate(() => document.querySelector('.node.wan').click())
    await sleep(700)
    const c = await page.evaluate(() => [...document.querySelectorAll('#drawer .cand')].map(e => e.querySelector('.cn b').textContent + ' | ' + e.querySelector('.cs').textContent))
    if (!c.length) throw new Error('无 role=wan 时应给出候选端口清单（真机数据里 E-4-LAN4 已连接但无终端）')
    await page.keyboard.press('Escape')
    await sleep(650)
    return { wanSub: r.wanSub, hero: r.hero, cands: c }
  })

  results.push(...list)
  await page.close()
}

/* ============================ 真机形态：同口多台 + 副路由下挂设备 interface=eth1（端口归属） ============================ */
{
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 1000 })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await page.setRequestInterception(true)
  let payload = null
  page.on('request', async (req) => {
    if (req.url().includes('/api/topology')) {
      if (!payload) {
        payload = await (await fetch(req.url())).json()
        payload.network.wan_iface = ''
        // 真机 SR7410 布局：eth0 原 WAN 丝印口被盲插改作 LAN（挂 Z4），eth4 是实际 WAN（接光猫，无设备）
        const silk = { eth0: 'W-2.5-WAN', eth1: 'E-2.5-LAN1', eth2: 'E-1-LAN2', eth3: 'E-1-LAN3', eth4: 'E-1-LAN4', eth5: 'E-1-LAN5' }
        for (const p of payload.network.ports) {
          p.port_summary = silk[p.name] || p.port_summary
          p.role = p.name === 'eth4' ? 'wan' : 'lan'
          p.link_up = true
        }
        payload.devices = payload.devices.filter(d => d.interface !== 'eth0' && d.interface !== 'eth4')
        // 同口两台 NAS（真机 port_label 都是 LAN2、interface 都是 eth2）
        const fb = payload.devices.find(d => d.interface === 'eth2')
        payload.devices.push({ ...fb, mac: 'ec:d6:8a:d2:f7:2c', alias: '飞牛FnOS N5095', ip: '192.168.5.26', hostname: 'trim' })
        // 斐讯 N1：eth3 / LAN3
        payload.devices.push({ mac: 'f2:5d:0b:c4:03:47', alias: '斐讯N1', ip: '192.168.5.200',
          connection_type: 'wired', interface: 'eth3', port_label: 'LAN3', online: true, link_mbps: 1000, rate_source: 'port' })
        // 副路由下的 Wi-Fi 插座与检测仪：宿主也把 interface 写成 eth1 + mesh_parent
        payload.devices.push({ mac: '68:ab:bc:ea:a7:bc', alias: '主卧智能马桶插座', ip: '192.168.5.21', interface: 'eth1',
          connection_type: 'wifi', wifi_band: '2.4G', mesh_parent: '晴天AX3000', mesh_parent_mac: '3c:cd:5d:aa:00:01',
          online: true, signal_dbm: -62, link_mbps: 72 })
        payload.devices.push({ mac: 'cc:b5:d1:31:ce:cb', alias: '青萍空气检测仪Lite', ip: '192.168.5.27', interface: 'eth1',
          connection_type: 'wifi', wifi_band: '2.4G', mesh_parent: '晴天AX3000', mesh_parent_mac: '3c:cd:5d:aa:00:01',
          online: true, signal_dbm: -33, link_mbps: 6000 })
        // Z4-10NT-2.5G 挂在 eth0（原 WAN 丝印口作 LAN，2.5G）
        payload.devices.push({ mac: '84:47:09:18:1c:9b', alias: 'Z4-10NT-2.5G', ip: '192.168.5.124',
          connection_type: 'wired', interface: 'eth0', port_label: 'W-2.5-WAN', link_mbps: 2500,
          rx_bps: 45009, tx_bps: 89532, rate_source: 'port', online: true })
      }
      req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) })
    } else req.continue()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await sleep(800)
  const { list, check } = checker()

  await check('端口归属：同口多台显示「A 等 N 台」，副路由下 Wi-Fi 不串到 E-2.5-LAN1，原 WAN 口带设备名', async () => {
    const r = await page.evaluate(() => ({
      ports: [...document.querySelectorAll('.cards .info.card')[0].querySelectorAll('.irow')].map(e => e.querySelector('.nm b').textContent + ' | ' + e.querySelector('.nm small').textContent),
      meshLeaves: [...document.querySelectorAll('.frow[data-row="mesh:node-1"] .leaf b')].map(x => x.textContent),
      wiredLeaves: [...document.querySelectorAll('.frow[data-row="wired"] .leaf b')].map(x => x.textContent),
      wiredTitle: [...document.querySelectorAll('.frow[data-row="wired"]')].map(x => x.querySelector('.nt b').textContent)[0] || '',
    }))
    // E-1-LAN2 上两台 NAS：副行应为「飞牛FnOS 等 2 台」
    if (!r.ports.some(x => /^E-1-LAN2 · LAN \| 飞牛FnOS 等 2 台$/.test(x))) throw new Error('同口两台设备未合并显示: ' + JSON.stringify(r.ports))
    // E-2.5-LAN1 只应显示副路由，不能出现副路由下挂的 Wi-Fi 插座
    if (!r.ports.some(x => /^E-2\.5-LAN1 · LAN \| 晴天AX3000（副路由）$/.test(x))) throw new Error('副路由下挂 Wi-Fi 串到了 E-2.5-LAN1: ' + JSON.stringify(r.ports))
    // 原 WAN 口（eth0）被改作 LAN 后，Z4 应挂在该口上
    if (!r.ports.some(x => /^W-2\.5-WAN · LAN \| 原 WAN 口 · Z4-10NT-2\.5G$/.test(x))) throw new Error('原 WAN 口未显示 Z4: ' + JSON.stringify(r.ports))
    // 副路由下的 Wi-Fi 终端应归属 Mesh 行，而非有线行
    if (!r.meshLeaves.includes('主卧智能马桶插座') || !r.meshLeaves.includes('青萍空气检测仪Lite')) throw new Error('副路由下 Wi-Fi 未归属 Mesh: ' + JSON.stringify(r.meshLeaves))
    if (r.wiredLeaves.includes('主卧智能马桶插座')) throw new Error('副路由下 Wi-Fi 串进了有线组: ' + JSON.stringify(r.wiredLeaves))
    // 有线分组标题按真实 LAN 丝印算（LAN2、LAN3；eth0 的 W-2.5-WAN 不算 LAN 编号）
    if (!/^有线 LAN2、3$/.test(r.wiredTitle)) throw new Error('有线分组标题异常: ' + r.wiredTitle)
    return { ports: r.ports, wiredTitle: r.wiredTitle, wiredLeaves: r.wiredLeaves }
  })

  results.push(...list)
  await page.close()
}

/* ============================ 窄屏：底部弹层 + 下拉关闭 ============================ */
{
  const page = await newPage(390, 844, { mobile: true })
  const { list, check } = checker()

  await check('窄屏：点击终端 → 底部弹层从下方滑入 + 遮罩 + 抓手', async () => {
    await page.evaluate(() => document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]').click())
    await sleep(40)
    const early = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, tf: getComputedStyle(document.getElementById('drawer')).transform, scrim: !document.getElementById('scrim').hidden }))
    await sleep(800)
    const late = await page.evaluate(() => {
      const dr = document.getElementById('drawer'), r = dr.getBoundingClientRect()
      return { hidden: dr.hidden, tf: getComputedStyle(dr).transform, bottom: Math.round(window.innerHeight - r.bottom), grab: getComputedStyle(document.querySelector('.grabber')).display, scrimOn: document.getElementById('scrim').classList.contains('on') }
    })
    if (early.hidden || txy(early.tf).y < 50) throw new Error('未从底部滑入: ' + JSON.stringify({ early, y: txy(early.tf).y }))
    if (late.hidden || Math.abs(txy(late.tf).y) > 1.5 || !late.scrimOn || late.grab === 'none') throw new Error(JSON.stringify(late))
    if (late.bottom < 4 || late.bottom > 14) throw new Error('弹层未贴底: ' + late.bottom)
    return { earlyY: Math.round(txy(early.tf).y), lateY: Math.round(txy(late.tf).y), bottom: late.bottom, grab: late.grab }
  })

  await check('窄屏：从抓手区域下拉超过阈值 → 动量关闭并收起遮罩', async () => {
    const g = await page.evaluate(() => { const r = document.getElementById('drawer').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 24 } })
    await page.mouse.move(g.x, g.y)
    await page.mouse.down()
    await page.mouse.move(g.x, g.y + 70, { steps: 5 })
    await page.mouse.move(g.x, g.y + 175, { steps: 4 })
    await page.mouse.up()
    await sleep(900)
    const end = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, scrimHidden: document.getElementById('scrim').hidden, sel: document.querySelectorAll('.leaf.sel').length }))
    if (!end.hidden || !end.scrimHidden || end.sel !== 0) throw new Error(JSON.stringify(end))
    return end
  })

  await check('窄屏：点遮罩关闭弹层', async () => {
    await page.evaluate(() => document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]').click())
    await sleep(800)
    await page.evaluate(() => document.getElementById('scrim').click())
    await sleep(850)
    const end = await page.evaluate(() => ({ hidden: document.getElementById('drawer').hidden, sel: document.querySelectorAll('.leaf.sel').length }))
    if (!end.hidden || end.sel !== 0) throw new Error(JSON.stringify(end))
    return end
  })

  results.push(...list)
  await page.close()
}

/* ============================ 窄屏：触摸在拓扑区可滚动（touch-action 回归） ============================ */
{
  const page = await newPage(390, 844, { mobile: true, hasTouch: true })
  const { list, check } = checker()
  const client = await page.createCDPSession()
  async function touchSwipe(x, y0, y1, steps = 16) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] })
    for (let i = 1; i <= steps; i++) {
      const y = y0 + (y1 - y0) * i / steps
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] })
      await sleep(16)
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(500)
  }

  await check('窄屏：拓扑区（.stage）不再是 touch-action:none，手指在该区域可滚动整页', async () => {
    const ta = await page.evaluate(() => getComputedStyle(document.getElementById('stage')).touchAction)
    if (ta === 'none') throw new Error('窄屏 .stage 仍是 touch-action:none（会吞掉整页滚动）: ' + ta)
    await page.evaluate(() => window.scrollTo(0, 0))
    const stageTop = await page.evaluate(() => Math.round(document.getElementById('stage').getBoundingClientRect().top + scrollY))
    // 手指从拓扑区往上滑（页面应向下滚动）
    await touchSwipe(200, 760, 240)
    const after = await page.evaluate(() => Math.round(window.scrollY))
    if (after < 200) throw new Error('在拓扑区滑动未滚动页面: scrollY=' + after + ' stageTop=' + stageTop)
    return { touchAction: ta, scrollY: after }
  })

  await check('窄屏：一路下滑可到达底部卡片（物理端口）且能回退；5s 轮询不重置滚动位置', async () => {
    const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
    // 滑到底部
    for (let i = 0; i < 12; i++) {
      const y0 = await page.evaluate(() => Math.round(window.scrollY))
      if (y0 >= maxY - 2) break
      await touchSwipe(200, 780, 260)
    }
    const bottom = await page.evaluate(() => Math.round(window.scrollY))
    if (bottom < maxY - 60) throw new Error('无法下滑到页面底部: scrollY=' + bottom + ' max=' + maxY)
    // 观察一次 5 秒轮询后位置保持不变
    await sleep(1200)
    const keep = await page.evaluate(() => Math.round(window.scrollY))
    if (Math.abs(keep - bottom) > 4) throw new Error('轮询刷新后滚动位置被改动: ' + bottom + ' → ' + keep)
    // 往下拉（手指从下往上相反方向）应能回退
    await touchSwipe(200, 300, 780)
    const back = await page.evaluate(() => Math.round(window.scrollY))
    if (back >= bottom - 40) throw new Error('底部无法回退滚动: ' + bottom + ' → ' + back)
    return { maxY, bottom, keep, back }
  })

  results.push(...list)
  await page.close()
}

/* ============================ 减弱动效 ============================ */
{
  const page = await newPage(1200, 1000, { reducedMotion: true })
  const { list, check } = checker()

  await check('prefers-reduced-motion：抽屉直显（无滑动）、流量虚线改静止实线', async () => {
    const flowAnim = await page.evaluate(() => getComputedStyle(document.querySelector('.edges path.flow')).animationName)
    await page.evaluate(() => document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]').click())
    await sleep(60)
    const r = await page.evaluate(() => ({
      hidden: document.getElementById('drawer').hidden,
      tf: getComputedStyle(document.getElementById('drawer')).transform,
      op: getComputedStyle(document.getElementById('drawer')).opacity,
    }))
    if (flowAnim !== 'none') throw new Error('flow 动画未停用: ' + flowAnim)
    if (r.hidden || Math.abs(txy(r.tf).x) > 1 || r.op !== '1') throw new Error(JSON.stringify(r))
    await page.evaluate(() => document.querySelector('#drawer .drawer-head .iconbtn').click())
    await sleep(60)
    const closed = await page.evaluate(() => document.getElementById('drawer').hidden)
    if (!closed) throw new Error('减弱动效下关闭未立即生效')
    return { flowAnim, closed }
  })

  results.push(...list)
  await page.close()
}

let failed = 0
for (const r of results) {
  console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.ok ? '' : '  => ' + r.detail))
  if (!r.ok) failed++
}
if (errors.length) { console.log('PAGE ERRORS:', errors); failed++ }
await browser.close()
console.log(failed ? ('FAILED: ' + failed + ' / ' + results.length) : ('ALL PASS (' + results.length + ')'))
process.exit(failed ? 1 : 0)
