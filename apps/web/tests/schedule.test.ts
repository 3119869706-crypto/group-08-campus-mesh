import { describe, expect, it } from 'vitest'
import type { ScheduleData } from '@campusmesh/shared'
import {
  addDaysKey,
  chinaMinutes,
  chinaTime,
  formatChinaDateTime,
  parseWeeks,
  weekNumberFor,
  weekRangeForWeek,
  weeksInclude,
  weekdayOfKey
} from '../src/lib/schedule/date'
import {
  conflictIds,
  eventsForWeek,
  freeSlotsForWeek,
  layoutEvents,
  upcomingEvents
} from '../src/lib/schedule/events'
import { buildIcs } from '../src/lib/schedule/ics'
import { dueReminders, reminderText } from '../src/lib/schedule/reminders'

const schedule: ScheduleData = {
  semesterStart: '2026-08-31',
  interests: ['志愿公益'],
  courses: [
    {
      id: 'c1',
      title: '高等数学（工学类）',
      teacher: '白湘阳',
      location: 'W7204',
      weekday: 1,
      startPeriod: 1,
      endPeriod: 2,
      weeks: '1-18',
      reminderMinutes: 15,
      createdAt: '2026-12-01T00:00:00.000Z'
    }
  ],
  activities: [
    {
      id: 'a1',
      activityId: 'activity-1',
      title: '社区志愿服务',
      startTime: '2026-12-28T08:30:00+08:00',
      endTime: '2026-12-28T09:00:00+08:00',
      location: '社区服务中心',
      categories: ['志愿服务'],
      sourceUrl: 'https://example.test/activity',
      reminderMinutes: 60,
      addedAt: '2026-12-01T00:00:00.000Z'
    }
  ]
}

describe('schedule date helpers', () => {
  it('computes semester weeks and weekday', () => {
    expect(weekNumberFor('2026-08-31', '2026-08-31')).toBe(1)
    expect(weekNumberFor('2026-12-31', '2026-08-31')).toBe(18)
    expect(weekRangeForWeek(18, '2026-08-31')).toEqual({ start: '2026-12-28', end: '2027-01-03' })
    expect(weekdayOfKey('2026-12-31')).toBe(4)
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('parses week expressions and Beijing times', () => {
    expect(parseWeeks('1-8,10,12-14')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13, 14])
    expect(weeksInclude('1-18', 18)).toBe(true)
    expect(chinaMinutes('2026-12-28T08:30:00+08:00')).toBe(510)
    expect(chinaTime('2026-12-28T08:30:00+08:00')).toBe('08:30')
    expect(chinaMinutes('2026-12-28T00:30:00Z')).toBe(510)
    expect(formatChinaDateTime('2026-12-28T00:30:00Z')).toBe('12月28日 08:30')
  })
})

describe('schedule events', () => {
  it('merges courses and activities into one week with conflict detection', () => {
    const events = eventsForWeek(schedule, 18)
    expect(events).toHaveLength(2)
    expect(events.map((event) => event.kind).sort()).toEqual(['activity', 'course'])
    const conflicts = conflictIds(events)
    expect(conflicts.size).toBe(2)
    const laidOut = layoutEvents(events)
    expect(laidOut[0]).toMatchObject({ lane: 0, lanes: 2 })
    expect(freeSlotsForWeek(events, schedule, 18).length).toBeGreaterThan(0)
  })

  it('finds upcoming events across the current week', () => {
    const upcoming = upcomingEvents(schedule, new Date('2026-12-28T07:00:00+08:00'), 3)
    expect(upcoming.map((event) => event.title)).toEqual(['高等数学（工学类）', '社区志愿服务'])
  })
})

describe('schedule reminders', () => {
  const event = {
    id: 'reminder',
    kind: 'course' as const,
    title: '高等数学',
    dateKey: '2026-12-31',
    weekday: 4,
    startTime: '2026-12-31T10:00:00+08:00',
    endTime: '2026-12-31T11:40:00+08:00',
    reminderMinutes: 15,
    sourceId: 'c1',
    location: 'W7204'
  }

  it('triggers when the configured lead time is reached', () => {
    const early = dueReminders([event], Date.parse('2026-12-31T09:40:00+08:00'))
    const due = dueReminders([event], Date.parse('2026-12-31T09:50:00+08:00'))
    expect(early).toHaveLength(0)
    expect(due).toHaveLength(1)
    expect(reminderText(due[0], Date.parse('2026-12-31T09:50:00+08:00'))).toContain('还有 10 分钟')
  })

  it('does not trigger for a disabled reminder', () => {
    expect(dueReminders([{ ...event, reminderMinutes: 0 }], Date.parse('2026-12-31T09:59:00+08:00'))).toHaveLength(0)
  })
})

describe('schedule ICS export', () => {
  it('exports courses, activities and reminders', () => {
    const ics = buildIcs(schedule, new Date('2026-12-31T00:00:00+08:00'))
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('SUMMARY:高等数学（工学类）')
    expect(ics).toContain('SUMMARY:社区志愿服务')
    expect(ics).toContain('TRIGGER:-PT15M')
    expect(ics).toContain('TRIGGER:-PT60M')
    expect(ics).toContain('DTSTART:20261228T000000Z')
    expect(ics).toContain('END:VCALENDAR')
  })
})
