import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { getPublicProfile } from '../store'
import { ProfileRequestError, registerProfile } from '../profile/identity'

/**
 * 个人资料接口。
 *
 * 安全规则（抗顶替）：
 * - 客户端只上传公开 JWK、规范化资料、ECDSA P-256 签名；私钥永不上传。
 * - 服务端由公钥重算身份特征码、用公钥验签；身份码已绑定其他公钥或其他
 *   anonId 时返回 409，拒绝顶替。
 * - 资料注册/更新（含公开/匿名模式切换）只要求有效签名与 anonId；
 *   公开资料模式下的发帖/评论还必须携带 x-anon-token（由 routes/wall.ts 强制），
 *   匿名模式写操作保持原有行为。
 * - GET /profile/:anonId 只返回公开模式（mode=public）的资料；匿名模式返回 404，
 *   避免通过公开接口泄露匿名资料内容。
 */
export const profileRoutes: FastifyPluginAsync = async (app) => {
  const handleRegister = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      return registerProfile(request.body)
    } catch (error) {
      if (error instanceof ProfileRequestError) {
        return reply.code(error.status).send({ code: error.code, message: error.message })
      }
      throw error
    }
  }

  // PUT 为主；POST 作为注册别名，便于调用方使用。
  app.put('/profile', handleRegister)
  app.post('/profile', handleRegister)

  app.get<{ Params: { anonId: string } }>('/profile/:anonId', async (request, reply) => {
    const profile = getPublicProfile(request.params.anonId)
    if (!profile) {
      return reply.code(404).send({ code: 'PROFILE_NOT_FOUND', message: '资料不存在或未公开' })
    }
    return profile
  })
}
