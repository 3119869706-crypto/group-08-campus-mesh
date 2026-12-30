import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

const demoItems = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../scripts/demo/demo-activities.json', import.meta.url)), 'utf8')
) as unknown[]

/**
 * 演示专用 Vite 配置：让 /api/v1/activities 返回本仓库 scripts/demo/demo-activities.json
 * 中的未来演示活动，不依赖外部 RSS；正常 pnpm dev / 测试 / CI 不受影响。
 */
const demoActivities = (): Plugin => ({
  name: 'campusmesh-demo-activities',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = (req.url ?? '').split('?')[0]
      if (req.method === 'GET' && url === '/api/v1/activities') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(
          JSON.stringify({
            items: demoItems,
            total: demoItems.length,
            stale: false,
            fetchedAt: new Date().toISOString()
          })
        )
        return
      }
      next()
    })
  }
})

export default defineConfig({
  plugins: [vue(), demoActivities()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/ws': { target: 'ws://localhost:3000', changeOrigin: true, ws: true }
    }
  }
})
