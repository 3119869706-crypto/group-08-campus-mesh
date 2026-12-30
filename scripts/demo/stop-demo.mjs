import { existsSync, readFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const stateFile = path.join(root, '.demo', 'pids.json')

function kill(pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch { /* ignore */ } }
  }
}

if (existsSync(stateFile)) {
  try {
    for (const item of JSON.parse(readFileSync(stateFile, 'utf8'))) {
      console.log(`停止 ${item.label} (pid ${item.pid})`)
      kill(item.pid)
    }
  } catch (error) {
    console.error('读取演示进程失败:', error.message)
  }
  rmSync(stateFile, { force: true })
}

// 兜底：如果用户直接关闭了启动窗口，按端口清理残留的演示进程。
if (process.platform === 'win32') {
  const ps = `$ports=@(3000,5173,3100); ` +
    `$pids = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ` +
    `Where-Object { $ports -contains $_.LocalPort } | Select-Object -ExpandProperty OwningProcess -Unique; ` +
    `$pids | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }`
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true
  })
}

console.log('演示环境已停止。')
