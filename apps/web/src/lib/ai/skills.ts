import type { ChatMessage } from '@campusmesh/shared'

/**
 * Issue #14：AI 快捷技能（翻译 / 润色 / 总结）
 * 技能模板、场景与 Prompt 构造均为纯函数，便于在组件与测试中复用。
 * 真实模型调用统一走 #13 的 POST /api/v1/ai/chat（SSE）。
 */

export type SceneId = 'chat' | 'post'

/** 内置 + 自定义技能 id（#15 支持自定义技能） */
export type SkillId = string

export interface SkillDef {
  id: SkillId
  label: string
  /** 按钮上的简短说明 */
  hint: string
  /** 结果语言/风格提示，拼进 system prompt */
  instruction: string
  /** 输入框占位提示 */
  placeholder: string
  /** 可选：技能绑定场景；为空时使用当前场景（#15） */
  scene?: SceneId
  builtin?: boolean
}

export interface SceneDef {
  id: SceneId
  label: string
  /** 该场景下结果的用途说明，用于确认区文案 */
  usage: string
  /** 场景专属 system 约束 */
  systemHint: string
}

export const SKILLS: SkillDef[] = [
  {
    id: 'translate',
    label: '翻译',
    hint: '中英互译，保留原意',
    instruction:
      '你是专业翻译。把用户输入翻译成目标语言：若原文主要是中文则译为自然地道的英文，若主要是英文则译为简体中文；只输出译文，不要添加解释或前后缀。',
    placeholder: '粘贴需要翻译的中文或英文…'
  },
  {
    id: 'polish',
    label: '润色',
    hint: '更通顺、更得体',
    instruction:
      '你是中文写作编辑。在不改变原意与事实的前提下润色用户文本，使表达更通顺、条理更清晰、语气更得体；只输出润色后的正文，不要输出修改说明。',
    placeholder: '粘贴需要润色的句子或段落…'
  },
  {
    id: 'summarize',
    label: '总结',
    hint: '提炼要点与结论',
    instruction:
      '你是信息总结助手。把用户输入压缩为条理清晰的要点：用 3-6 条短句列出核心信息，必要时给出一句话结论；使用简体中文，不要编造原文没有的内容。',
    placeholder: '粘贴需要总结的长文、聊天记录或活动要点…'
  }
]

export const SCENES: SceneDef[] = [
  {
    id: 'chat',
    label: '私聊',
    usage: '结果仅自己可见，确认后插入私聊输入框，再由你手动发送。',
    systemHint: '当前用于一对一私聊，语气自然、简短，避免过度正式。'
  },
  {
    id: 'post',
    label: '发帖',
    usage: '结果仅自己可见，确认后填入发帖正文，再由你手动发布。',
    systemHint: '当前用于校园墙/二课发帖，标题与正文清晰、友善，符合校园社区规范。'
  }
]

export function getSkill(id: SkillId): SkillDef {
  const skill = SKILLS.find(s => s.id === id)
  if (!skill) throw new Error(`未知技能: ${id}`)
  return skill
}

export function getScene(id: SceneId): SceneDef {
  const scene = SCENES.find(s => s.id === id)
  if (!scene) throw new Error(`未知场景: ${id}`)
  return scene
}

/** 判断文本主要语言，用于翻译方向提示（轻量启发式，不依赖第三方库） */
export function detectLanguage(text: string): 'zh' | 'en' | 'mixed' {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  if (cjk > 0 && latin > 0) return 'mixed'
  if (cjk > 0) return 'zh'
  if (latin > 0) return 'en'
  return 'mixed'
}

export interface BuildMessagesOptions {
  skill: SkillId
  /** 由技能库解析出的完整技能定义；传入后忽略 skill 的内置查找 */
  skillDef?: SkillDef
  scene: SceneId
  input: string
  /** 内置或自定义人设名称（用于轻量提示） */
  persona?: string
  /** 自定义人设的 system prompt（#15） */
  personaPrompt?: string
  /** 用户自定义补充要求，可选 */
  extra?: string
}

/**
 * 构造发给 /api/v1/ai/chat 的 messages。
 * system 消息组合技能指令 + 场景约束 + 可选人设；user 消息为待处理文本。
 */
export function buildSkillMessages(opts: BuildMessagesOptions): ChatMessage[] {
  const skill = opts.skillDef ?? getSkill(opts.skill)
  const scene = getScene(opts.scene)
  const langHint =
    opts.skill === 'translate'
      ? detectLanguage(opts.input) === 'en'
        ? '原文为英文，请译为简体中文。'
        : '原文为中文，请译为自然英文。'
      : ''

  const systemParts = [skill.instruction, scene.systemHint]
  if (langHint) systemParts.push(langHint)
  if (opts.personaPrompt?.trim()) systemParts.push(opts.personaPrompt.trim())
  else if (opts.persona) systemParts.push(`当前人设：${opts.persona}。`)
  if (opts.extra?.trim()) systemParts.push(`用户额外要求：${opts.extra.trim()}`)

  return [
    { role: 'system', content: systemParts.join('\n') },
    { role: 'user', content: opts.input.trim() }
  ]
}

/** 技能配置的本地持久化结构（localStorage） */
export interface AiSkillSettings {
  /** 上次选择的技能 */
  lastSkill: SkillId
  /** 上次选择的场景 */
  lastScene: SceneId
  /** 人设 id，空串表示使用服务端默认校园助手 */
  persona: string
  /** 模型名，空串表示使用服务端默认 */
  model: string
  /** 温度 0-2 */
  temperature: number
  /** 用户自定义补充要求 */
  extra: string
  /** 是否在生成后自动把结果放入草稿（始终需用户确认发送） */
  autoDraft: boolean
}

export const DEFAULT_AI_SKILL_SETTINGS: AiSkillSettings = {
  lastSkill: 'polish',
  lastScene: 'chat',
  persona: '',
  model: '',
  temperature: 0.7,
  extra: '',
  autoDraft: true
}
