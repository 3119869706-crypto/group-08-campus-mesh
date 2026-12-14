import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_PERSONAS,
  PERSONA_STORAGE_KEY,
  createPersona,
  deletePersona,
  exportPersonas,
  getActivePersona,
  getDefaultPersona,
  importPersonas,
  personaStore,
  resetPersonaStoreForTests,
  setActivePersona,
  setDefaultPersona,
  updatePersona
} from '../src/lib/ai/personas'
import { buildSkillMessages } from '../src/lib/ai/skills'

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key)
    }
  })
  resetPersonaStoreForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('issue #15 人设库', () => {
  it('内置至少 10 个人设且 id 唯一', () => {
    expect(personaStore.personas.length).toBeGreaterThanOrEqual(10)
    expect(new Set(personaStore.personas.map((p) => p.id)).size).toBe(personaStore.personas.length)
    expect(getDefaultPersona().name).toBe('校园助手')
  })

  it('新增与编辑人设', () => {
    const p = createPersona({
      name: '论文导师',
      avatar: '📝',
      systemPrompt: '给出可执行的论文修改建议',
      temperature: 0.4
    })
    expect(personaStore.personas.some((x) => x.id === p.id)).toBe(true)
    updatePersona(p.id, { name: '论文导师 2', temperature: 1.2 })
    expect(personaStore.personas.find((x) => x.id === p.id)?.name).toBe('论文导师 2')
    expect(personaStore.personas.find((x) => x.id === p.id)?.temperature).toBe(1.2)
  })

  it('删除默认人设时自动切换到剩余人设', () => {
    const oldDefault = personaStore.defaultId
    const oldFirst = personaStore.personas[0]
    expect(deletePersona(oldDefault)).toBe(true)
    expect(personaStore.defaultId).toBe(personaStore.personas[0].id)
    expect(personaStore.activeId).toBe(personaStore.defaultId)
    expect(personaStore.personas[0].id).not.toBe(oldDefault)
    expect(oldFirst).toBeTruthy()
  })

  it('至少保留 1 个人设', () => {
    personaStore.personas.splice(1)
    personaStore.defaultId = personaStore.personas[0].id
    personaStore.activeId = personaStore.defaultId
    expect(deletePersona(personaStore.personas[0].id)).toBe(false)
    expect(personaStore.personas.length).toBe(1)
  })

  it('切换默认与当前人设', () => {
    const target = personaStore.personas[3]
    expect(setDefaultPersona(target.id)).toBe(true)
    expect(getDefaultPersona().id).toBe(target.id)
    expect(getActivePersona().id).toBe(target.id)
    const other = personaStore.personas[4]
    expect(setActivePersona(other.id)).toBe(true)
    expect(getActivePersona().id).toBe(other.id)
    expect(getDefaultPersona().id).toBe(target.id)
    expect(setActivePersona('missing')).toBe(false)
  })

  it('导出 JSON 含版本号，导入 merge 可去重合并', () => {
    createPersona({ name: '自定义人设', avatar: '🧪', systemPrompt: '测试提示词', temperature: 0.5 })
    const exported = JSON.parse(exportPersonas())
    expect(exported.version).toBe(1)
    expect(exported.personas.length).toBeGreaterThanOrEqual(11)
    const before = personaStore.personas.length
    const result = importPersonas(JSON.stringify(exported), 'merge')
    expect(result.added).toBe(0)
    expect(result.updated).toBeGreaterThan(0)
    expect(personaStore.personas.length).toBe(before)
  })

  it('导入 overwrite 整体覆盖并可恢复默认切换', () => {
    const payload = {
      version: 1,
      defaultId: 'b',
      activeId: 'b',
      personas: [
        { id: 'a', name: 'A', avatar: '🅰️', systemPrompt: '提示词 A', temperature: 0.2 },
        { id: 'b', name: 'B', avatar: '🅱️', systemPrompt: '提示词 B', temperature: 0.8 }
      ]
    }
    const result = importPersonas(JSON.stringify(payload), 'overwrite')
    expect(result.added).toBe(2)
    expect(personaStore.personas.map((p) => p.id)).toEqual(['a', 'b'])
    expect(personaStore.defaultId).toBe('b')
    expect(personaStore.activeId).toBe('b')
  })

  it('拒绝不支持的版本与非法 JSON', () => {
    expect(() => importPersonas('{bad json', 'merge')).toThrow('JSON 格式不正确')
    expect(() => importPersonas({ version: 99, personas: [] }, 'merge')).toThrow('不支持的人设版本')
  })

  it('达到上限后不再新增', () => {
    while (personaStore.personas.length < MAX_PERSONAS) {
      createPersona({ name: `人设${personaStore.personas.length}`, avatar: '🙂', systemPrompt: 'x', temperature: 0.5 })
    }
    expect(personaStore.personas.length).toBe(MAX_PERSONAS)
    expect(() =>
      createPersona({ name: '超出', avatar: '🙂', systemPrompt: 'x', temperature: 0.5 })
    ).toThrow('最多保存')
  })

  it('持久化到 localStorage', () => {
    const p = createPersona({ name: '持久化', avatar: '💾', systemPrompt: '保存测试', temperature: 0.6 })
    const saved = JSON.parse(window.localStorage.getItem(PERSONA_STORAGE_KEY) ?? '{}')
    expect(saved.personas.some((x: { id: string }) => x.id === p.id)).toBe(true)
  })

  it('buildSkillMessages 使用自定义人设提示词', () => {
    const messages = buildSkillMessages({
      skill: 'polish',
      scene: 'chat',
      input: '你好',
      personaName: '论文导师',
      personaPrompt: '只给论文修改建议'
    })
    expect(messages[0].content).toContain('只给论文修改建议')
    expect(messages[0].content).not.toContain('当前人设：论文导师')
  })
})
