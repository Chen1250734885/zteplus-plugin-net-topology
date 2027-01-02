import puppeteer from 'puppeteer-core'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dest = (rel) => path.join(root, rel)
const BASE = 'http://127.0.0.1:8787/'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
})

const errors = []
async function newPage(w, h, scheme = 'dark', dpr = 1.5, mobile = false) {
  const page = await browser.newPage()
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }])
  await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('rpkg:net-topology:view'); } catch (e) {} })
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()) })
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message))
  return page
}

async function open(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => (document.fonts ? document.fonts.ready : null))
  await new Promise((r) => setTimeout(r, 900))
}

const only = process.argv.slice(2)
const tasks = new Set(only)

// 1) 暗色 · 拓扑图全页
if (!tasks.size || tasks.has('dark')) {
  const page = await newPage(1200, 1000, 'dark')
  await open(page)
  await page.screenshot({ path: dest('docs/screenshots/01-topology-dark.png'), fullPage: true })
  console.log('shot dark done')
  await page.close()
}

// 2) 浅色 · 拓扑图全页
if (!tasks.size || tasks.has('light')) {
  const page = await newPage(1200, 1000, 'light')
  await open(page)
  await page.screenshot({ path: dest('docs/screenshots/02-topology-light.png'), fullPage: true })
  console.log('shot light done')
  await page.close()
}

// 3) 暗色 · 选中终端（抽屉展开）
if (!tasks.size || tasks.has('drawer')) {
  const page = await newPage(1200, 1000, 'dark')
  await open(page)
  const ok = await page.evaluate(() => {
    const el = document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]')
    if (!el) return false
    el.click()
    return true
  })
  if (!ok) errors.push('leaf fnos not found')
  await new Promise((r) => setTimeout(r, 800))
  await page.screenshot({ path: dest('docs/screenshots/03-node-drawer.png'), fullPage: true })
  console.log('shot drawer done')
  await page.close()
}

// 4) 暗色 · 列表视图
if (!tasks.size || tasks.has('list')) {
  const page = await newPage(1200, 1000, 'dark')
  await open(page)
  await page.evaluate(() => document.querySelector('#viewSeg button[data-view="list"]').click())
  await new Promise((r) => setTimeout(r, 400))
  await page.screenshot({ path: dest('docs/screenshots/04-list-view.png'), fullPage: true })
  console.log('shot list done')
  await page.close()
}

// 5) 暗色 · Mesh 子路由详情（含挂载终端）
if (!tasks.size || tasks.has('mesh')) {
  const page = await newPage(1200, 1000, 'dark')
  await open(page)
  await page.evaluate(() => document.querySelector('.node.access[data-sel^="mesh:"]').click())
  await new Promise((r) => setTimeout(r, 800))
  await page.screenshot({ path: dest('docs/screenshots/05-mesh-detail.png'), fullPage: true })
  console.log('shot mesh done')
  await page.close()
}

// 6) 移动端 · 暗色
if (!tasks.size || tasks.has('mobile')) {
  const page = await newPage(390, 844, 'dark', 2, true)
  await open(page)
  await page.screenshot({ path: dest('docs/screenshots/06-mobile.png'), fullPage: true })
  console.log('shot mobile done')
  await page.close()
}

// 7) 窄屏 · 底部弹层（视口截图，展示遮罩 + 抓手）
if (!tasks.size || tasks.has('sheet')) {
  const page = await newPage(390, 844, 'dark', 2, true)
  await open(page)
  await page.evaluate(() => document.querySelector('.leaf[data-mac="a8:9c:ed:10:02:11"]').click())
  await new Promise((r) => setTimeout(r, 850))
  await page.screenshot({ path: dest('docs/screenshots/08-mobile-sheet.png') })
  console.log('shot sheet done')
  await page.close()
}

// 8) 暗色 · 图例气泡展开（视口截图）
if (!tasks.size || tasks.has('legend')) {
  const page = await newPage(1200, 1000, 'dark')
  await open(page)
  await page.click('#btnLegend')
  await new Promise((r) => setTimeout(r, 450))
  await page.screenshot({ path: dest('docs/screenshots/09-legend-popover.png') })
  console.log('shot legend done')
  await page.close()
}

if (errors.length) {
  console.log('---- PAGE ERRORS ----')
  errors.forEach((e) => console.log(e))
} else {
  console.log('no page errors')
}
await browser.close()
