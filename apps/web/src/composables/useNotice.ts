import { ref } from 'vue'

/** 顶部轻提示：默认 3 秒后自动消失，重复调用会重置计时 */
export function useNotice(duration = 3000) {
  const notice = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined

  function showNotice(msg: string) {
    notice.value = msg
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      notice.value = ''
    }, duration)
  }

  return { notice, showNotice }
}
