import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'

const url = 'http://127.0.0.1:5173/chat'
const browserPaths = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
]
const browser = browserPaths.find((item) => existsSync(item))

function open(args) {
  spawn(browser, args, { detached: true, stdio: 'ignore' }).unref()
}

if (process.platform === 'win32' && browser) {
  const incognito = browser.toLowerCase().includes('msedge') ? '--inprivate' : '--incognito'
  open([url])
  setTimeout(() => open([incognito, url]), 600)
  console.log('已打开两个私聊窗口：普通窗口 + InPrivate/无痕窗口。')
  console.log('窗口 A 点“创建房间”，把房间号/口令发给窗口 B；B 加入后两边互发消息。')
} else {
  console.log('请手动打开两个浏览器窗口（一个无痕）访问:', url)
}
