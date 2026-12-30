import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
process.chdir(root)

const liveRss = process.argv.includes('--live-rss')
const noBrowser = process.argv.includes('--no-browser')
const ports = { server: 3000, web: 5173, rss: 3100 }
const api = `http://127.0.0.1:${ports.server}/api/v1`
const webUrl = `http://127.0.0.1:${ports.web}`
const children = []

function runSync(command, args, options = {}) {
  return spawnSync(command, args, { stdio: 'inherit', ...options })
}

function findPnpm() {
  const direct = runSync('pnpm', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' })
  if (direct.status === 0) return 'pnpm'
  const corepack = runSync('corepack', ['pnpm', '--version'], {
    stdio: 'ignore',
    shell: process.platform === 'win32'
  })
  if (corepack.status === 0) return 'corepack pnpm'
  console.error('未找到 pnpm/corepack。请先安装 Node.js 20+，然后运行: corepack enable')
  process.exit(1)
}

const pnpm = findPnpm()
if (!existsSync(path.join(root, 'node_modules'))) {
  console.log('首次运行，正在安装依赖（可能需要几分钟）...')
  const install = spawnSync(pnpm, ['install', '--frozen-lockfile'], {
    cwd: root,
    stdio: 'inherit',
    shell: true
  })
  if (install.status !== 0) process.exit(install.status ?? 1)
}

async function up(url, timeoutMs = 1200) {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    return res.ok
  } catch {
    return false
  }
}

function start(label, command, env = {}) {
  console.log(`[demo] 启动 ${label}: ${command}`)
  const child = spawn(command, {
    cwd: root,
    shell: true,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    windowsHide: true
  })
  children.push({ label, child })
  child.on('exit', (code) => {
    if (code && code !== 0) console.log(`[demo] ${label} 退出，code=${code}`)
  })
  return child
}

async function wait(url, label, timeoutMs = 60000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await up(url)) {
      console.log(`[demo] ${label} 就绪`)
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 600))
  }
  console.error(`[demo] ${label} 启动超时: ${url}`)
  return false
}

async function openBrowser(url) {
  if (noBrowser) return
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
  }
}

function savePids() {
  const dir = path.join(root, '.demo')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, 'pids.json'),
    JSON.stringify(children.map(({ label, child }) => ({ label, pid: child.pid })), null, 2)
  )
}

function killTree(pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try { process.kill(-pid, 'SIGTERM') } catch { /* ignore */ }
  }
}

let stopping = false
function stop() {
  if (stopping) return
  stopping = true
  for (const { child } of children) killTree(child.pid)
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

if (!(await up(`${api}/health`))) {
  const rssUp = await up(`http://127.0.0.1:${ports.rss}/empty.xml`)
  if (!rssUp) {
    start('演示 RSS 服务', 'node scripts/demo/demo-rss-server.mjs', { DEMO_RSS_PORT: String(ports.rss) })
  }
  const rssPath = liveRss ? 'rss.xml' : 'empty.xml'
  start(
    'API 服务',
    `${pnpm} --filter @campusmesh/server exec tsx src/index.ts`,
    {
      PORT: String(ports.server),
      ACTIVITIES_RSS_URL: `http://127.0.0.1:${ports.rss}/${rssPath}`
    }
  )
}

if (!(await up(webUrl))) {
  start(
    '前端 Vite',
    `${pnpm} --filter @campusmesh/web exec vite --config vite.demo.config.ts --host 127.0.0.1 --port ${ports.web}`
  )
}

const apiOk = await wait(`${api}/health`, 'API', 60000)
const webOk = await wait(webUrl, 'Web', 60000)
if (!apiOk || !webOk) {
  for (const { child } of children) killTree(child.pid)
  process.exit(1)
}

const seed = runSync('node', ['scripts/demo/demo-seed.mjs'], { cwd: root, stdio: 'inherit' })
if (seed.status !== 0) console.warn('[demo] 种子数据失败；可继续手动演示')

savePids()
const guide = path.join(root, 'docs', 'demo', '演示剧本.html')
const guideUrl = 'file:///' + guide.replace(/\\/g, '/')
await openBrowser(`${webUrl}/wall`)
if (existsSync(guide)) setTimeout(() => openBrowser(guideUrl), 800)

console.log('')
console.log('============================================================')
console.log(' CampusMesh 演示环境已启动')
console.log(`  校园墙:   ${webUrl}/wall`)
console.log(`  私聊:     ${webUrl}/chat   （另开一个 InPrivate 窗口做双端）`)
console.log(`  二课:     ${webUrl}/activities`)
console.log(`  AI 配置:  ${webUrl}/ai`)
console.log('  停止:     双击“停止演示.cmd”，或在本窗口按 Ctrl+C')
console.log('============================================================')
console.log('')

setInterval(() => {}, 1 << 30)
