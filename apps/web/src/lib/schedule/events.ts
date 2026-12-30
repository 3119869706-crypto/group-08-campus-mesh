import type { ScheduleData } from '@campusmesh/shared'
import {
  DAY_MS,
  addDaysKey,
  chinaMinutes,
  dateKeyOf,
  localDateTime,
  periodTime,
  todayKey,
  weekdayOfKey,
  weekNumberFor,
  weekRangeForWeek,
  weeksInclude
} from './date'

export interface ScheduleEvent {
  id: string
  kind: 'course' | 'activity'
  title: string
  location?: string
  teacher?: string
  dateKey: string
  weekday: number
  startTime: string
  endTime: string
  startPeriod?: number
  endPeriod?: number
  reminderMinutes: number
  sourceId: string
  categories?: string[]
  sourceUrl?: string
}

function courseEvent(course: ScheduleData['courses'][number], dateKey: string, week: number): ScheduleEvent {
  const start = periodTime(course.startPeriod).start
  const end = periodTime(course.endPeriod).end
  return {
    id: `course:${course.id}:${week}:${dateKey}`,
    kind: 'course',
    title: course.title,
    location: course.location,
    teacher: course.teacher,
    dateKey,
    weekday: course.weekday,
    startTime: localDateTime(dateKey, start),
    endTime: localDateTime(dateKey, end),
    startPeriod: course.startPeriod,
    endPeriod: course.endPeriod,
    reminderMinutes: course.reminderMinutes,
    sourceId: course.id
  }
}

export function eventsForWeek(schedule: ScheduleData, week: number): ScheduleEvent[] {
  const { start: weekStart, end: weekEnd } = weekRangeForWeek(week, schedule.semesterStart)
  const events: ScheduleEvent[] = []
  for (const course of schedule.courses) {
    if (!weeksInclude(course.weeks, week)) continue
    const dateKey = addDaysKey(weekStart, course.weekday - 1)
    if (dateKey <= weekEnd) events.push(courseEvent(course, dateKey, week))
  }
  for (const activity of schedule.activities) {
    const dateKey = activity.startTime.slice(0, 10)
    if (dateKey < weekStart || dateKey > weekEnd) continue
    events.push({
      id: `activity:${activity.id}`,
      kind: 'activity',
      title: activity.title,
      location: activity.location,
      dateKey,
      weekday: weekdayOfKey(dateKey),
      startTime: activity.startTime,
      endTime: activity.endTime,
      reminderMinutes: activity.reminderMinutes,
      sourceId: activity.id,
      categories: activity.categories,
      sourceUrl: activity.sourceUrl
    })
  }
  return events.sort((a, b) => a.startTime.localeCompare(b.startTime))
}

export function upcomingEvents(
  schedule: ScheduleData,
  from: Date = new Date(),
  days = 7
): ScheduleEvent[] {
  const startKey = todayKey(from)
  const fromMs = from.getTime()
  const endMs = fromMs + days * DAY_MS
  const events: ScheduleEvent[] = []
  for (let offset = 0; offset < days; offset += 1) {
    const dateKey = addDaysKey(startKey, offset)
    const week = weekNumberFor(dateKey, schedule.semesterStart)
    const weekday = weekdayOfKey(dateKey)
    for (const course of schedule.courses) {
      if (course.weekday !== weekday || !weeksInclude(course.weeks, week)) continue
      const event = courseEvent(course, dateKey, week)
      const start = Date.parse(event.startTime)
      if (start >= fromMs - 5 * 60 * 1000 && start <= endMs) events.push(event)
    }
  }
  for (const activity of schedule.activities) {
    const start = Date.parse(activity.startTime)
    if (Number.isNaN(start) || start < fromMs - 5 * 60 * 1000 || start > endMs) continue
    const dateKey = activity.startTime.slice(0, 10)
    events.push({
      id: `activity:${activity.id}`,
      kind: 'activity',
      title: activity.title,
      location: activity.location,
      dateKey,
      weekday: weekdayOfKey(dateKey),
      startTime: activity.startTime,
      endTime: activity.endTime,
      reminderMinutes: activity.reminderMinutes,
      sourceId: activity.id,
      categories: activity.categories,
      sourceUrl: activity.sourceUrl
    })
  }
  return events.sort((a, b) => a.startTime.localeCompare(b.startTime))
}

export interface LaidOutEvent extends ScheduleEvent {
  lane: number
  lanes: number
}

/** 给同一天时间重叠的事件分配列，保证周视图能并排显示。 */
export function layoutEvents(events: ScheduleEvent[]): LaidOutEvent[] {
  const byDay = new Map<string, ScheduleEvent[]>()
  for (const event of events) {
    const list = byDay.get(event.dateKey) ?? []
    list.push(event)
    byDay.set(event.dateKey, list)
  }
  const result: LaidOutEvent[] = []
  for (const dayEvents of byDay.values()) {
    const sorted = [...dayEvents].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
    const laneEnds: number[] = []
    const assignments = new Map<string, { lane: number; end: number }>()
    for (const event of sorted) {
      const start = Date.parse(event.startTime)
      const end = Date.parse(event.endTime)
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start)
      if (lane < 0) {
        lane = laneEnds.length
        laneEnds.push(end)
      } else {
        laneEnds[lane] = end
      }
      assignments.set(event.id, { lane, end })
    }
    const laneCount = Math.max(1, laneEnds.length)
    for (const event of sorted) {
      result.push({ ...event, lane: assignments.get(event.id)?.lane ?? 0, lanes: laneCount })
    }
  }
  return result.sort((a, b) => a.startTime.localeCompare(b.startTime))
}

export function conflictIds(events: ScheduleEvent[]): Set<string> {
  const conflicts = new Set<string>()
  for (let i = 0; i < events.length; i += 1) {
    for (let j = i + 1; j < events.length; j += 1) {
      const a = events[i]
      const b = events[j]
      if (a.dateKey !== b.dateKey) continue
      const aStart = Date.parse(a.startTime)
      const aEnd = Date.parse(a.endTime)
      const bStart = Date.parse(b.startTime)
      const bEnd = Date.parse(b.endTime)
      if (aStart < bEnd && aEnd > bStart) {
        conflicts.add(a.id)
        conflicts.add(b.id)
      }
    }
  }
  return conflicts
}

export interface FreeSlot {
  dateKey: string
  weekday: number
  start: string
  end: string
}

export function freeSlotsForWeek(events: ScheduleEvent[], schedule: ScheduleData, week: number): FreeSlot[] {
  const { start: weekStart } = weekRangeForWeek(week, schedule.semesterStart)
  const slots: FreeSlot[] = []
  const dayStart = 8 * 60
  const dayEnd = 22 * 60
  for (let offset = 0; offset < 7; offset += 1) {
    const dateKey = addDaysKey(weekStart, offset)
    const dayEvents = events
      .filter((event) => event.dateKey === dateKey)
      .map((event) => ({
        start: Math.max(dayStart, chinaMinutes(event.startTime)),
        end: Math.min(dayEnd, chinaMinutes(event.endTime))
      }))
      .sort((a, b) => a.start - b.start)
    let cursor = dayStart
    for (const item of dayEvents) {
      if (item.start - cursor >= 30) {
        slots.push({
          dateKey,
          weekday: weekdayOfKey(dateKey),
          start: `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`,
          end: `${String(Math.floor(item.start / 60)).padStart(2, '0')}:${String(item.start % 60).padStart(2, '0')}`
        })
      }
      cursor = Math.max(cursor, item.end)
    }
    if (dayEnd - cursor >= 30) {
      slots.push({
        dateKey,
        weekday: weekdayOfKey(dateKey),
        start: `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`,
        end: '22:00'
      })
    }
  }
  return slots
}

export function busySlots(events: ScheduleEvent[]): Array<{ start: string; end: string }> {
  return events.map((event) => ({ start: event.startTime, end: event.endTime }))
}

export function parseActivityDateKey(startTime: string): string {
  return startTime.slice(0, 10) || dateKeyOf(new Date())
}
