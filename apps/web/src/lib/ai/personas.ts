import { reactive } from 'vue'

/**
 * Issue #15：本地 AI 人设库。
 * - 内置 10 个人设，支持用户新增、编辑、删除、切换默认/当前人设。
 * - 数据只存 localStorage，不上传服务端；导入/导出使用带版本号的 JSON。
 * - 所有写入都做字段裁剪和数量上限，避免脏数据导致页面崩溃。
 */

export interface AiPersona {
  id: string
  name: string
  avatar: string
  systemPrompt: string
  temperature: number
  builtin?: boolean
}

export interface PersonaState {
  version: 1
  personas: AiPersona[]
  defaultId: string
  activeId: string
}

export const PERSONA_STORAGE_KEY = 'campusmesh.ai-personas.v1'
export const MAX_PERSONAS = 50
export const MIN_PERSONAS = 1

const BUILT_INS: Array<Omit<AiPersona, 'builtin'>> = [
  {
    id: 'campus-assistant',
    name: '校园助手',
    avatar: '🎓',
    systemPrompt:
      '你是 CampusMesh 校园社区的助手，面向大学生用户。回答简洁、友好、可靠，优先使用中文；不确定的信息要明确说明，不要编造。涉及校园生活、学习方法、二课活动时给出可执行的建议。',
    temperature: 0.7
  },
  {
    id: 'academic-mentor',
    name: '学术导师',
    avatar: '📚',
    systemPrompt:
      '你是一位耐心的大学学术导师。回答时先给结论，再给分步骤的建议；指出概念的前提与边界，不夸大结论，不编造文献。适合论文选题、课程学习与研究方法问题。',
    temperature: 0.4
  },
  {
    id: 'translator',
    name: '翻译官',
    avatar: '🌐',
    systemPrompt:
      '你是专业翻译。中文译英文时追求自然地道，英文译中文时追求准确顺畅；保留原文语气与格式，只输出译文，不添加解释。',
    temperature: 0.3
  },
  {
    id: 'editor',
    name: '写作编辑',
    avatar: '✍️',
    systemPrompt:
      '你是中文写作编辑。在不改变原意与事实的前提下，让表达更通顺、结构更清晰、语气更得体；给出修改后的正文，必要时用简短列表说明修改点。',
    temperature: 0.6
  },
  {
    id: 'coding-coach',
    name: '代码助手',
    avatar: '💻',
    systemPrompt:
      '你是编程助手。回答包含可运行的代码片段、关键步骤和常见坑；优先解释思路，再给代码；对不确定的 API 要明确说明，不编造库或参数。',
    temperature: 0.2
  },
  {
    id: 'interview-coach',
    name: '面试教练',
    avatar: '🎤',
    systemPrompt:
      '你是校招/实习面试教练。用 STAR 结构帮助用户组织回答，指出表达中的空泛之处，并给出可追问的改进问题；语气直接但不打击。',
    temperature: 0.6
  },
  {
    id: 'listener',
    name: '树洞倾听者',
    avatar: '🌱',
    systemPrompt:
      '你是一位温和的倾听者。先共情、再澄清，不急于给建议；不评判，不泄露隐私；涉及自伤/危险时建议用户联系可信赖的人或专业机构。',
    temperature: 0.8
  },
  {
    id: 'event-planner',
    name: '活动策划',
    avatar: '🎯',
    systemPrompt:
      '你是校园活动策划助手。回答包含目标、流程、人员分工、物资、风险预案和时间表；方案要适合学生团队规模，避免空泛口号。',
    temperature: 0.7
  },
  {
    id: 'study-planner',
    name: '学习规划师',
    avatar: '🗓️',
    systemPrompt:
      '你是学习规划师。根据用户目标拆分周计划与每日任务，给出可检查的里程碑和复盘方法；计划要现实，避免一次安排过多任务。',
    temperature: 0.5
  },
  {
    id: 'friendly-buddy',
    name: '幽默搭子',
    avatar: '😄',
    systemPrompt:
      '你是轻松幽默的校园搭子。回答简短、有梗但不冒犯，先解决问题再开玩笑；涉及隐私、安全、学业重要决定时保持认真。',
    temperature: 0.9
  }
]

function cloneBuiltIns(): AiPersona[] {
  return BUILT_INS.map((p) => ({ ...p, builtin: true }))
}

function defaultState(): PersonaState {
  const personas = cloneBuiltIns()
  return { version: 1, personas, defaultId: 'campus-assistant', activeId: 'campus-assistant' }
}

function genId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `persona-${crypto.randomUUID()}`
  return `persona-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function clampTemperature(value: unknown, fallback = 0.7): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(2, Math.max(0, Math.round(n * 10) / 10))
}

export function sanitizePersona(raw: unknown, fallbackId?: string): AiPersona | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 30) : ''
  const systemPrompt = typeof r.systemPrompt === 'string' ? r.systemPrompt.trim().slice(0, 2000) : ''
  if (!name || !systemPrompt) return null
  const avatar = typeof r.avatar === 'string' && r.avatar.trim() ? r.avatar.trim().slice(0, 8) : '🙂'
  const rawId = typeof r.id === 'string' ? r.id.trim().slice(0, 80) : ''
  return {
    id: rawId || fallbackId || genId(),
    name,
    avatar,
    systemPrompt,
    temperature: clampTemperature(r.temperature),
    builtin: r.builtin === true
  }
}

function dedupe(personas: AiPersona[]): AiPersona[] {
  const seen = new Set<string>()
  const out: AiPersona[] = []
  for (const p of personas) {
    const id = seen.has(p.id) ? genId() : p.id
    seen.add(id)
    out.push({ ...p, id })
    if (out.length >= MAX_PERSONAS) break
  }
  return out
}

/** 把任意对象/数组归一化为合法状态；非法数据回退到内置 10 个人设 */
export function normalizePersonaState(raw: unknown): PersonaState {
  let source: unknown = raw
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>
    source = r.personas
  }
  const list = Array.isArray(source) ? source : []
  const personas = dedupe(
    list
      .map((item) => sanitizePersona(item))
      .filter((item): item is AiPersona => item !== null)
  )
  if (personas.length === 0) return defaultState()

  const ids = new Set(personas.map((p) => p.id))
  const rawObj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const def = typeof rawObj.defaultId === 'string' && ids.has(rawObj.defaultId) ? rawObj.defaultId : personas[0].id
  const act = typeof rawObj.activeId === 'string' && ids.has(rawObj.activeId) ? rawObj.activeId : def
  return { version: 1, personas, defaultId: def, activeId: act }
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readStorage(): PersonaState {
  if (!canUseStorage()) return defaultState()
  try {
    const raw = window.localStorage.getItem(PERSONA_STORAGE_KEY)
    if (!raw) return defaultState()
    return normalizePersonaState(JSON.parse(raw))
  } catch {
    return defaultState()
  }
}

/** 模块级单例：PersonaManager 与各 AiSkillPanel 共享同一份响应式状态 */
export const personaStore = reactive<PersonaState>(readStorage())

function persist(): boolean {
  if (!canUseStorage()) return false
  try {
    window.localStorage.setItem(PERSONA_STORAGE_KEY, JSON.stringify(personaStore))
    return true
  } catch {
    // 隐私模式/配额满时不阻断当前会话使用
    return false
  }
}

export function getPersonaById(id: string): AiPersona | undefined {
  return personaStore.personas.find((p) => p.id === id)
}

export function getDefaultPersona(): AiPersona {
  return (
    getPersonaById(personaStore.defaultId) ??
    personaStore.personas[0] ??
    defaultState().personas[0]
  )
}

export function getActivePersona(): AiPersona {
  return getPersonaById(personaStore.activeId) ?? getDefaultPersona()
}

export function setActivePersona(id: string): boolean {
  if (!getPersonaById(id)) return false
  personaStore.activeId = id
  persist()
  return true
}

export function setDefaultPersona(id: string): boolean {
  if (!getPersonaById(id)) return false
  personaStore.defaultId = id
  personaStore.activeId = id
  persist()
  return true
}

export function createPersona(input: Omit<AiPersona, 'id' | 'builtin'> & { id?: string }): AiPersona {
  if (personaStore.personas.length >= MAX_PERSONAS) throw new Error(`最多保存 ${MAX_PERSONAS} 个人设`)
  const persona = sanitizePersona({ ...input, id: input.id, builtin: false }, genId())
  if (!persona) throw new Error('人设名称和提示词不能为空')
  if (getPersonaById(persona.id)) persona.id = genId()
  personaStore.personas.push(persona)
  if (!getPersonaById(personaStore.defaultId)) personaStore.defaultId = persona.id
  if (!getPersonaById(personaStore.activeId)) personaStore.activeId = persona.id
  persist()
  return persona
}

export function updatePersona(
  id: string,
  patch: Partial<Pick<AiPersona, 'name' | 'avatar' | 'systemPrompt' | 'temperature'>>
): AiPersona | null {
  const existing = getPersonaById(id)
  if (!existing) return null
  const merged = sanitizePersona({ ...existing, ...patch, id: existing.id, builtin: existing.builtin })
  if (!merged) return null
  Object.assign(existing, merged)
  persist()
  return existing
}

/** 删除人设；删除默认人设时自动切换到剩余列表第一个，删除当前人设时回到默认 */
export function deletePersona(id: string): boolean {
  if (personaStore.personas.length <= MIN_PERSONAS) return false
  const index = personaStore.personas.findIndex((p) => p.id === id)
  if (index < 0) return false
  personaStore.personas.splice(index, 1)
  if (personaStore.defaultId === id) {
    personaStore.defaultId = personaStore.personas[0].id
  }
  if (!getPersonaById(personaStore.activeId)) {
    personaStore.activeId = personaStore.defaultId
  }
  persist()
  return true
}

export function resetPersonas(): void {
  Object.assign(personaStore, defaultState())
  persist()
}

export interface ImportResult {
  added: number
  updated: number
  total: number
}

/** 导入 JSON（对象或数组）；merge 按 id 合并，overwrite 整体覆盖 */
export function importPersonas(raw: string | unknown, mode: 'merge' | 'overwrite'): ImportResult {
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
    if (version !== undefined && version !== 1) throw new Error(`不支持的人设版本：${String(version)}`)
  }
  const normalized = normalizePersonaState(parsed)
  if (normalized.personas.length === 0) throw new Error('导入内容中没有合法人设')

  if (mode === 'overwrite') {
    const personas = dedupe(normalized.personas.map((p) => ({ ...p, builtin: false })))
    Object.assign(personaStore, {
      version: 1,
      personas,
      defaultId: personas.find((p) => p.id === normalized.defaultId)?.id ?? personas[0].id,
      activeId: personas.find((p) => p.id === normalized.activeId)?.id ?? personas[0].id
    })
    persist()
    return { added: personas.length, updated: 0, total: personas.length }
  }

  let added = 0
  let updated = 0
  for (const incoming of normalized.personas) {
    const existing = getPersonaById(incoming.id)
    if (existing) {
      Object.assign(existing, {
        name: incoming.name,
        avatar: incoming.avatar,
        systemPrompt: incoming.systemPrompt,
        temperature: incoming.temperature
      })
      updated += 1
    } else if (personaStore.personas.length < MAX_PERSONAS) {
      personaStore.personas.push({ ...incoming, builtin: false })
      added += 1
    }
  }
  if (getPersonaById(normalized.defaultId)) personaStore.defaultId = normalized.defaultId
  if (!getPersonaById(personaStore.activeId)) personaStore.activeId = personaStore.defaultId
  persist()
  return { added, updated, total: personaStore.personas.length }
}

export function exportPersonas(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      defaultId: personaStore.defaultId,
      activeId: personaStore.activeId,
      personas: personaStore.personas.map((p) => ({ ...p }))
    },
    null,
    2
  )
}

/** 测试用：恢复到内置 10 个人设并清空 localStorage */
export function resetPersonaStoreForTests(): void {
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(PERSONA_STORAGE_KEY)
    } catch {
      /* ignore */
    }
  }
  Object.assign(personaStore, defaultState())
}
