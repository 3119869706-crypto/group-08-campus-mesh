/**
 * 内置 AI 人设（Issue #13：一个内置人设）。
 * 后续 #14 的翻译/润色/总结技能可在此扩展为多套 prompt 模板。
 */

export interface Persona {
  id: string
  label: string
  systemPrompt: string
}

export const DEFAULT_PERSONA_ID = 'campus-assistant'

export const PERSONAS: Record<string, Persona> = {
  [DEFAULT_PERSONA_ID]: {
    id: DEFAULT_PERSONA_ID,
    label: '校园助手',
    systemPrompt:
      '你是 CampusMesh 校园社区的助手，面向大学生用户。' +
      '回答简洁、友好、可靠，优先使用中文；不确定的信息要明确说明，不要编造。' +
      '涉及校园生活、学习方法、二课活动时给出可执行的建议。'
  }
}

export function getPersona(personaId?: string): Persona {
  if (personaId && PERSONAS[personaId]) return PERSONAS[personaId]
  return PERSONAS[DEFAULT_PERSONA_ID]
}
