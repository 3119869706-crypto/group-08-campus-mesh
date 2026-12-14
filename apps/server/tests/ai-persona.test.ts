import { describe, expect, it } from 'vitest'
import { validateAndPrepare, AiServiceError } from '../src/ai/ai.service'

describe('AI 自定义人设（#15）', () => {
  it('无 system 消息时注入自定义 personaPrompt', () => {
    const result = validateAndPrepare({
      messages: [{ role: 'user', content: '帮我改论文' }],
      personaPrompt: '你是严格的论文导师'
    })
    expect(result.personaId).toBe('custom')
    expect(result.messages[0]).toEqual({ role: 'system', content: '你是严格的论文导师' })
  })

  it('已带 system 消息时保留调用方消息', () => {
    const result = validateAndPrepare({
      messages: [
        { role: 'system', content: '已有系统提示' },
        { role: 'user', content: '你好' }
      ],
      personaPrompt: '自定义'
    })
    expect(result.messages[0].content).toBe('已有系统提示')
    expect(result.messages).toHaveLength(2)
  })

  it('没有 personaPrompt 时回退内置校园助手', () => {
    const result = validateAndPrepare({ messages: [{ role: 'user', content: '你好' }] })
    expect(result.personaId).toBe('campus-assistant')
    expect(result.messages[0].content).toContain('CampusMesh')
  })

  it('personaPrompt 超过 2000 字被拒绝', () => {
    expect(() =>
      validateAndPrepare({
        messages: [{ role: 'user', content: '你好' }],
        personaPrompt: 'x'.repeat(2001)
      })
    ).toThrow(AiServiceError)
  })
})
