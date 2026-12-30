import { chromium } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const media = process.env.DEMO_MEDIA_DIR || path.resolve(root, '..', 'demo-media')
const raw = path.join(media, 'raw')
const frames = path.join(media, 'chat-frames')
const timetable = process.env.DEMO_TIMETABLE || path.resolve(root, '..', 'timetable-sample.jpg')
rmSync(raw, { recursive: true, force: true })
rmSync(frames, { recursive: true, force: true })
mkdirSync(raw, { recursive: true })
mkdirSync(frames, { recursive: true })

// Seed the wall (demo-seed skips if posts already exist).
spawnSync('node', ['scripts/demo/demo-seed.mjs'], { cwd: root, stdio: 'inherit' })

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
const clips = []

async function flash(locator) {
  await locator.evaluate((el) => {
    el.style.outline = '4px solid #F5A623'
    el.style.outlineOffset = '2px'
    el.style.transition = 'outline 0.2s'
    setTimeout(() => {
      el.style.outline = ''
      el.style.outlineOffset = ''
    }, 900)
  })
}

async function record(label, run) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: raw, size: { width: 1280, height: 720 } }
  })
  const page = await ctx.newPage()
  const video = page.video()
  try {
    await run(page, ctx)
  } finally {
    await ctx.close()
    const file = await video.path()
    const target = path.join(raw, `${label}.webm`)
    // Playwright may already place it under a generated name; copy to a stable name.
    const fs = await import('node:fs/promises')
    await fs.copyFile(file, target)
    clips.push({ label, path: target })
  }
}

// 01 校园墙
await record('wall', async (page) => {
  await page.goto('http://127.0.0.1:5173/wall', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  const first = page.locator('.post-card').first()
  const like = first.locator('.action-btn').nth(0)
  await flash(like)
  await like.click()
  await page.waitForTimeout(900)
  const comments = first.locator('.action-btn').nth(1)
  await flash(comments)
  await comments.click()
  await page.waitForTimeout(1000)
  const more = first.locator('.more-comments')
  if (await more.count()) {
    await flash(more)
    await more.click()
    await page.waitForTimeout(1200)
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await page.waitForTimeout(800)
  const composer = page.locator('form.compose textarea')
  await composer.fill('今晚 8 点操场夜跑，一起吗？')
  await page.waitForTimeout(500)
  const publish = page.getByRole('button', { name: '发布', exact: true })
  await flash(publish)
  await publish.click()
  await page.waitForTimeout(1700)
})

// 02 二课（稳定演示：内置样例活动）
await record('activities', async (page) => {
  await page.goto('http://127.0.0.1:5173/activities', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const second = page.locator('.cat-item').nth(1)
  await flash(second)
  await second.click()
  await page.waitForTimeout(800)
  const gen = page.getByRole('button', { name: '生成总结' })
  await flash(gen)
  await gen.click()
  await page.waitForTimeout(1800)
  const vivid = page.getByRole('button', { name: '生动' })
  if (await vivid.count()) {
    await flash(vivid)
    await vivid.click()
    await page.waitForTimeout(1500)
  }
})

// 03 日程：OCR 预览、导入、AI 推荐
if (existsSync(timetable)) {
  await record('schedule', async (page) => {
    await page.goto('http://127.0.0.1:5173/schedule', { waitUntil: 'networkidle' })
    await page.waitForTimeout(1300)
    await page.setInputFiles('input[type=file]', timetable)
    await page.waitForSelector('.ocr-table', { timeout: 120000 })
    await page.waitForTimeout(1500)
    const importBtn = page.getByRole('button', { name: /导入 \d+ 门课程/ })
    await flash(importBtn)
    await importBtn.click()
    await page.waitForTimeout(1300)
    const generate = page.getByRole('button', { name: '生成推荐' })
    await page.waitForTimeout(1000)
    await flash(generate)
    await generate.click()
    await page.waitForTimeout(1800)
    const add = page.locator('.recommendation-card .mini-btn').first()
    if (await add.count()) {
      await flash(add)
      await add.click()
      await page.waitForTimeout(900)
    }
  })
}

// 03 AI 人设/技能
await record('ai', async (page) => {
  await page.goto('http://127.0.0.1:5173/ai', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: /新建人设/ }).click()
  await page.waitForTimeout(700)
  await page.getByPlaceholder('例如：论文导师').fill('答辩助手')
  await page.getByPlaceholder('描述这个人设的身份、语气、回答原则…').fill('你是课程答辩助手，回答简洁、先给结论。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.evaluate(() => window.scrollTo({ top: 760, behavior: 'smooth' }))
  await page.waitForTimeout(1000)
})

// 04 私聊：双窗口分镜（截图合成视频，保证两端同屏可读）
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const a = await ctxA.newPage()
const b = await ctxB.newPage()
await a.goto('http://127.0.0.1:5173/chat', { waitUntil: 'networkidle' })
await b.goto('http://127.0.0.1:5173/chat', { waitUntil: 'networkidle' })
const shot = async (label) => {
  await Promise.all([
    a.screenshot({ path: path.join(frames, `${label}-a.png`) }),
    b.screenshot({ path: path.join(frames, `${label}-b.png`) })
  ])
}
await shot('01-room')
await a.getByRole('button', { name: '创建房间', exact: true }).click()
await a.locator('.room-meta h2').waitFor({ timeout: 15000 })
const roomText = await a.locator('.room-meta h2').innerText()
const metaText = await a.locator('.room-meta .muted').first().innerText()
const roomId = roomText.match(/\d{6}/)?.[0]
const passcode = metaText.match(/口令\s+(\d{4})/)?.[1]
await b.getByPlaceholder('6 位数字').fill(roomId)
await b.getByPlaceholder('4 位数字').fill(passcode)
await b.getByRole('button', { name: '加入房间', exact: true }).click()
await b.waitForFunction(() => {
  const el = document.querySelector('.msg-input')
  return el && !el.disabled
}, null, { timeout: 30000 })
await a.waitForTimeout(1400)
await shot('02-joined')
await a.locator('.msg-input').fill('今晚 8 点操场夜跑，一起吗？')
await a.waitForTimeout(500)
await shot('03-typing')
await a.getByRole('button', { name: '发送', exact: true }).click()
await b.locator('.msg-list .bubble-text', { hasText: '今晚 8 点操场夜跑' }).waitFor({ timeout: 20000 })
await b.waitForTimeout(600)
await shot('04-message')
await b.locator('.msg-input').fill('可以，我提前十分钟到。')
await b.getByRole('button', { name: '发送', exact: true }).click()
await a.locator('.msg-list .bubble-text', { hasText: '提前十分钟' }).waitFor({ timeout: 20000 })
await a.waitForTimeout(700)
await shot('05-reply')
await ctxA.close()
await ctxB.close()

await browser.close()
writeFileSync(path.join(raw, 'clips.json'), JSON.stringify(clips, null, 2))
console.log('recorded clips:', clips)
console.log('chat frames:', frames)
