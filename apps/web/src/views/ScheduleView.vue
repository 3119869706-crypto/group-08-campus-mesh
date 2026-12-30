<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import type {
  ActivityItem,
  OcrCourse,
  ScheduleActivity,
  ScheduleCourse,
  ScheduleRecommendation
} from '@campusmesh/shared'
import { ApiRequestError, fetchActivitiesApi, generateWeeklyPlanApi, ocrTimetableApi, recommendActivitiesApi } from '../api'
import { useNow } from '../composables/useNow'
import { buildIcs, icsFileName } from '../lib/schedule/ics'
import {
  addDaysKey,
  chinaDateKey,
  chinaTime,
  formatChinaDateTime,
  formatShortDate,
  formatWeekday,
  periodTime,
  todayKey,
  weekNumberFor,
  weekRangeForWeek,
  weeksInclude
} from '../lib/schedule/date'
import {
  busySlots as toBusySlots,
  conflictIds,
  eventsForWeek,
  freeSlotsForWeek,
  layoutEvents,
  upcomingEvents,
  type LaidOutEvent
} from '../lib/schedule/events'
import {
  canUseBrowserNotifications,
  requestNotificationPermission
} from '../lib/schedule/reminders'
import { addCourse, addCourses, removeActivity, removeCourse, useScheduleStore, type NewCourseInput } from '../lib/schedule/store'

const { state: schedule, addActivity, isActivityAdded } = useScheduleStore()
const now = useNow(30_000)
const DAY_START_MIN = 8 * 60
const DAY_END_MIN = 22 * 60
const HOUR_PX = 56
const CALENDAR_HEIGHT = ((DAY_END_MIN - DAY_START_MIN) / 60) * HOUR_PX
const HOURS = Array.from({ length: 14 }, (_, index) => `${String(index + 8).padStart(2, '0')}:00`)
const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const INTEREST_OPTIONS = ['志愿公益', '学术科技', '文体活动', '社会实践', '思想成长', '技能特长']
const REMINDER_OPTIONS = [
  { value: 0, label: '不提醒' },
  { value: 5, label: '提前 5 分钟' },
  { value: 15, label: '提前 15 分钟' },
  { value: 30, label: '提前 30 分钟' },
  { value: 60, label: '提前 1 小时' },
  { value: 120, label: '提前 2 小时' },
  { value: 1440, label: '提前 1 天' }
]

const error = ref('')
const message = ref('')
const currentWeek = computed(() => Math.max(1, weekNumberFor(todayKey(new Date(now.value)), schedule.semesterStart)))
const selectedWeek = ref(currentWeek.value)
const fileInput = ref<HTMLInputElement | null>(null)
const ocrLoading = ref(false)
const ocrOpen = ref(false)
const ocrCourses = ref<OcrCourse[]>([])
const ocrWarnings = ref<string[]>([])
const manualOpen = ref(false)
const manualForm = ref<NewCourseInput>(blankCourseForm())

const weekEvents = computed(() => eventsForWeek(schedule, selectedWeek.value))
const conflicts = computed(() => conflictIds(weekEvents.value))
const laidOutEvents = computed(() => layoutEvents(weekEvents.value))
const eventsByDay = computed(() => {
  const map = new Map<string, LaidOutEvent[]>()
  for (const event of laidOutEvents.value) {
    const list = map.get(event.dateKey) ?? []
    list.push(event)
    map.set(event.dateKey, list)
  }
  return map
})
const weekRange = computed(() => weekRangeForWeek(selectedWeek.value, schedule.semesterStart))
const weekDays = computed(() =>
  Array.from({ length: 7 }, (_, index) => {
    const dateKey = addDaysKey(weekRange.value.start, index)
    return {
      dateKey,
      weekday: index + 1,
      label: WEEKDAY_LABELS[index],
      dateLabel: formatShortDate(dateKey),
      isToday: dateKey === todayKey(new Date(now.value))
    }
  })
)
const weekRangeLabel = computed(
  () => `${formatShortDate(weekRange.value.start)} - ${formatShortDate(weekRange.value.end)}`
)
const conflictsList = computed(() => weekEvents.value.filter((event) => conflicts.value.has(event.id)))
const upcoming = computed(() => upcomingEvents(schedule, new Date(now.value), 7).slice(0, 8))
const freeSlots = computed(() => freeSlotsForWeek(weekEvents.value, schedule, selectedWeek.value).slice(0, 12))
const weekCourses = computed(() => schedule.courses.filter((course) => weeksInclude(course.weeks, selectedWeek.value)))
const weekActivities = computed(() =>
  schedule.activities.filter((activity) => {
    const dateKey = chinaDateKey(activity.startTime)
    return dateKey >= weekRange.value.start && dateKey <= weekRange.value.end
  })
)

const activityCandidates = ref<ActivityItem[]>([])
const candidateLoading = ref(false)
const recommendationLoading = ref(false)
const recommendations = ref<ScheduleRecommendation[]>([])
const recommendationSource = ref<'rules' | 'ai' | ''>('')
const planLoading = ref(false)
const planText = ref('')
const planSource = ref<'rules' | 'ai' | ''>('')
const notificationPermission = ref<'granted' | 'denied' | 'default' | 'unsupported'>('default')

function blankCourseForm(): NewCourseInput {
  return {
    title: '',
    teacher: '',
    location: '',
    weekday: 1,
    startPeriod: 1,
    endPeriod: 2,
    weeks: '1-18',
    reminderMinutes: 15
  }
}

function blankOcrCourse(): OcrCourse {
  return { title: '', weekday: 1, startPeriod: 1, endPeriod: 2, weeks: '1-18' }
}

function eventsForDay(dateKey: string): LaidOutEvent[] {
  return eventsByDay.value.get(dateKey) ?? []
}

function eventStyle(event: LaidOutEvent): Record<string, string> {
  const start = chinaMinutesSafe(event.startTime)
  const end = Math.max(start + 30, chinaMinutesSafe(event.endTime))
  const top = Math.max(0, Math.min(CALENDAR_HEIGHT - 28, ((start - DAY_START_MIN) / 60) * HOUR_PX))
  const height = Math.max(
    26,
    Math.min(CALENDAR_HEIGHT - top, ((end - start) / 60) * HOUR_PX - 4)
  )
  const width = 100 / Math.max(1, event.lanes)
  return {
    top: `${top}px`,
    height: `${height}px`,
    left: `calc(${event.lane * width}% + 2px)`,
    width: `calc(${width}% - 4px)`
  }
}

function chinaMinutesSafe(iso: string): number {
  const value = Date.parse(iso)
  if (Number.isNaN(value)) return DAY_START_MIN
  const date = new Date(value + 8 * 60 * 60 * 1000)
  return date.getUTCHours() * 60 + date.getUTCMinutes()
}

function eventTime(event: LaidOutEvent): string {
  return `${chinaTime(event.startTime)}-${chinaTime(event.endTime)}`
}

function eventPeriodLabel(event: LaidOutEvent): string {
  return event.startPeriod && event.endPeriod
    ? `第${event.startPeriod}-${event.endPeriod}节`
    : ''
}

function moveWeek(offset: number): void {
  selectedWeek.value = Math.max(1, selectedWeek.value + offset)
}

function goToday(): void {
  selectedWeek.value = currentWeek.value
}

function interestOn(interest: string): boolean {
  return schedule.interests.includes(interest)
}

function toggleInterest(interest: string): void {
  const index = schedule.interests.indexOf(interest)
  if (index >= 0) schedule.interests.splice(index, 1)
  else schedule.interests.push(interest)
}

function openManualCourse(): void {
  manualForm.value = blankCourseForm()
  manualOpen.value = true
}

function submitManualCourse(): void {
  if (!manualForm.value.title.trim()) {
    error.value = '请填写课程名称'
    return
  }
  addCourse(manualForm.value)
  manualOpen.value = false
  message.value = '课程已添加到日程'
}

function removeCourseFromSchedule(course: ScheduleCourse): void {
  removeCourse(course.id)
  message.value = `已移除课程「${course.title}」`
}

function removeActivityFromSchedule(activity: ScheduleActivity): void {
  removeActivity(activity.id)
  message.value = `已移除活动「${activity.title}」`
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > 8 * 1024 * 1024) {
    error.value = '课表图片不能超过 8MB'
    return
  }
  ocrLoading.value = true
  error.value = ''
  message.value = ''
  try {
    const dataUrl = await readFileAsDataUrl(file)
    const result = await ocrTimetableApi(dataUrl)
    ocrCourses.value = result.courses
    ocrWarnings.value = result.warnings
    ocrOpen.value = true
    if (!result.courses.length) {
      ocrWarnings.value = [...result.warnings, '未识别出可用的课程，可在下方手动补录后导入']
    }
  } catch (err) {
    error.value = err instanceof ApiRequestError ? err.data.message : '课表图片识别失败，请重试'
  } finally {
    ocrLoading.value = false
  }
}

function addOcrRow(): void {
  ocrCourses.value.push(blankOcrCourse())
}

function removeOcrRow(index: number): void {
  ocrCourses.value.splice(index, 1)
}

function confirmOcr(): void {
  const valid = ocrCourses.value.filter((course) => course.title.trim())
  if (!valid.length) {
    error.value = '至少需要一门课程'
    return
  }
  const added = addCourses(valid)
  ocrOpen.value = false
  ocrCourses.value = []
  message.value = `已导入 ${added.length} 门课程${added.length < valid.length ? '（重复课程已跳过）' : ''}`
}

async function loadCandidates(): Promise<void> {
  candidateLoading.value = true
  try {
    const result = await fetchActivitiesApi()
    activityCandidates.value = result.items
  } catch {
    activityCandidates.value = []
  } finally {
    candidateLoading.value = false
  }
}

async function loadRecommendations(): Promise<void> {
  if (recommendationLoading.value) return
  if (!activityCandidates.value.length) {
    error.value = '暂时没有可推荐的二课活动，请稍后再试'
    return
  }
  recommendationLoading.value = true
  error.value = ''
  try {
    const result = await recommendActivitiesApi({
      interests: [...schedule.interests],
      busy: toBusySlots(weekEvents.value),
      candidates: activityCandidates.value,
      excludeIds: schedule.activities.map((item) => item.activityId),
      limit: 5
    })
    recommendations.value = result.recommendations
    recommendationSource.value = result.source
    if (!result.recommendations.length) {
      message.value = '当前没有与空档和兴趣匹配的活动'
    }
  } catch (err) {
    error.value = err instanceof ApiRequestError ? err.data.message : '推荐服务暂不可用'
  } finally {
    recommendationLoading.value = false
  }
}

function addRecommendation(rec: ScheduleRecommendation): void {
  if (!rec.activity.startTime) return
  addActivity(rec.activity)
  message.value = `已把「${rec.activity.title}」加入日程`
}

function openSource(event: LaidOutEvent): void {
  if (event.sourceUrl) window.open(event.sourceUrl, '_blank')
}

async function generatePlan(): Promise<void> {
  if (planLoading.value) return
  planLoading.value = true
  error.value = ''
  try {
    const result = await generateWeeklyPlanApi({
      weekLabel: `第${selectedWeek.value}周（${weekRangeLabel.value}）`,
      courses: weekCourses.value,
      activities: weekActivities.value,
      interests: [...schedule.interests]
    })
    planText.value = result.plan
    planSource.value = result.source
  } catch (err) {
    error.value = err instanceof ApiRequestError ? err.data.message : '周计划生成失败，请稍后重试'
  } finally {
    planLoading.value = false
  }
}

function exportIcs(): void {
  const blob = new Blob([buildIcs(schedule)], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = icsFileName()
  a.click()
  URL.revokeObjectURL(url)
  message.value = '已导出 .ics，可导入系统日历'
}

async function enableNotifications(): Promise<void> {
  notificationPermission.value = await requestNotificationPermission()
  if (notificationPermission.value === 'granted') {
    message.value = '浏览器通知已开启（页面打开时生效）'
  } else if (notificationPermission.value === 'denied') {
    error.value = '浏览器已拒绝通知权限，请在站点设置中允许通知'
  } else if (notificationPermission.value === 'unsupported') {
    error.value = '当前浏览器不支持通知，请使用 .ics 导出到系统日历'
  }
}

function formatRecommendationTime(activity: ActivityItem): string {
  return activity.startTime ? formatChinaDateTime(activity.startTime) : '时间待定'
}

function formatReminderLabel(minutes: number): string {
  if (minutes <= 0) return '不提醒'
  if (minutes >= 1440) return '提前 1 天'
  if (minutes >= 60) return `提前 ${minutes / 60} 小时`
  return `提前 ${minutes} 分钟`
}

onMounted(() => {
  loadCandidates()
  if (canUseBrowserNotifications()) {
    notificationPermission.value = Notification.permission
  } else {
    notificationPermission.value = 'unsupported'
  }
})

watch(
  () => schedule.semesterStart,
  () => {
    selectedWeek.value = currentWeek.value
  }
)
watch(selectedWeek, () => {
  recommendations.value = []
  recommendationSource.value = ''
})
</script>

<template>
  <div class="schedule-page">
    <section class="panel head-card">
      <div>
        <p class="eyebrow">CAMPUSMESH · MY SCHEDULE</p>
        <h1>我的日程</h1>
        <p class="head-sub">
          当前第 {{ currentWeek }} 周 · 学期开始 {{ schedule.semesterStart }} · 课程 {{ schedule.courses.length }} 门 · 活动 {{ schedule.activities.length }} 个
        </p>
      </div>
      <div class="head-actions">
        <button class="ghost-btn" :disabled="ocrLoading" @click="fileInput?.click()">
          {{ ocrLoading ? '识别中…' : '导入课表图片' }}
        </button>
        <input ref="fileInput" class="hidden-input" type="file" accept="image/png,image/jpeg" @change="onFileChange" />
        <button class="ghost-btn" @click="openManualCourse">手动添加课程</button>
        <button class="ghost-btn" @click="exportIcs">导出 .ics</button>
        <button class="primary-btn" @click="enableNotifications">
          {{ notificationPermission === 'granted' ? '通知已开启' : '开启提醒' }}
        </button>
      </div>
    </section>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="message" class="success">{{ message }}</p>

    <div class="schedule-layout">
      <section class="panel calendar-panel">
        <div class="week-toolbar">
          <div class="week-nav">
            <button class="nav-btn" aria-label="上一周" @click="moveWeek(-1)">‹</button>
            <div class="week-title">
              <strong>第 {{ selectedWeek }} 周</strong>
              <span>{{ weekRangeLabel }}</span>
            </div>
            <button class="nav-btn" aria-label="下一周" @click="moveWeek(1)">›</button>
            <button class="today-btn" @click="goToday">回到本周</button>
          </div>
          <div class="calendar-legend">
            <span class="legend course">课程</span>
            <span class="legend activity">活动</span>
            <span v-if="conflictsList.length" class="conflict-badge">发现 {{ conflictsList.length }} 个时间冲突</span>
          </div>
        </div>

        <div v-if="conflictsList.length" class="conflict-banner">
          <strong>时间冲突提醒：</strong>
          {{ conflictsList.map((item) => item.title).join('、') }}
        </div>

        <div class="calendar-scroll">
          <div class="calendar">
            <div class="time-head"></div>
            <div
              v-for="day in weekDays"
              :key="day.dateKey"
              class="day-head"
              :class="{ today: day.isToday }"
            >
              <strong>{{ day.label }}</strong>
              <small>{{ day.dateLabel }}</small>
            </div>
            <div class="time-col">
              <div v-for="hour in HOURS" :key="hour" class="time-cell">{{ hour }}</div>
            </div>
            <div v-for="day in weekDays" :key="day.dateKey" class="day-col">
              <div class="day-body" :style="{ height: `${CALENDAR_HEIGHT}px` }">
                <div v-for="hour in HOURS" :key="hour" class="hour-line"></div>
                <button
                  v-for="event in eventsForDay(day.dateKey)"
                  :key="event.id"
                  class="event"
                  :class="[event.kind, { conflict: conflicts.has(event.id) }]"
                  :style="eventStyle(event)"
                  :title="`${event.title}\n${eventTime(event)}${event.location ? `\n${event.location}` : ''}`"
                  @click="openSource(event)"
                >
                  <span class="event-time">{{ eventTime(event) }}</span>
                  <strong>{{ event.title }}</strong>
                  <small v-if="event.location">{{ event.location }}</small>
                  <small v-if="eventPeriodLabel(event)" class="period">{{ eventPeriodLabel(event) }}</small>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="calendar-foot">
          <p v-if="!weekEvents.length" class="empty-hint">本周还没有课程或活动，先导入课表或从二课页加入活动。</p>
          <p v-else class="calendar-hint">点击活动可打开来源页面；课程与活动按北京时间显示。</p>
        </div>
      </section>

      <aside class="side-column">
        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>AI 推荐</h2>
              <p class="side-sub">根据兴趣 + 本周空档推荐不冲突的二课活动</p>
            </div>
            <span class="ai-pill">AI</span>
          </div>
          <div class="interest-list">
            <button
              v-for="interest in INTEREST_OPTIONS"
              :key="interest"
              class="interest-chip"
              :class="{ on: interestOn(interest) }"
              @click="toggleInterest(interest)"
            >
              {{ interest }}
            </button>
          </div>
          <button
            class="primary-btn full"
            :disabled="recommendationLoading || candidateLoading"
            @click="loadRecommendations"
          >
            {{ candidateLoading ? '加载活动中…' : recommendationLoading ? '推荐中…' : '生成推荐' }}
          </button>
          <p v-if="recommendationSource" class="source-line">
            来源：{{ recommendationSource === 'ai' ? 'AI 模型推荐' : '规则推荐' }}
          </p>
          <div v-if="recommendations.length" class="recommendation-list">
            <article v-for="rec in recommendations" :key="rec.activity.id" class="recommendation-card">
              <div class="rec-top">
                <strong>{{ rec.activity.title }}</strong>
                <span>{{ formatRecommendationTime(rec.activity) }}</span>
              </div>
              <p>{{ rec.reason }}</p>
              <button
                class="mini-btn"
                :disabled="isActivityAdded(rec.activity.id)"
                @click="addRecommendation(rec)"
              >
                {{ isActivityAdded(rec.activity.id) ? '已加入' : '加入日程' }}
              </button>
            </article>
          </div>
          <button class="ghost-btn full plan-btn" :disabled="planLoading" @click="generatePlan">
            {{ planLoading ? '生成中…' : '生成每周计划' }}
          </button>
          <div v-if="planText" class="plan-box">
            <p class="plan-meta">{{ planSource === 'ai' ? 'AI 生成' : '规则建议' }}</p>
            <pre>{{ planText }}</pre>
          </div>
        </section>

        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>提醒中心</h2>
              <p class="side-sub">页面打开时生效，关闭页面请使用 .ics</p>
            </div>
          </div>
          <button v-if="notificationPermission !== 'granted'" class="ghost-btn full" @click="enableNotifications">
            开启浏览器通知
          </button>
          <div v-if="upcoming.length" class="upcoming-list">
            <div v-for="event in upcoming" :key="event.id" class="upcoming-item">
              <span class="upcoming-time">{{ formatChinaDateTime(event.startTime) }}</span>
              <strong>{{ event.title }}</strong>
              <small>{{ formatReminderLabel(event.reminderMinutes) }} · {{ event.location || '地点待定' }}</small>
            </div>
          </div>
          <p v-else class="empty-hint">未来 7 天暂无提醒。</p>
        </section>

        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>空闲时间</h2>
              <p class="side-sub">本周 08:00-22:00 中不少于 30 分钟的空档</p>
            </div>
          </div>
          <div v-if="freeSlots.length" class="slot-list">
            <span v-for="slot in freeSlots" :key="`${slot.dateKey}-${slot.start}`" class="slot-chip">
              周{{ formatWeekday(slot.weekday) }} {{ slot.start }}-{{ slot.end }}
            </span>
          </div>
          <p v-else class="empty-hint">本周排得比较满，暂无半小时以上空档。</p>
        </section>

        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>课程管理</h2>
              <p class="side-sub">识别后可直接修改；课程图片不会保存</p>
            </div>
          </div>
          <div class="manage-list">
            <div v-for="course in schedule.courses" :key="course.id" class="manage-item">
              <div class="manage-main">
                <strong>{{ course.title }}</strong>
                <small>周{{ formatWeekday(course.weekday) }} 第{{ course.startPeriod }}-{{ course.endPeriod }}节 · {{ course.weeks }}周 · {{ periodTime(course.startPeriod).start }}-{{ periodTime(course.endPeriod).end }}</small>
              </div>
              <div class="manage-actions">
                <select
                  class="mini-select"
                  :value="course.reminderMinutes"
                  @change="course.reminderMinutes = Number(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="option in REMINDER_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
                <button class="icon-btn" title="删除课程" @click="removeCourseFromSchedule(course)">×</button>
              </div>
            </div>
            <p v-if="!schedule.courses.length" class="empty-hint">还没有课程，先导入课表图片或手动添加。</p>
          </div>
        </section>

        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>已加入的活动</h2>
              <p class="side-sub">从二课页或 AI 推荐一键添加</p>
            </div>
          </div>
          <div class="manage-list">
            <div v-for="activity in schedule.activities" :key="activity.id" class="manage-item">
              <div class="manage-main">
                <strong>{{ activity.title }}</strong>
                <small>{{ chinaDateKey(activity.startTime) }} {{ chinaTime(activity.startTime) }} · {{ activity.location || '地点待定' }}</small>
              </div>
              <div class="manage-actions">
                <select
                  class="mini-select"
                  :value="activity.reminderMinutes"
                  @change="activity.reminderMinutes = Number(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="option in REMINDER_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
                <button class="icon-btn" title="移除活动" @click="removeActivityFromSchedule(activity)">×</button>
              </div>
            </div>
            <p v-if="!schedule.activities.length" class="empty-hint">
              还没有活动，去 <RouterLink class="inline-link" to="/activities">二课页</RouterLink> 添加。
            </p>
          </div>
        </section>

        <section class="panel side-card">
          <div class="side-head">
            <div>
              <h2>学期设置</h2>
              <p class="side-sub">用于计算周次和 .ics 日期</p>
            </div>
          </div>
          <label class="field">
            <span>学期开始日期</span>
            <input v-model="schedule.semesterStart" type="date" class="input" />
          </label>
        </section>
      </aside>
    </div>

    <div v-if="ocrOpen" class="modal-backdrop" @click.self="ocrOpen = false">
      <div class="modal">
        <div class="modal-head">
          <div>
            <h2>课表识别结果</h2>
            <p class="side-sub">请先核对并修改，确认后才会写入日程；图片只用于本次识别</p>
          </div>
          <button class="icon-btn" @click="ocrOpen = false">×</button>
        </div>
        <p v-if="ocrWarnings.length" class="warning-box">{{ ocrWarnings.join('；') }}</p>
        <div class="table-wrap">
          <table class="ocr-table">
            <thead>
              <tr>
                <th>课程名称</th>
                <th>教师</th>
                <th>地点</th>
                <th>星期</th>
                <th>开始节</th>
                <th>结束节</th>
                <th>周次</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(course, index) in ocrCourses" :key="index">
                <td><input v-model="course.title" class="input" placeholder="课程名称" /></td>
                <td><input v-model="course.teacher" class="input narrow" /></td>
                <td><input v-model="course.location" class="input narrow" /></td>
                <td>
                  <select v-model.number="course.weekday" class="input">
                    <option v-for="day in 7" :key="day" :value="day">周{{ formatWeekday(day) }}</option>
                  </select>
                </td>
                <td>
                  <select v-model.number="course.startPeriod" class="input">
                    <option v-for="period in 12" :key="period" :value="period">{{ period }}</option>
                  </select>
                </td>
                <td>
                  <select v-model.number="course.endPeriod" class="input">
                    <option v-for="period in 12" :key="period" :value="period">{{ period }}</option>
                  </select>
                </td>
                <td><input v-model="course.weeks" class="input narrow" /></td>
                <td><button class="icon-btn" @click="removeOcrRow(index)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <button class="ghost-btn" @click="addOcrRow">+ 添加一行</button>
        <div class="modal-actions">
          <button class="primary-btn" @click="confirmOcr">导入 {{ ocrCourses.length }} 门课程</button>
          <button class="ghost-btn" @click="ocrOpen = false">取消</button>
        </div>
      </div>
    </div>

    <div v-if="manualOpen" class="modal-backdrop" @click.self="manualOpen = false">
      <div class="modal small-modal">
        <div class="modal-head">
          <h2>手动添加课程</h2>
          <button class="icon-btn" @click="manualOpen = false">×</button>
        </div>
        <div class="form-grid">
          <label class="field strong-field">
            <span>课程名称</span>
            <input v-model="manualForm.title" class="input" placeholder="例如：高等数学" />
          </label>
          <label class="field">
            <span>教师</span>
            <input v-model="manualForm.teacher" class="input" />
          </label>
          <label class="field">
            <span>地点</span>
            <input v-model="manualForm.location" class="input" />
          </label>
          <label class="field">
            <span>星期</span>
            <select v-model.number="manualForm.weekday" class="input">
              <option v-for="day in 7" :key="day" :value="day">周{{ formatWeekday(day) }}</option>
            </select>
          </label>
          <label class="field">
            <span>开始节</span>
            <select v-model.number="manualForm.startPeriod" class="input">
              <option v-for="period in 12" :key="period" :value="period">{{ period }}</option>
            </select>
          </label>
          <label class="field">
            <span>结束节</span>
            <select v-model.number="manualForm.endPeriod" class="input">
              <option v-for="period in 12" :key="period" :value="period">{{ period }}</option>
            </select>
          </label>
          <label class="field">
            <span>周次</span>
            <input v-model="manualForm.weeks" class="input" placeholder="1-18 或 1-8,10-16" />
          </label>
        </div>
        <div class="modal-actions">
          <button class="primary-btn" @click="submitManualCourse">添加课程</button>
          <button class="ghost-btn" @click="manualOpen = false">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.schedule-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
}

.head-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.eyebrow {
  margin: 0 0 6px;
  color: #8a94a6;
  font-size: 10.5px;
  letter-spacing: 0.12em;
}

.head-card h1 {
  margin: 0 0 6px;
  color: var(--navy);
  font-size: 25px;
}

.head-sub {
  margin: 0;
  color: #8a94a6;
  font-size: 13px;
}

.head-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.primary-btn,
.ghost-btn,
.nav-btn,
.today-btn,
.mini-btn {
  border: 1px solid var(--blue);
  border-radius: 7px;
  padding: 7px 12px;
  font-size: 12.5px;
  cursor: pointer;
  background: var(--blue);
  color: #fff;
}

.ghost-btn {
  border-color: #d8e2ef;
  background: #fff;
  color: #52627a;
}

.primary-btn:disabled,
.ghost-btn:disabled,
.mini-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.full {
  width: 100%;
}

.hidden-input {
  display: none;
}

.error,
.success {
  margin: 0;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13px;
}

.error {
  background: #fff2f0;
  color: #b42318;
}

.success {
  background: #effaf3;
  color: #18794e;
}

.schedule-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 16px;
  align-items: start;
}

.calendar-panel {
  min-width: 0;
}

.week-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.week-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border-color: #dfe7f2;
  background: #fff;
  color: var(--navy);
  font-size: 19px;
  line-height: 1;
}

.week-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-right: 4px;
}

.week-title strong {
  color: var(--navy);
  font-size: 15px;
}

.week-title span {
  color: #8a94a6;
  font-size: 11px;
}

.today-btn {
  padding: 6px 10px;
  border-color: #dfe7f2;
  background: #fff;
  color: #52627a;
}

.calendar-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #8a94a6;
  font-size: 11.5px;
}

.legend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend::before {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  content: '';
  background: #dbeafe;
}

.legend.activity::before {
  background: #dcfce7;
}

.conflict-badge {
  padding: 3px 8px;
  border-radius: 999px;
  background: #fff2f0;
  color: #b42318;
}

.conflict-banner {
  margin-bottom: 10px;
  padding: 9px 12px;
  border-radius: 8px;
  background: #fff7ed;
  color: #9a5b13;
  font-size: 12.5px;
}

.calendar-scroll {
  overflow-x: auto;
  border: 1px solid #e5edf7;
  border-radius: 10px;
}

.calendar {
  min-width: 760px;
  display: grid;
  grid-template-columns: 48px repeat(7, minmax(92px, 1fr));
}

.time-head,
.day-head {
  height: 44px;
  border-bottom: 1px solid #e5edf7;
  background: #f7faff;
}

.day-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border-left: 1px solid #e5edf7;
  color: var(--navy);
  font-size: 12px;
}

.day-head small {
  color: #8a94a6;
  font-size: 10px;
}

.day-head.today {
  background: #eef4ff;
}

.time-col {
  padding-top: 0;
}

.time-cell {
  height: 56px;
  padding-right: 6px;
  color: #9aa4b2;
  font-size: 10px;
  text-align: right;
  transform: translateY(-5px);
}

.day-col {
  border-left: 1px solid #e5edf7;
}

.day-body {
  position: relative;
  background: #fff;
}

.hour-line {
  height: 56px;
  border-bottom: 1px dashed #edf1f7;
}

.event {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 4px 5px;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  line-height: 1.35;
}

.event.course {
  background: #e9f2ff;
  border-color: #c9ddfb;
  color: #1f4d99;
}

.event.activity {
  background: #e8f8ee;
  border-color: #bfe8ce;
  color: #176a3f;
}

.event.conflict {
  border-color: #e46f56;
  box-shadow: 0 0 0 1px rgba(228, 111, 86, 0.2);
}

.event-time {
  display: block;
  margin-bottom: 2px;
  font-size: 9.5px;
  opacity: 0.78;
}

.event strong {
  display: block;
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event small {
  display: block;
  overflow: hidden;
  font-size: 9px;
  opacity: 0.78;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event .period {
  opacity: 0.62;
}

.calendar-foot {
  padding-top: 8px;
}

.calendar-hint,
.empty-hint {
  margin: 0;
  color: #8a94a6;
  font-size: 11.5px;
}

.side-column {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.side-card {
  padding: 16px;
}

.side-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.side-head h2 {
  margin: 0 0 4px;
  color: var(--navy);
  font-size: 15px;
}

.side-sub {
  margin: 0;
  color: #8a94a6;
  font-size: 11.5px;
  line-height: 1.5;
}

.ai-pill {
  padding: 2px 7px;
  border-radius: 999px;
  background: #eef4ff;
  color: var(--blue);
  font-size: 10px;
  font-weight: 600;
}

.interest-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}

.interest-chip {
  border: 1px solid #d8e2ef;
  border-radius: 999px;
  background: #fff;
  color: #68758a;
  padding: 4px 8px;
  font-size: 10.5px;
  cursor: pointer;
}

.interest-chip.on {
  border-color: #b8d1ff;
  background: #eef4ff;
  color: var(--blue);
}

.source-line {
  margin: 8px 0;
  color: #8a94a6;
  font-size: 10.5px;
}

.recommendation-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0;
  max-height: 310px;
  overflow: auto;
}

.recommendation-card {
  padding: 9px;
  border: 1px solid #e5edf7;
  border-radius: 8px;
  background: #fbfdff;
}

.rec-top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.rec-top strong {
  color: var(--navy);
  font-size: 11.5px;
  line-height: 1.4;
}

.rec-top span {
  flex: 0 0 auto;
  color: #8a94a6;
  font-size: 9.5px;
  white-space: nowrap;
}

.recommendation-card p {
  margin: 6px 0;
  color: #68758a;
  font-size: 10.5px;
  line-height: 1.5;
}

.mini-btn {
  padding: 4px 8px;
  font-size: 10.5px;
}

.plan-btn {
  margin-top: 10px;
}

.plan-box {
  margin-top: 10px;
  padding: 10px;
  border-radius: 8px;
  background: #f7faff;
  border: 1px solid #e5edf7;
}

.plan-meta {
  margin: 0 0 6px;
  color: var(--blue);
  font-size: 10.5px;
}

.plan-box pre {
  margin: 0;
  color: #52627a;
  font-family: inherit;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.upcoming-list,
.slot-list,
.manage-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.upcoming-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 7px;
  border-bottom: 1px solid #eef2f8;
}

.upcoming-item:last-child {
  border-bottom: 0;
}

.upcoming-time {
  color: var(--blue);
  font-size: 10px;
}

.upcoming-item strong {
  color: var(--navy);
  font-size: 11.5px;
}

.upcoming-item small {
  color: #8a94a6;
  font-size: 10px;
}

.slot-list {
  flex-direction: row;
  flex-wrap: wrap;
}

.slot-chip {
  padding: 3px 7px;
  border-radius: 6px;
  background: #f2f8f4;
  color: #3d7254;
  font-size: 10px;
}

.manage-list {
  max-height: 280px;
  overflow: auto;
}

.manage-item {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid #eef2f8;
}

.manage-main {
  min-width: 0;
}

.manage-main strong {
  display: block;
  overflow: hidden;
  color: var(--navy);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manage-main small {
  display: block;
  margin-top: 2px;
  color: #8a94a6;
  font-size: 9.5px;
  line-height: 1.4;
}

.manage-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
  gap: 4px;
}

.mini-select {
  max-width: 76px;
  border: 1px solid #dfe7f2;
  border-radius: 5px;
  background: #fff;
  color: #68758a;
  font-size: 9px;
  padding: 3px;
}

.icon-btn {
  border: 0;
  background: transparent;
  color: #a0a9b7;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 2px;
}

.icon-btn:hover {
  color: #b42318;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: #68758a;
  font-size: 11px;
}

.input {
  width: 100%;
  border: 1px solid #d8e2ef;
  border-radius: 5px;
  padding: 5px 6px;
  color: #2f3b4e;
  background: #fff;
  font-family: inherit;
  font-size: 11px;
}

.input.narrow {
  min-width: 52px;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.strong-field {
  grid-column: 1 / -1;
}

.modal-backdrop {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(18, 32, 55, 0.42);
}

.modal {
  width: min(1000px, 100%);
  max-height: min(720px, 100%);
  overflow: auto;
  padding: 20px;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 20px 60px rgba(15, 30, 60, 0.28);
}

.small-modal {
  width: min(560px, 100%);
}

.modal-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.modal-head h2 {
  margin: 0 0 4px;
  color: var(--navy);
  font-size: 18px;
}

.warning-box {
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 7px;
  background: #fff7ed;
  color: #9a5b13;
  font-size: 11.5px;
}

.table-wrap {
  overflow-x: auto;
  margin-bottom: 12px;
}

.ocr-table {
  width: 100%;
  border-collapse: collapse;
  min-width: 760px;
}

.ocr-table th {
  padding: 5px 4px;
  color: #68758a;
  font-size: 10px;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.ocr-table td {
  padding: 3px 2px;
}

.ocr-table .input {
  min-width: 46px;
}

.ocr-table td:first-child .input {
  min-width: 150px;
}

.modal-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}

.inline-link {
  color: var(--blue);
}

@media (max-width: 1050px) {
  .schedule-layout {
    grid-template-columns: 1fr;
  }

  .head-card {
    flex-direction: column;
  }

  .head-actions {
    justify-content: flex-start;
  }
}
</style>
