import { buildApp } from './app'
import { recomputeHotness } from './store'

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
