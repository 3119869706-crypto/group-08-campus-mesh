import { describe, expect, it } from 'vitest'
import {
  PROFILE_SIGNING_CONTEXT,
  canonicalProfileJson,
  formatIdentityCode,
  profileSigningPayload,
  type ProfilePayload
} from '@campusmesh/shared'
import {
  buildProfilePayload,
  hasProfileFormErrors,
  normalizeProfileForm,
  validateProfileForm
} from '../src/lib/profile/payload'

const base: ProfilePayload = {
  code: 'CM-ABCD-EF01-2345',
  displayName: '林同学',
  school: '计算机信息工程学院',
  major: '软件工程',
  grade: '2024 级',
  bio: '喜欢开源',
  mode: 'public'
}

describe('规范资料载荷 canonical payload', () => {
  it('serializes keys in the fixed order with no whitespace', () => {
    expect(canonicalProfileJson(base)).toBe(
      '{"code":"CM-ABCD-EF01-2345","displayName":"林同学","school":"计算机信息工程学院","major":"软件工程","grade":"2024 级","bio":"喜欢开源","mode":"public"}'
    )
  })

  it('prefixes the canonical JSON with the CampusMeshProfile:v1 domain separator', () => {
    expect(PROFILE_SIGNING_CONTEXT).toBe('CampusMeshProfile:v1\n')
    expect(profileSigningPayload(base)).toBe(
      'CampusMeshProfile:v1\n' + canonicalProfileJson(base)
    )
  })

  it('changes the signed payload when fields or mode change, but code stays the input code', () => {
    const changedName: ProfilePayload = { ...base, displayName: '另一个昵称' }
    const changedMode: ProfilePayload = { ...base, mode: 'anonymous' }

    expect(profileSigningPayload(changedName)).not.toBe(profileSigningPayload(base))
    expect(profileSigningPayload(changedMode)).not.toBe(profileSigningPayload(base))
    expect(changedName.code).toBe(base.code)
    expect(changedMode.code).toBe(base.code)

    // 字段顺序固定：即使 mode 变了，key 顺序也不变
    const parsed = JSON.parse(canonicalProfileJson(changedMode)) as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual([
      'code',
      'displayName',
      'school',
      'major',
      'grade',
      'bio',
      'mode'
    ])
    expect(parsed.mode).toBe('anonymous')
  })

  it('escapes JSON special characters deterministically', () => {
    const tricky: ProfilePayload = { ...base, bio: '引号"与\n换行\\反斜杠' }
    const json = canonicalProfileJson(tricky)
    expect(json).toContain('"bio":"引号\\"与\\n换行\\\\反斜杠"')
    expect(JSON.parse(json).bio).toBe(tricky.bio)
  })
})

describe('身份特征码格式化', () => {
  it('formats the first 12 hex chars of the digest as CM-XXXX-XXXX-XXXX', () => {
    expect(formatIdentityCode('a1b2c3d4e5f60708')).toBe('CM-A1B2-C3D4-E5F6')
    expect(formatIdentityCode('A1B2C3D4E5F60708')).toBe('CM-A1B2-C3D4-E5F6')
  })

  it('rejects digests shorter than 12 hex chars or containing non-hex characters', () => {
    expect(() => formatIdentityCode('a1b2c3d4e5f6')).not.toThrow()
    expect(() => formatIdentityCode('a1b2c3d4e5f')).toThrow('INVALID_DIGEST_HEX')
    expect(() => formatIdentityCode('zzzzzzzzzzzz')).toThrow('INVALID_DIGEST_HEX')
    expect(() => formatIdentityCode('')).toThrow('INVALID_DIGEST_HEX')
  })
})

describe('资料表单校验与规范化', () => {
  it('trims text and fills missing optional fields with empty strings', () => {
    expect(
      normalizeProfileForm({
        displayName: '  林同学 ',
        school: ' 计算机学院 ',
        major: null,
        grade: undefined,
        bio: ' 简介 '
      })
    ).toEqual({
      displayName: '林同学',
      school: '计算机学院',
      major: '',
      grade: '',
      bio: '简介'
    })
  })

  it('requires a non-empty display name of at most 24 chars', () => {
    const empty = validateProfileForm({ displayName: '   ' })
    expect(empty.displayName).toBe('昵称不能为空')
    expect(hasProfileFormErrors(empty)).toBe(true)

    expect(validateProfileForm({ displayName: '名'.repeat(24) })).toEqual({})
    const tooLong = validateProfileForm({ displayName: '名'.repeat(25) })
    expect(tooLong.displayName).toContain('24')
    expect(hasProfileFormErrors(tooLong)).toBe(true)
  })

  it('enforces optional field limits (school/major 40, grade 20, bio 200)', () => {
    expect(
      validateProfileForm({
        displayName: '林同学',
        school: '学'.repeat(40),
        major: '专'.repeat(40),
        grade: '级'.repeat(20),
        bio: '简'.repeat(200)
      })
    ).toEqual({})

    const errors = validateProfileForm({
      displayName: '林同学',
      school: '学'.repeat(41),
      major: '专'.repeat(41),
      grade: '级'.repeat(21),
      bio: '简'.repeat(201)
    })
    expect(Object.keys(errors).sort()).toEqual(['bio', 'grade', 'major', 'school'])
  })

  it('builds a normalized signed payload including code and mode', () => {
    const payload = buildProfilePayload({
      code: 'CM-0000-1111-2222',
      fields: {
        displayName: '  林同学 ',
        school: undefined,
        major: ' 软件工程 ',
        grade: '',
        bio: ' 简介 '
      },
      mode: 'anonymous'
    })
    expect(payload).toEqual({
      code: 'CM-0000-1111-2222',
      displayName: '林同学',
      school: '',
      major: '软件工程',
      grade: '',
      bio: '简介',
      mode: 'anonymous'
    })
    // 同一身份码下，公开/匿名模式生成不同签名载荷
    const publicPayload = buildProfilePayload({
      code: payload.code,
      fields: payload,
      mode: 'public'
    })
    expect(profileSigningPayload(publicPayload)).not.toBe(profileSigningPayload(payload))
    expect(publicPayload.code).toBe(payload.code)
  })
})
