import { describe, expect, it } from 'vitest'
import Fastify from 'fastify'
import { createWebrtcConfigRoutes, readTurnConfigFromEnv } from '../src/routes/webrtc-config'

async function buildApp(config: Parameters<typeof createWebrtcConfigRoutes>[0]) {
  const app = Fastify()
  await app.register(createWebrtcConfigRoutes(config))
  return app
}

describe('GET /api/v1/webrtc/ice-config', () => {
  it('returns public STUN by default and marks TURN absent', async () => {
    const app = await buildApp({})
    const res = await app.inject({ method: 'GET', url: '/webrtc/ice-config' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.turnConfigured).toBe(false)
    expect(Array.isArray(body.iceServers)).toBe(true)
    expect(body.iceServers[0].urls).toBeInstanceOf(Array)
    expect(body.iceServers[0].urls.length).toBeGreaterThan(0)
    await app.close()
  })

  it('returns TURN server with credentials when configured', async () => {
    const app = await buildApp({
      turnUrl: 'turn:turn.example.com:3478',
      turnUsername: 'user',
      turnCredential: 'pass'
    })
    const res = await app.inject({ method: 'GET', url: '/webrtc/ice-config' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.turnConfigured).toBe(true)
    const turn = body.iceServers.find((s: { urls: string }) => String(s.urls).includes('turn:'))
    expect(turn).toBeTruthy()
    expect(turn.username).toBe('user')
    expect(turn.credential).toBe('pass')
    await app.close()
  })

  it('uses custom STUN urls when provided', async () => {
    const app = await buildApp({ stunUrls: ['stun:stun.local:3478'] })
    const res = await app.inject({ method: 'GET', url: '/webrtc/ice-config' })
    const body = res.json()
    expect(body.iceServers[0].urls).toEqual(['stun:stun.local:3478'])
    await app.close()
  })

  it('reads TURN config from environment', () => {
    const env = {
      TURN_URL: 'turn:env:3478',
      TURN_USERNAME: 'u',
      TURN_CREDENTIAL: 'p',
      STUN_URLS: 'stun:a:1, stun:b:2'
    } as NodeJS.ProcessEnv
    const cfg = readTurnConfigFromEnv(env)
    expect(cfg.turnUrl).toBe('turn:env:3478')
    expect(cfg.stunUrls).toEqual(['stun:a:1', 'stun:b:2'])
  })
})
