import {
  DEFAULT_AI_SKILL_SETTINGS,
  type AiSkillSettings,
  type SceneId,
  type SkillId
} from './skills'

/**
 * Issue #14：技能配置本地保存（刷新不丢失）。
 * 仅存浏览器 localStorage，不上传服务端；隐私模式/禁用存储时静默降级为内存默认值。
 */

const STORAGE_KEY = 'campusmesh.ai-skills.settings.v1'

const VALID_SKILLS: SkillId[] = ['translate', 'polish', 'summarize']
const VALID_SCENES: SceneId[] = ['chat', 'post']

function isSkillId(v: unknown): v is SkillId {
  return typeof v === 'string' && (VALID_SKILLS as string[]).includes(v)
}
function isSceneId(v: unknown): v is SceneId {
  return typeof v === 'string' && (VALID_SCENES as string[]).includes(v)
}

/** 把任意已解析对象合并/校正为合法设置，避免脏数据导致页面崩溃 */
export function normalizeSettings(raw: unknown): AiSkillSettings {
  const base: AiSkillSettings = { ...DEFAULT_AI_SKILL_SETTINGS }
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Record<string, unknown>
  if (isSkillId(r.lastSkill)) base.lastSkill = r.lastSkill
  if (isSceneId(r.lastScene)) base.lastScene = r.lastScene
  if (typeof r.persona === 'string') base.persona = r.persona.slice(0, 60)
  if (typeof r.model === 'string') base.model = r.model.slice(0, 80)
  if (typeof r.extra === 'string') base.extra = r.extra.slice(0, 500)
  if (typeof r.autoDraft === 'boolean') base.autoDraft = r.autoDraft
  if (typeof r.temperature === 'number' && Number.isFinite(r.temperature)) {
    base.temperature = Math.min(2, Math.max(0, r.temperature))
  }
  return base
}

export function loadAiSettings(): AiSkillSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_AI_SKILL_SETTINGS }
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_AI_SKILL_SETTINGS }
  }
}

export function saveAiSettings(settings: AiSkillSettings): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    return true
  } catch {
    // 存储不可用（隐私模式/配额满）时不阻断使用，仅本次会话生效
    return false
  }
}

export function resetAiSettings(): AiSkillSettings {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_AI_SKILL_SETTINGS }
}
