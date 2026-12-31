import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadDotEnv } from '../src/config/load-env'

const KEYS = {
  plain: 'CM_LOADENV_TEST_PLAIN',
  empty: 'CM_LOADENV_TEST_EMPTY',
  equals: 'CM_LOADENV_TEST_EQUALS',
  single: 'CM_LOADENV_TEST_SINGLE',
  double: 'CM_LOADENV_TEST_DOUBLE',
  padded: 'CM_LOADENV_TEST_PADDED',
  existing: 'CM_LOADENV_TEST_EXISTING',
  commented: 'CM_LOADENV_TEST_COMMENTED',
  malformed: 'CM_LOADENV_TEST_MALFORMED',
  twoAbove: 'CM_LOADENV_TEST_TWO_ABOVE',
  parent: 'CM_LOADENV_TEST_PARENT'
} as const

const trackedKeys = new Map<string, string | undefined>()
const tempDirs: string[] = []

/** 保存这些变量的原始值并清空，测试结束后统一恢复。 */
function ownKeys(...keys: string[]): void {
  for (const key of keys) {
    if (!trackedKeys.has(key)) trackedKeys.set(key, process.env[key])
    delete process.env[key]
  }
}

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'campusmesh-load-env-'))
  tempDirs.push(dir)
  return dir
}

function writeDotEnv(dir: string, lines: string[]): string {
  const file = path.join(dir, '.env')
  writeFileSync(file, lines.join('\n'), 'utf8')
  return file
}

afterEach(() => {
  for (const [key, original] of trackedKeys) {
    if (original === undefined) delete process.env[key]
    else process.env[key] = original
  }
  trackedKeys.clear()
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('loadDotEnv', () => {
  it('loads KEY=VALUE pairs and returns the path of the loaded file', () => {
    ownKeys(KEYS.plain, KEYS.empty, KEYS.equals)
    const dir = makeTempDir()
    const file = writeDotEnv(dir, [
      `${KEYS.plain}=campusmesh`,
      `${KEYS.empty}=`,
      `${KEYS.equals}=a=b=c`
    ])

    expect(loadDotEnv(dir)).toBe(file)
    expect(process.env[KEYS.plain]).toBe('campusmesh')
    expect(process.env[KEYS.empty]).toBe('')
    expect(process.env[KEYS.equals]).toBe('a=b=c')
  })

  it('ignores comments, blank lines, and lines without a key', () => {
    ownKeys(KEYS.plain, KEYS.commented, KEYS.malformed)
    const dir = makeTempDir()
    writeDotEnv(dir, [
      '# full-line comment',
      '   # indented comment',
      '',
      '   ',
      `# ${KEYS.commented}=should-not-load`,
      `${KEYS.malformed}`,
      '=missing-key',
      `${KEYS.plain}=loaded`
    ])

    expect(loadDotEnv(dir)).toBe(path.join(dir, '.env'))
    expect(process.env[KEYS.plain]).toBe('loaded')
    expect(process.env[KEYS.commented]).toBeUndefined()
    expect(process.env[KEYS.malformed]).toBeUndefined()
  })

  it('supports single- and double-quoted values and trims surrounding whitespace', () => {
    ownKeys(KEYS.single, KEYS.double, KEYS.padded)
    const dir = makeTempDir()
    writeDotEnv(dir, [
      `${KEYS.single}='single quoted value'`,
      `${KEYS.double}="double quoted value"`,
      `  ${KEYS.padded} =  padded value  `
    ])

    expect(loadDotEnv(dir)).toBe(path.join(dir, '.env'))
    expect(process.env[KEYS.single]).toBe('single quoted value')
    expect(process.env[KEYS.double]).toBe('double quoted value')
    expect(process.env[KEYS.padded]).toBe('padded value')
  })

  it('does not override variables that already exist in process.env', () => {
    ownKeys(KEYS.existing)
    process.env[KEYS.existing] = 'from-process'
    const dir = makeTempDir()
    writeDotEnv(dir, [`${KEYS.existing}=from-file`])

    expect(loadDotEnv(dir)).toBe(path.join(dir, '.env'))
    expect(process.env[KEYS.existing]).toBe('from-process')
  })

  it('returns undefined when no .env exists in cwd or nearby parents', () => {
    const dir = makeTempDir()
    const nested = path.join(dir, 'nested', 'deep')
    mkdirSync(nested, { recursive: true })

    expect(loadDotEnv(nested)).toBeUndefined()
  })

  it('finds a .env two directories above the cwd', () => {
    ownKeys(KEYS.twoAbove)
    const dir = makeTempDir()
    const nested = path.join(dir, 'nested', 'deep')
    mkdirSync(nested, { recursive: true })
    writeDotEnv(dir, [`${KEYS.twoAbove}=from-two-above`])

    expect(loadDotEnv(nested)).toBe(path.join(dir, '.env'))
    expect(process.env[KEYS.twoAbove]).toBe('from-two-above')
  })

  it('finds a .env in the immediate parent directory', () => {
    ownKeys(KEYS.parent)
    const dir = makeTempDir()
    const nested = path.join(dir, 'nested', 'deep')
    mkdirSync(nested, { recursive: true })
    writeDotEnv(path.join(dir, 'nested'), [`${KEYS.parent}=from-parent`])

    expect(loadDotEnv(nested)).toBe(path.join(dir, 'nested', '.env'))
    expect(process.env[KEYS.parent]).toBe('from-parent')
  })
})
