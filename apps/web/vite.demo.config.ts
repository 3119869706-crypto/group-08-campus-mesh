import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * 演示专用 Vite 配置：
 * 让 /api/v1/activities 直接返回空结果，前端使用内置样例活动。
 * 这样现场演示不依赖外部 RSS，也不会出现“数据源不可用”的提示；
 * 正常的 `pnpm dev` / 测试 / CI 仍然使用默认配置。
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
            items: [],
            total: 0,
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
