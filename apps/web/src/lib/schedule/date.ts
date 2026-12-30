import { PERIOD_TIMES } from '@campusmesh/shared'

export const DAY_MS = 24 * 60 * 60 * 1000

export function parseDateKey(value: string): { year: number; month: number; day: number } {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return { year: 1970, month: 1, day: 1 }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

export function dateKeyOf(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayKey(now: Date = new Date()): string {
  return dateKeyOf(now)
}

function utcDayNumber(dateKey: string): number {
  const { year, month, day } = parseDateKey(dateKey)
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS)
}

export function addDaysKey(dateKey: string, days: number): string {
  const { year, month, day } = parseDateKey(dateKey)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

/** 1=星期一 ... 7=星期日 */
export function weekdayOfKey(dateKey: string): number {
  const { year, month, day } = parseDateKey(dateKey)
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return dayOfWeek === 0 ? 7 : dayOfWeek
}

export function weekNumberFor(dateKey: string, semesterStart: string): number {
  return Math.floor((utcDayNumber(dateKey) - utcDayNumber(semesterStart)) / 7) + 1
}

export function weekStartKey(dateKey: string, semesterStart: string): string {
  const week = weekNumberFor(dateKey, semesterStart)
  return addDaysKey(semesterStart, (week - 1) * 7)
}

export function weekRangeForWeek(week: number, semesterStart: string): { start: string; end: string } {
  const start = addDaysKey(semesterStart, (week - 1) * 7)
  return { start, end: addDaysKey(start, 6) }
}

export function formatShortDate(dateKey: string): string {
  const { month, day } = parseDateKey(dateKey)
  return `${month}月${day}日`
}

export function formatWeekday(weekday: number): string {
  return ['一', '二', '三', '四', '五', '六', '日'][weekday - 1] ?? '?'
}

export function periodTime(period: number): { start: string; end: string } {
  const item = PERIOD_TIMES.find((entry) => entry.period === period) ?? PERIOD_TIMES[0]
  return { start: item.start, end: item.end }
}

export function localDateTime(dateKey: string, time: string): string {
  return `${dateKey}T${time}:00+08:00`
}

/** 将任意 ISO 时间换算成校历使用的北京时间（UTC+8）分钟数。 */
export function chinaMinutes(iso: string): number {
  const value = Date.parse(iso)
  if (Number.isNaN(value)) return 0
  const date = new Date(value + 8 * 60 * 60 * 1000)
  return date.getUTCHours() * 60 + date.getUTCMinutes()
}

export function chinaTime(iso: string): string {
  return minutesToTime(chinaMinutes(iso))
}

export function chinaDateKey(iso: string): string {
  const value = Date.parse(iso)
  if (Number.isNaN(value)) return iso.slice(0, 10)
  const date = new Date(value + 8 * 60 * 60 * 1000)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function formatChinaDateTime(iso: string): string {
  const date = new Date(Date.parse(iso))
  if (Number.isNaN(date.getTime())) return ''
  const china = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  const month = china.getUTCMonth() + 1
  const day = china.getUTCDate()
  return `${month}月${day}日 ${String(china.getUTCHours()).padStart(2, '0')}:${String(china.getUTCMinutes()).padStart(2, '0')}`
}

export function parseWeeks(expression: string): number[] {
  const weeks = new Set<number>()
  for (const part of expression.split(',')) {
    const value = part.trim()
    if (!value) continue
    const range = value.split('-').map((item) => Number(item.trim()))
    if (range.length === 2 && Number.isFinite(range[0]) && Number.isFinite(range[1])) {
      const min = Math.max(1, Math.min(range[0], range[1]))
      const max = Math.min(60, Math.max(range[0], range[1]))
      for (let week = min; week <= max; week += 1) weeks.add(week)
    } else if (range.length === 1 && Number.isFinite(range[0])) {
      const week = Math.min(60, Math.max(1, range[0]))
      weeks.add(week)
    }
  }
  return [...weeks].sort((a, b) => a - b)
}

export function weeksInclude(expression: string, week: number): boolean {
  return parseWeeks(expression).includes(week)
}

export function timeToMinutes(time: string): number {
  const match = time.match(/^(\d{1,2}):(\d{2})/)
  if (!match) return 0
  return Number(match[1]) * 60 + Number(match[2])
}

export function minutesToTime(minutes: number): string {
  const safe = Math.max(0, Math.min(24 * 60, Math.round(minutes)))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}
