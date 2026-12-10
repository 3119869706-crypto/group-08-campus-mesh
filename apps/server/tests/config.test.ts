import { describe, expect, it } from 'vitest'
import { loadAiConfig } from '../src/config/env'

describe('loadAiConfig', () => {
  it('falls back to safe defaults when env is empty', () => {
    const cfg = loadAiConfig({})
    expect(cfg.baseUrl).toBe('https://api.example.com/v1')
    expect(cfg.model).toBe('gpt-4o-mini')
    expect(cfg.timeoutMs).toBe(30_000)
    expect(cfg.firstTokenTimeoutMs).toBe(8_000)
    expect(cfg.rateLimitPerMin).toBe(10)
    expect(cfg.enabled).toBe(false)
  })

  it('treats placeholder keys as not configured', () => {
    expect(loadAiConfig({ LLM_API_KEY: 'sk-replace-with-real-key' }).enabled).toBe(false)
    expect(loadAiConfig({ LLM_API_KEY: 'change-me' }).enabled).toBe(false)
    expect(loadAiConfig({ LLM_API_KEY: '   ' }).enabled).toBe(false)
  })

  it('enables the AI route only for a real key', () => {
    const cfg = loadAiConfig({ LLM_API_KEY: 'sk-live-123' })
    expect(cfg.enabled).toBe(true)
    expect(cfg.apiKey).toBe('sk-live-123')
  })

  it('trims values and strips trailing slashes from base url', () => {
    const cfg = loadAiConfig({
      LLM_BASE_URL: '  https://api.deepseek.com/v1///  ',
      LLM_MODEL: '  deepseek-chat ',
      LLM_API_KEY: ' sk-abc '
    })
    expect(cfg.baseUrl).toBe('https://api.deepseek.com/v1')
    expect(cfg.model).toBe('deepseek-chat')
    expect(cfg.apiKey).toBe('sk-abc')
  })

  it('ignores non-positive or non-numeric numbers and keeps the fallback', () => {
    const cfg = loadAiConfig({
      LLM_TIMEOUT_MS: '0',
      LLM_FIRST_TOKEN_TIMEOUT_MS: '-5',
      AI_RATE_LIMIT_PER_MIN: 'abc'
    })
    expect(cfg.timeoutMs).toBe(30_000)
    expect(cfg.firstTokenTimeoutMs).toBe(8_000)
    expect(cfg.rateLimitPerMin).toBe(10)
  })

  it('accepts valid overrides and floors fractional input', () => {
    const cfg = loadAiConfig({
      LLM_TIMEOUT_MS: '1500',
      LLM_FIRST_TOKEN_TIMEOUT_MS: '3000.9',
      AI_RATE_LIMIT_PER_MIN: '30'
    })
    expect(cfg.timeoutMs).toBe(1500)
    expect(cfg.firstTokenTimeoutMs).toBe(3000)
    expect(cfg.rateLimitPerMin).toBe(30)
  })

  it('does not leak the api key into any other field', () => {
    const cfg = loadAiConfig({ LLM_API_KEY: 'sk-secret' })
    const { apiKey, ...rest } = cfg
    expect(apiKey).toBe('sk-secret')
    expect(JSON.stringify(rest)).not.toContain('sk-secret')
  })
})