import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Minimal .env loader for local development.
 *
 * Supports KEY=value, comments, blank lines and single/double quoted values.
 * Existing process.env values win, so deployment secrets still override files.
 * It checks the current working directory and up to two parent directories so
 * `pnpm --filter @campusmesh/server dev` can find a repo-root .env.
 */
export function loadDotEnv(cwd: string = process.cwd()): string | undefined {
  const candidates = [
    path.resolve(cwd, '.env'),
    path.resolve(cwd, '../../.env'),
    path.resolve(cwd, '../.env')
  ]
  const file = candidates.find((candidate) => existsSync(candidate))
  if (!file) return undefined
  const content = readFileSync(file, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const index = line.indexOf('=')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    let value = line.slice(index + 1).trim()
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1)
    }
    if (key && process.env[key] === undefined) process.env[key] = value
  }
  return file
}
