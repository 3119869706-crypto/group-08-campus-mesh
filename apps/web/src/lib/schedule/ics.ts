import type { ScheduleData } from '@campusmesh/shared'
import { PERIOD_TIMES } from '@campusmesh/shared'
import { addDaysKey, parseWeeks, periodTime, todayKey, weeksInclude, weekRangeForWeek } from './date'

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function utcStamp(localIso: string): string {
  const date = new Date(localIso)
  if (Number.isNaN(date.getTime())) return '19700101T000000Z'
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
}

function localIso(dateKey: string, time: string): string {
  return `${dateKey}T${time}:00+08:00`
}

function alarm(reminderMinutes: number): string[] {
  if (reminderMinutes <= 0) return []
  return [
    'BEGIN:VALARM',
    `TRIGGER:-PT${Math.round(reminderMinutes)}M`,
    'ACTION:DISPLAY',
    'DESCRIPTION:CampusMesh 日程提醒',
    'END:VALARM'
  ]
}

/**
 * 导出 .ics。课程按周次拆成单次事件，活动按实际起止时间，兼容系统日历的定时提醒。
 */
export function buildIcs(schedule: ScheduleData, now: Date = new Date()): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CampusMesh//Schedule//CN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:CampusMesh 日程'
  ]
  const timestamp = utcStamp(now.toISOString())

  for (const course of schedule.courses) {
    const weeks = parseWeeks(course.weeks).slice(0, 60)
    for (const week of weeks) {
      if (!weeksInclude(course.weeks, week)) continue
      const { start: weekStart } = weekRangeForWeek(week, schedule.semesterStart)
      const dateKey = addDaysKey(weekStart, course.weekday - 1)
      const start = periodTime(course.startPeriod).start
      const end = periodTime(course.endPeriod).end
      lines.push(
        'BEGIN:VEVENT',
        `UID:${escapeIcs(course.id)}-w${week}@campusmesh`,
        `DTSTAMP:${timestamp}`,
        `DTSTART:${utcStamp(localIso(dateKey, start))}`,
        `DTEND:${utcStamp(localIso(dateKey, end))}`,
        `SUMMARY:${escapeIcs(course.title)}`,
        ...(course.location ? [`LOCATION:${escapeIcs(course.location)}`] : []),
        ...(course.teacher ? [`DESCRIPTION:${escapeIcs(`授课教师：${course.teacher}`)}`] : []),
        ...alarm(course.reminderMinutes),
        'END:VEVENT'
      )
    }
  }

  for (const activity of schedule.activities) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcs(activity.id)}@campusmesh`,
      `DTSTAMP:${timestamp}`,
      `DTSTART:${utcStamp(activity.startTime)}`,
      `DTEND:${utcStamp(activity.endTime)}`,
      `SUMMARY:${escapeIcs(activity.title)}`,
      ...(activity.location ? [`LOCATION:${escapeIcs(activity.location)}`] : []),
      ...(activity.sourceUrl ? [`DESCRIPTION:${escapeIcs(`来源：${activity.sourceUrl}`)}`] : []),
      ...alarm(activity.reminderMinutes),
      'END:VEVENT'
    )
  }

  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}

export function icsFileName(now: Date = new Date()): string {
  return `campusmesh-schedule-${todayKey(now)}.ics`
}

// 让未使用的 PERIOD_TIMES 导入在按需裁剪时仍有明确类型来源。
export const periodCount = PERIOD_TIMES.length
