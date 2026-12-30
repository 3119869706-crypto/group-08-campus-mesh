import type { ScheduleEvent } from './events'

export function dueReminders(events: ScheduleEvent[], now: number = Date.now()): ScheduleEvent[] {
  return events.filter((event) => {
    const start = Date.parse(event.startTime)
    if (Number.isNaN(start)) return false
    const minutes = event.reminderMinutes
    return minutes > 0 && start >= now - 5 * 60 * 1000 && start - now <= minutes * 60 * 1000
  })
}

export function reminderKey(event: ScheduleEvent, now: number = Date.now()): string {
  return `${event.id}:${Math.floor(now / (5 * 60 * 1000))}`
}

export function reminderText(event: ScheduleEvent, now: number = Date.now()): string {
  const start = Date.parse(event.startTime)
  if (Number.isNaN(start)) return event.title
  const minutes = Math.max(0, Math.round((start - now) / 60000))
  const lead = minutes <= 0 ? '即将开始' : `还有 ${minutes} 分钟`
  return `${event.title} · ${lead}${event.location ? ` · ${event.location}` : ''}`
}

export function canUseBrowserNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!canUseBrowserNotifications()) return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}
