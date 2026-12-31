import {
  IDENTITY_CODE_PATTERN,
  PROFILE_FIELD_LIMITS,
  canonicalProfileJson,
  formatIdentityCode,
  profileSigningPayload,
  type ProfileMode,
  type ProfilePayload
} from '@campusmesh/shared'

// 规范化 JSON、签名载荷前缀与身份码格式化集中在 @campusmesh/shared，
// 服务端验签复用同一实现，避免两端格式漂移。这里重新导出，便于页面与测试按域引用。
export {
  IDENTITY_CODE_PATTERN,
  PROFILE_FIELD_LIMITS,
  canonicalProfileJson,
  formatIdentityCode,
  profileSigningPayload
}
export type { ProfileMode, ProfilePayload }

/** 个人资料表单值（未规范化；可选字段为空字符串）。 */
export interface ProfileFormFields {
  displayName: string
  school: string
  major: string
  grade: string
  bio: string
}

export type ProfileFieldName = keyof ProfileFormFields
export type ProfileFieldErrors = Partial<Record<ProfileFieldName, string>>
export type ProfileFormInput = Partial<Record<ProfileFieldName, string | null | undefined>>

const FIELD_LABELS: Record<ProfileFieldName, string> = {
  displayName: '昵称',
  school: '学院',
  major: '专业',
  grade: '年级',
  bio: '个人简介'
}

const OPTIONAL_FIELDS = ['school', 'major', 'grade', 'bio'] as const

function cleanText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function emptyProfileForm(): ProfileFormFields {
  return { displayName: '', school: '', major: '', grade: '', bio: '' }
}

/** 去除首尾空白；缺失/非字符串字段归一为空字符串。 */
export function normalizeProfileForm(input: ProfileFormInput): ProfileFormFields {
  return {
    displayName: cleanText(input.displayName),
    school: cleanText(input.school),
    major: cleanText(input.major),
    grade: cleanText(input.grade),
    bio: cleanText(input.bio)
  }
}

/**
 * 校验资料表单，返回按字段归类的错误；空对象表示通过。
 * 规则与服务端一致：昵称必填 1–24 字符；学院/专业/年级/简介可选且不超过各自上限。
 */
export function validateProfileForm(input: ProfileFormInput): ProfileFieldErrors {
  const fields = normalizeProfileForm(input)
  const errors: ProfileFieldErrors = {}

  if (!fields.displayName) {
    errors.displayName = '昵称不能为空'
  } else if (fields.displayName.length > PROFILE_FIELD_LIMITS.displayName) {
    errors.displayName = `昵称不能超过 ${PROFILE_FIELD_LIMITS.displayName} 个字符`
  }

  for (const field of OPTIONAL_FIELDS) {
    if (fields[field].length > PROFILE_FIELD_LIMITS[field]) {
      errors[field] = `${FIELD_LABELS[field]}不能超过 ${PROFILE_FIELD_LIMITS[field]} 个字符`
    }
  }

  return errors
}

export function hasProfileFormErrors(errors: ProfileFieldErrors): boolean {
  return Object.keys(errors).length > 0
}

/**
 * 生成参与签名的规范化资料载荷：文本已 trim，可选字段为空字符串，固定字段顺序。
 * 身份码 code 与模式 mode 也在签名范围内，因此修改模式必须重新签名。
 */
export function buildProfilePayload(input: {
  code: string
  fields: ProfileFormInput
  mode: ProfileMode
}): ProfilePayload {
  const fields = normalizeProfileForm(input.fields)
  return {
    code: input.code,
    displayName: fields.displayName,
    school: fields.school,
    major: fields.major,
    grade: fields.grade,
    bio: fields.bio,
    mode: input.mode
  }
}
