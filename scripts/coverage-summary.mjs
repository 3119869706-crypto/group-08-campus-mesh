/**
 * 把 vitest 的 coverage-summary.json 渲染成 Markdown 覆盖率表格（Issue #18）。
 * 用法：node scripts/coverage-summary.mjs
 * CI 中会写入 GITHUB_STEP_SUMMARY，在 PR 的 Actions 页面直接看到覆盖率。
 */
import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SUMMARY_PATH = resolve(process.cwd(), 'apps/server/coverage/coverage-summary.json')

const THRESHOLDS = {
  statements: 40,
  branches: 30,
  functions: 40,
  lines: 40
}

const LABELS = {
  statements: '语句',
  branches: '分支',
  functions: '函数',
  lines: '行'
}

function fail(message) {
  console.error(message)
  process.exitCode = 1
}

if (!existsSync(SUMMARY_PATH)) {
  fail(`未找到覆盖率报告：${SUMMARY_PATH}\n请先执行 pnpm --filter @campusmesh/server test:cov`)
  process.exit()
}

let summary
try {
  summary = JSON.parse(readFileSync(SUMMARY_PATH, 'utf8'))
} catch (error) {
  fail(`覆盖率报告解析失败：${error.message}`)
  process.exit()
}

const total = summary.total
if (!total) {
  fail('覆盖率报告缺少 total 字段')
  process.exit()
}

const rows = Object.keys(THRESHOLDS).map((key) => {
  const pct = total[key]?.pct ?? 0
  const limit = THRESHOLDS[key]
  const mark = pct >= limit ? '✅' : '❌'
  return `| ${LABELS[key]} | ${pct}% | ${limit}% | ${mark} |`
})

const table = [
  '### 服务端测试覆盖率',
  '',
  '| 指标 | 覆盖率 | 阈值 | 结果 |',
  '|---|---|---|---|',
  ...rows,
  ''
].join('\n')

console.log(table)

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`)
}

const failed = Object.keys(THRESHOLDS).filter((key) => (total[key]?.pct ?? 0) < THRESHOLDS[key])
if (failed.length > 0) {
  fail(`以下指标低于阈值：${failed.join(', ')}`)
}