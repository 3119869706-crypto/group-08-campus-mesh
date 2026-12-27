import { onScopeDispose, ref } from 'vue'

/**
 * 周期性更新的当前时间戳，用于让相对时间（如“3 分钟前”）在页面停留时自动刷新。
 * 组件卸载时自动清理定时器。
 */
export function useNow(intervalMs = 30000) {
  const now = ref(Date.now())
  const timer = setInterval(() => {
    now.value = Date.now()
  }, intervalMs)

  onScopeDispose(() => clearInterval(timer))
  return now
}
