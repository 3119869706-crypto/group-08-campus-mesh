import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@campusmesh/shared'
import { loadAiConfig } from '../src/config/env'
import { LlmClient } from '../src/ai/llm-client'

const MESSAGES: ChatMessage[] = [{ role: 'user', content: 'hi' }]

function mockChatFetch() {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit): Promise<Response> =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
  )
}

async function headersFor(env: NodeJS.ProcessEnv): Promise<Record<string, string>> {
  const fetchMock = mockChatFetch()
  const client = new LlmClient(loadAiConfig(env), fetchMock)
  await client.chat(MESSAGES)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const init = fetchMock.mock.calls[0][1] as RequestInit
  return init.headers as Record<string, string>
}

describe('LlmClient session header', () => {
  it('sends x-opencode-session when an explicit session id is configured', async () => {
    const headers = await headersFor({
      LLM_API_KEY: 'sk-live',
      LLM_BASE_URL: 'https://api.deepseek.com/v1',
      LLM_SESSION_ID: 'ses_custom'
    })

    expect(headers['x-opencode-session']).toBe('ses_custom')
    expect(headers.Authorization).toBe('Bearer sk-live')
  })

  it('omits x-opencode-session for ordinary bases without a session id', async () => {
    const headers = await headersFor({
      LLM_API_KEY: 'sk-live',
      LLM_BASE_URL: 'https://api.deepseek.com/v1'
    })

    expect(headers).not.toHaveProperty('x-opencode-session')
    expect(headers.Authorization).toBe('Bearer sk-live')
  })

  it('auto-detects an opencode.ai base and sends x-opencode-session', async () => {
    const headers = await headersFor({
      LLM_API_KEY: 'sk-live',
      LLM_BASE_URL: 'https://opencode.ai/inference/go/openai/v1'
    })

    expect(headers['x-opencode-session']).toBe('ses_campusmesh')
  })
})
