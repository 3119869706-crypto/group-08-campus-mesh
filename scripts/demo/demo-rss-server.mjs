import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = path.resolve(here, '../../apps/server/tests/fixtures/rss_sample.xml')
const port = Number(process.env.DEMO_RSS_PORT ?? 3100)

const EMPTY_RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>CampusMesh Demo (empty)</title><link>http://127.0.0.1:${port}/</link><description>Offline demo fallback</description></channel></rss>`

createServer(async (req, res) => {
  const url = (req.url ?? '/rss.xml').split('?')[0]
  try {
    if (url === '/empty.xml') {
      res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' })
      res.end(EMPTY_RSS)
      return
    }
    const body = await readFile(fixture)
    res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' })
    res.end(body)
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(String(error))
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Demo RSS fixture: http://127.0.0.1:${port}/rss.xml (empty demo feed: /empty.xml)`)
})
