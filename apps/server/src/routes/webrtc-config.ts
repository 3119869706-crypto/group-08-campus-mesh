import type { FastifyPluginAsync } from 'fastify'
import type { IceConfigResponse, IceServerConfig } from '@campusmesh/shared'

/**
 * Issue #11：WebRTC ICE 配置下发。
 * - 默认返回公共 STUN（仅用于本机/局域网与公网 host/srflx 候选）。
 * - 配置 TURN_URL / TURN_USERNAME / TURN_CREDENTIAL 后返回中继服务器，
 *   供严格 NAT 环境下经 TURN 连通；凭据仅在服务端读取，不下发长期密钥以外的敏感信息。
 */

export interface TurnConfig {
  turnUrl?: string
  turnUsername?: string
  turnCredential?: string
  stunUrls?: string[]
}

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302'
]

export function readTurnConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TurnConfig {
  const stunUrls = env.STUN_URLS
    ? env.STUN_URLS.split(',')
        .map(s => s.trim())
        .filter(Boolean)
    : undefined
  return {
    turnUrl: env.TURN_URL || undefined,
    turnUsername: env.TURN_USERNAME || undefined,
    turnCredential: env.TURN_CREDENTIAL || undefined,
    stunUrls
  }
}

export function createWebrtcConfigRoutes(config: TurnConfig): FastifyPluginAsync {
  return async app => {
    app.get('/webrtc/ice-config', async (): Promise<IceConfigResponse> => {
      const iceServers: IceServerConfig[] = [
        { urls: config.stunUrls && config.stunUrls.length > 0 ? config.stunUrls : DEFAULT_STUN_URLS }
      ]
      let turnConfigured = false
      if (config.turnUrl) {
        iceServers.push({
          urls: config.turnUrl,
          username: config.turnUsername,
          credential: config.turnCredential
        })
        turnConfigured = true
      }
      return { iceServers, turnConfigured }
    })
  }
}
