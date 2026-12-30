import { reactive, watch } from 'vue'
import type {
  ActivityItem,
  OcrCourse,
  ScheduleActivity,
  ScheduleCourse,
  ScheduleData
} from '@campusmesh/shared'
import { DEFAULT_SEMESTER_START } from '@campusmesh/shared'

const STORAGE_KEY = 'campusmesh.schedule.v1'
const DEFAULT_INTERESTS = ['志愿公益', '学术科技', '文体活动', '社会实践']

function defaultSchedule(): ScheduleData {
  return {
    semesterStart: DEFAULT_SEMESTER_START,
    interests: [...DEFAULT_INTERESTS],
    courses: [],
    activities: []
  }
}

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function loadSchedule(raw: string | null = readStorage()): ScheduleData {
  if (!raw) return defaultSchedule()
  try {
    const data = JSON.parse(raw) as Partial<ScheduleData>
    return {
      semesterStart: typeof data.semesterStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.semesterStart)
        ? data.semesterStart
        : DEFAULT_SEMESTER_START,
      interests: Array.isArray(data.interests)
        ? data.interests.filter((item): item is string => typeof item === 'string')
        : [...DEFAULT_INTERESTS],
      courses: Array.isArray(data.courses)
        ? data.courses.filter(
            (item): item is ScheduleCourse =>
              !!item &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.weekday === 'number' &&
              typeof item.startPeriod === 'number' &&
              typeof item.endPeriod === 'number'
          )
        : [],
      activities: Array.isArray(data.activities)
        ? data.activities.filter(
            (item): item is ScheduleActivity =>
              !!item &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.startTime === 'string' &&
              typeof item.endTime === 'string'
          )
        : []
    }
  } catch {
    return defaultSchedule()
  }
}

export const scheduleState = reactive<ScheduleData>(loadSchedule())

function persist(): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        semesterStart: scheduleState.semesterStart,
        interests: scheduleState.interests,
        courses: scheduleState.courses,
        activities: scheduleState.activities
      })
    )
  } catch {
    // 本地存储不可用时，本页仍可使用内存数据。
  }
}

watch(
  () => [scheduleState.semesterStart, scheduleState.interests, scheduleState.courses, scheduleState.activities],
  persist,
  { deep: true }
)

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

export function useScheduleStore() {
  return {
    state: scheduleState,
    addCourse,
    addCourses,
    updateCourse,
    removeCourse,
    addActivity,
    removeActivity,
    isActivityAdded,
    updateCourseReminder,
    updateActivityReminder
  }
}

export interface NewCourseInput extends Omit<ScheduleCourse, 'id' | 'createdAt' | 'reminderMinutes'> {
  reminderMinutes?: number
}

export function addCourse(input: NewCourseInput): ScheduleCourse {
  const course: ScheduleCourse = {
    id: newId('course'),
    title: input.title.trim(),
    teacher: input.teacher?.trim() || undefined,
    location: input.location?.trim() || undefined,
    weekday: Math.min(7, Math.max(1, Math.round(input.weekday))),
    startPeriod: Math.min(12, Math.max(1, Math.round(input.startPeriod))),
    endPeriod: Math.min(12, Math.max(1, Math.round(input.endPeriod))),
    weeks: input.weeks.trim() || '1-18',
    reminderMinutes: input.reminderMinutes ?? 15,
    createdAt: new Date().toISOString()
  }
  scheduleState.courses.push(course)
  return course
}

export function addCourses(courses: OcrCourse[]): ScheduleCourse[] {
  const added: ScheduleCourse[] = []
  for (const course of courses) {
    if (
      scheduleState.courses.some(
        (existing) =>
          existing.title === course.title &&
          existing.weekday === course.weekday &&
          existing.startPeriod === course.startPeriod &&
          existing.endPeriod === course.endPeriod
      )
    ) {
      continue
    }
    added.push(
      addCourse({
        title: course.title,
        teacher: course.teacher,
        location: course.location,
        weekday: course.weekday,
        startPeriod: course.startPeriod,
        endPeriod: course.endPeriod,
        weeks: course.weeks || '1-18',
        reminderMinutes: 15
      })
    )
  }
  return added
}

export function updateCourse(id: string, patch: Partial<Omit<ScheduleCourse, 'id' | 'createdAt'>>): void {
  const course = scheduleState.courses.find((item) => item.id === id)
  if (!course) return
  Object.assign(course, patch)
}

export function removeCourse(id: string): void {
  const index = scheduleState.courses.findIndex((item) => item.id === id)
  if (index >= 0) scheduleState.courses.splice(index, 1)
}

/** 把 ActivityItem 写入日程；重复添加返回已有记录。 */
export function addActivity(item: ActivityItem, reminderMinutes = 60): ScheduleActivity | null {
  if (!item.startTime) return null
  const existing = scheduleState.activities.find((entry) => entry.activityId === item.id)
  if (existing) return existing
  const endMs = item.endTime ? Date.parse(item.endTime) : Date.parse(item.startTime) + 2 * 60 * 60 * 1000
  const endTime = Number.isNaN(endMs)
    ? new Date(Date.parse(item.startTime) + 2 * 60 * 60 * 1000).toISOString()
    : new Date(endMs).toISOString()
  const activity: ScheduleActivity = {
    id: newId('activity'),
    activityId: item.id,
    title: item.title,
    startTime: item.startTime,
    endTime,
    location: item.location,
    categories: item.categories,
    sourceUrl: item.sourceUrl,
    reminderMinutes,
    addedAt: new Date().toISOString()
  }
  scheduleState.activities.push(activity)
  return activity
}

export function removeActivity(id: string): void {
  const index = scheduleState.activities.findIndex((item) => item.id === id)
  if (index >= 0) scheduleState.activities.splice(index, 1)
}

export function isActivityAdded(activityId: string): boolean {
  return scheduleState.activities.some((item) => item.activityId === activityId)
}

export function updateCourseReminder(id: string, minutes: number): void {
  const course = scheduleState.courses.find((item) => item.id === id)
  if (course) course.reminderMinutes = Math.max(0, Math.min(7 * 24 * 60, Math.round(minutes)))
}

export function updateActivityReminder(id: string, minutes: number): void {
  const activity = scheduleState.activities.find((item) => item.id === id)
  if (activity) activity.reminderMinutes = Math.max(0, Math.min(7 * 24 * 60, Math.round(minutes)))
}

export function resetScheduleForTests(data: ScheduleData = defaultSchedule()): void {
  scheduleState.semesterStart = data.semesterStart
  scheduleState.interests = [...data.interests]
  scheduleState.courses.splice(0, scheduleState.courses.length, ...data.courses)
  scheduleState.activities.splice(0, scheduleState.activities.length, ...data.activities)
}
