import { buildApp } from './app'
import { loadDotEnv } from './config/load-env'
import { recomputeHotness } from './store'

// 本地 .env 只在未设置同名环境变量时生效；生产仍由部署注入真实密钥。
loadDotEnv()

const port = Number(process.env.PORT ?? 3000)
const app = buildApp()

// 每小时重算一次热度（#8 要求），unref 避免阻止进程退出
const hotnessTimer = setInterval(() => recomputeHotness(), 60 * 60 * 1000)
hotnessTimer.unref()

app
  .listen({ port, host: '0.0.0.0' })
  .then(() => {
    console.log(`CampusMesh server listening on http://localhost:${port}`)
  })
  .catch((err) => {
    app.log.error(err)
    process.exit(1)
  })
