import { ref } from 'vue'
import { createIdentity } from '../../api'

const IDENTITY_KEY = 'campusmesh_anon_id'

/** 匿名身份：优先复用 localStorage，缺失时向服务端申请；失效后可清除重建 */
export function useWallIdentity() {
  const anonId = ref('')

  async function ensureIdentity(): Promise<string> {
    let id = localStorage.getItem(IDENTITY_KEY)
    if (!id) {
      const identity = await createIdentity()
      id = identity.anonId
      localStorage.setItem(IDENTITY_KEY, id)
    }
    anonId.value = id
    return id
  }

  function clearIdentity(): void {
    localStorage.removeItem(IDENTITY_KEY)
  }

  return { anonId, ensureIdentity, clearIdentity }
}
