import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_SKILLS,
  SKILL_STORAGE_KEY,
  createSkill,
  deleteSkill,
  exportSkills,
  getDefaultSkill,
  importSkills,
  resetSkillStoreForTests,
  skillStore,
  updateSkill
} from '../src/lib/ai/skill-store'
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
  resetSkillStoreForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('issue #15 技能库', () => {
  it('内置翻译/润色/总结三个技能', () => {
    expect(skillStore.skills.length).toBe(3)
    expect(getDefaultSkill().id).toBe('translate')
    expect(skillStore.skills.map((s) => s.label)).toEqual(['翻译', '润色', '总结'])
  })

  it('新增、编辑、删除技能', () => {
    const s = createSkill({
      label: '面试问答',
      hint: '按 STAR 结构优化',
      instruction: '用 STAR 结构重写回答。',
      placeholder: '粘贴面试回答…',
      scene: 'chat'
    })
    expect(skillStore.skills.some((x) => x.id === s.id)).toBe(true)
    updateSkill(s.id, { label: '面试问答 2', scene: 'post' })
    const found = skillStore.skills.find((x) => x.id === s.id)
    expect(found?.label).toBe('面试问答 2')
    expect(found?.scene).toBe('post')
    expect(deleteSkill(s.id)).toBe(true)
    expect(skillStore.skills.some((x) => x.id === s.id)).toBe(false)
  })

  it('至少保留 1 个技能', () => {
    skillStore.skills.splice(1)
    expect(deleteSkill(skillStore.skills[0].id)).toBe(false)
    expect(skillStore.skills.length).toBe(1)
  })

  it('导出/导入 merge 与 overwrite', () => {
    createSkill({
      label: '周报',
      hint: '总结本周',
      instruction: '把要点整理为周报。',
      placeholder: '输入本周事项…'
    })
    const exported = JSON.parse(exportSkills())
    expect(exported.version).toBe(1)
    expect(exported.skills.length).toBe(4)
    const merge = importSkills(JSON.stringify(exported), 'merge')
    expect(merge.added).toBe(0)
    expect(merge.updated).toBeGreaterThan(0)
    const overwrite = importSkills(
      JSON.stringify({
        version: 1,
        skills: [{ id: 'only', label: '唯一', instruction: '只输出唯一结果' }]
      }),
      'overwrite'
    )
    expect(overwrite.total).toBe(1)
    expect(skillStore.skills[0].id).toBe('only')
  })

  it('拒绝非法 JSON 与不支持的版本', () => {
    expect(() => importSkills('{bad', 'merge')).toThrow('JSON 格式不正确')
    expect(() => importSkills({ version: 2, skills: [] }, 'merge')).toThrow('不支持的技能版本')
  })

  it('达到上限后不再新增', () => {
    while (skillStore.skills.length < MAX_SKILLS) {
      createSkill({
        label: `技能${skillStore.skills.length}`,
        hint: '',
        instruction: 'x',
        placeholder: ''
      })
    }
    expect(skillStore.skills.length).toBe(MAX_SKILLS)
    expect(() =>
      createSkill({ label: '超出', hint: '', instruction: 'x', placeholder: '' })
    ).toThrow('最多保存')
  })

  it('持久化到 localStorage', () => {
    const s = createSkill({ label: '持久化', hint: '', instruction: '保存', placeholder: '' })
    const saved = JSON.parse(window.localStorage.getItem(SKILL_STORAGE_KEY) ?? '{}')
    expect(saved.skills.some((x: { id: string }) => x.id === s.id)).toBe(true)
  })

  it('buildSkillMessages 使用自定义技能定义与场景', () => {
    const s = createSkill({
      label: '面试问答',
      hint: '',
      instruction: '用 STAR 结构重写回答。',
      placeholder: '',
      scene: 'chat'
    })
    const messages = buildSkillMessages({
      skill: s.id,
      skillDef: s,
      scene: 'chat',
      input: '我组织了一次活动'
    })
    expect(messages[0].content).toContain('STAR')
    expect(messages[0].content).toContain('私聊')
  })
})
