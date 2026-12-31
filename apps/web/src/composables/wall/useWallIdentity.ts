import { ref } from 'vue'
import { createIdentity } from '../../api'
import {
  clearWallIdentity,
  loadWallIdentity,
  saveWallIdentity
} from '../../lib/profile/store'

/**
 * 匿名身份：localStorage 同时保存 anonId 与 token。
 *
 * 迁移规则：旧版本只存了 campusmesh_anon_id，没有令牌。令牌只在创建时返回、无法补发，
 * 而公开资料写操作必须校验令牌，因此遇到“只有 anonId 没有 token”的旧数据时，这里会向
 * 服务端申请一个带令牌的新身份并覆盖旧值。旧 anonId 的历史帖子仍保留在服务端，但不再
 * 归入本机新身份的“我的帖子”。
 */
export function useWallIdentity() {
  const anonId = ref('')
  const token = ref('')

  async function ensureIdentity(): Promise<string> {
    let identity = loadWallIdentity()
    if (!identity) {
      const created = await createIdentity()
      identity = { anonId: created.anonId, token: created.token }
      saveWallIdentity(identity)
    }
    anonId.value = identity.anonId
    token.value = identity.token
    return identity.anonId
  }

  function clearIdentity(): void {
    clearWallIdentity()
    anonId.value = ''
    token.value = ''
  }

  return { anonId, token, ensureIdentity, clearIdentity }
}
