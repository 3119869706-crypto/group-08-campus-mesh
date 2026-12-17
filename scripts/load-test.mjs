/**
 * 轻量 NFR 压测脚本：不依赖第三方库。
 * 用法：node scripts/load-test.mjs <url> [concurrency=20] [durationSeconds=10] [warmupSeconds=2]
 */
import http from 'node:http'
import { performance } from 'node:perf_hooks'

const url = process.argv[2] ?? 'http://127.0.0.1:3000/api/v1/health'
const concurrency = Number(process.argv[3] ?? 20)
const duration = Number(process.argv[4] ?? 10)
const warmup = Number(process.argv[5] ?? 2)

const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency + 4 })

function requestOnce() {
  return new Promise((resolve) => {
    const started = performance.now()
    const req = http.request(url, { agent, method: 'GET' }, (res) => {
      res.resume()
      res.on('end', () => {
        resolve({ ms: performance.now() - started, status: res.statusCode ?? 0 })
      })
    })
    req.on('error', () => resolve({ ms: performance.now() - started, status: 0 }))
    req.end()
  })
}

const latencies = []
let errors = 0
let total = 0

const warmupEnd = Date.now() + warmup * 1000
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (Date.now() < warmupEnd) await requestOnce()
  })
)

const end = Date.now() + duration * 1000
const startedAt = Date.now()
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (Date.now() < end) {
      const r = await requestOnce()
      total += 1
      latencies.push(r.ms)
      if (r.status < 200 || r.status >= 400) errors += 1
    }
  })
)
const elapsed = (Date.now() - startedAt) / 1000

latencies.sort((a, b) => a - b)
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0
const result = {
  url,
  concurrency,
  durationSeconds: Number(elapsed.toFixed(2)),
  requests: total,
  rps: Number((total / elapsed).toFixed(1)),
  errors,
  latencyMs: {
    avg: Number((latencies.reduce((s, v) => s + v, 0) / Math.max(1, latencies.length)).toFixed(2)),
    p50: Number(pct(0.5).toFixed(2)),
    p90: Number(pct(0.9).toFixed(2)),
    p95: Number(pct(0.95).toFixed(2)),
    p99: Number(pct(0.99).toFixed(2)),
    max: Number((latencies[latencies.length - 1] ?? 0).toFixed(2))
  }
}
console.log(JSON.stringify(result, null, 2))
agent.destroy()
