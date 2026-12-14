import { reactive } from 'vue'
import { SKILLS, type SceneId, type SkillDef } from './skills'

/**
 * Issue #15：本地 AI 技能库。
 * 内置翻译/润色/总结，支持自定义技能（指令模板、适用场景、提示）的
 * 新增/编辑/删除与 JSON 导入导出；只保存在浏览器，不上传服务端。
 */

export const SKILL_STORAGE_KEY = 'campusmesh.ai-skills.v1'
export const MAX_SKILLS = 50
export const MIN_SKILLS = 1

export interface SkillState {
  version: 1
  skills: SkillDef[]
}

function cloneBuiltins(): SkillDef[] {
  return SKILLS.map((s) => ({ ...s, builtin: true }))
}

function defaultState(): SkillState {
  return { version: 1, skills: cloneBuiltins() }
}

function genId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `skill-${crypto.randomUUID()}`
  return `skill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function sanitizeSkill(raw: unknown, fallbackId?: string): SkillDef | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const label = typeof r.label === 'string' ? r.label.trim().slice(0, 30) : ''
  const instruction = typeof r.instruction === 'string' ? r.instruction.trim().slice(0, 2000) : ''
  if (!label || !instruction) return null
  const scene: SceneId | undefined = r.scene === 'chat' || r.scene === 'post' ? r.scene : undefined
  return {
    id: (typeof r.id === 'string' && r.id.trim().slice(0, 80)) || fallbackId || genId(),
    label,
    hint: typeof r.hint === 'string' ? r.hint.trim().slice(0, 80) : '',
    instruction,
    placeholder: typeof r.placeholder === 'string' ? r.placeholder.trim().slice(0, 100) : '',
    ...(scene ? { scene } : {}),
    builtin: r.builtin === true
  }
}

function dedupe(skills: SkillDef[]): SkillDef[] {
  const seen = new Set<string>()
  const out: SkillDef[] = []
  for (const s of skills) {
    const id = seen.has(s.id) ? genId() : s.id
    seen.add(id)
    out.push({ ...s, id })
    if (out.length >= MAX_SKILLS) break
  }
  return out
}

export function normalizeSkillState(raw: unknown): SkillState {
  const source = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? (raw as Record<string, unknown>).skills
      : undefined
  const skills = dedupe(
    (Array.isArray(source) ? source : [])
      .map((s) => sanitizeSkill(s))
      .filter((s): s is SkillDef => s !== null)
  )
  return { version: 1, skills: skills.length ? skills : defaultState().skills }
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readStorage(): SkillState {
  if (!canUseStorage()) return defaultState()
  try {
    const raw = window.localStorage.getItem(SKILL_STORAGE_KEY)
    if (!raw) return defaultState()
    return normalizeSkillState(JSON.parse(raw))
  } catch {
    return defaultState()
  }
}

export const skillStore = reactive<SkillState>(readStorage())

function persist(): boolean {
  if (!canUseStorage()) return false
  try {
    window.localStorage.setItem(SKILL_STORAGE_KEY, JSON.stringify(skillStore))
    return true
  } catch {
    return false
  }
}

export function getSkillById(id: string): SkillDef | undefined {
  return skillStore.skills.find((s) => s.id === id)
}

export function getDefaultSkill(): SkillDef {
  return skillStore.skills[0] ?? defaultState().skills[0]
}

export function createSkill(
  input: Omit<SkillDef, 'id' | 'builtin'> & { id?: string }
): SkillDef {
  if (skillStore.skills.length >= MAX_SKILLS) throw new Error(`最多保存 ${MAX_SKILLS} 个技能`)
  const skill = sanitizeSkill({ ...input, id: input.id, builtin: false }, genId())
  if (!skill) throw new Error('技能名称和指令模板不能为空')
  if (getSkillById(skill.id)) skill.id = genId()
  skillStore.skills.push(skill)
  persist()
  return skill
}

export function updateSkill(
  id: string,
  patch: Partial<Pick<SkillDef, 'label' | 'hint' | 'instruction' | 'placeholder' | 'scene'>>
): SkillDef | null {
  const existing = getSkillById(id)
  if (!existing) return null
  const merged = sanitizeSkill({ ...existing, ...patch, id: existing.id, builtin: existing.builtin })
  if (!merged) return null
  Object.assign(existing, merged)
  persist()
  return existing
}

export function deleteSkill(id: string): boolean {
  if (skillStore.skills.length <= MIN_SKILLS) return false
  const index = skillStore.skills.findIndex((s) => s.id === id)
  if (index < 0) return false
  skillStore.skills.splice(index, 1)
  persist()
  return true
}

export function resetSkills(): void {
  Object.assign(skillStore, defaultState())
  persist()
}

export interface SkillImportResult {
  added: number
  updated: number
  total: number
}

export function importSkills(raw: string | unknown, mode: 'merge' | 'overwrite'): SkillImportResult {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('JSON 格式不正确')
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const version = (parsed as Record<string, unknown>).version
    if (version !== undefined && version !== 1) throw new Error(`不支持的技能版本：${String(version)}`)
  }
  const normalized = normalizeSkillState(parsed)
  if (normalized.skills.length === 0) throw new Error('导入内容中没有合法技能')

  if (mode === 'overwrite') {
    const skills = dedupe(normalized.skills.map((s) => ({ ...s, builtin: false })))
    Object.assign(skillStore, { version: 1, skills })
    persist()
    return { added: skills.length, updated: 0, total: skills.length }
  }

  let added = 0
  let updated = 0
  for (const incoming of normalized.skills) {
    const existing = getSkillById(incoming.id)
    if (existing) {
      Object.assign(existing, {
        label: incoming.label,
        hint: incoming.hint,
        instruction: incoming.instruction,
        placeholder: incoming.placeholder,
        ...(incoming.scene ? { scene: incoming.scene } : {})
      })
      updated += 1
    } else if (skillStore.skills.length < MAX_SKILLS) {
      skillStore.skills.push({ ...incoming, builtin: false })
      added += 1
    }
  }
  persist()
  return { added, updated, total: skillStore.skills.length }
}

export function exportSkills(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      skills: skillStore.skills.map((s) => ({ ...s }))
    },
    null,
    2
  )
}

export function resetSkillStoreForTests(): void {
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(SKILL_STORAGE_KEY)
    } catch {
      /* ignore */
    }
  }
  Object.assign(skillStore, defaultState())
}
