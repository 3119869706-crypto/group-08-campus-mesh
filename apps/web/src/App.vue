<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { onUnmounted, ref, watch } from 'vue'
import logo from './assets/jxnu-logo.png'
import { useNow } from './composables/useNow'
import { useScheduleStore } from './lib/schedule/store'
import { upcomingEvents } from './lib/schedule/events'
import { dueReminders, reminderText } from './lib/schedule/reminders'

const route = useRoute()
const { state: schedule } = useScheduleStore()
const now = useNow(30_000)
const reminderToast = ref('')
const sentReminders = new Set<string>()
let toastTimer: ReturnType<typeof setTimeout> | undefined

function checkReminders(): void {
  const due = dueReminders(upcomingEvents(schedule, new Date(now.value), 2), now.value)
  for (const event of due) {
    const key = `${event.id}:${event.startTime}`
    if (sentReminders.has(key)) continue
    sentReminders.add(key)
    const message = reminderText(event, now.value)
    reminderToast.value = message
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      reminderToast.value = ''
    }, 8000)
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('CampusMesh 日程提醒', { body: message, tag: key })
      } catch {
        // 部分浏览器禁止非用户手势的通知，页面内提示仍然可见。
      }
    }
  }
}

watch(now, checkReminders)
onUnmounted(() => {
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div class="app">
    <header class="topbar">
      <RouterLink class="brand" to="/wall" title="CampusMesh 首页">
        <img :src="logo" class="brand-logo" alt="江西师范大学校徽" />
      </RouterLink>
      <nav class="nav">
        <RouterLink to="/wall">校园墙</RouterLink>
        <RouterLink to="/chat">私聊</RouterLink>
        <RouterLink to="/groups">群聊</RouterLink>
        <RouterLink to="/ai">AI 配置</RouterLink>
        <RouterLink to="/activities">二课</RouterLink>
        <RouterLink to="/schedule">日程</RouterLink>
        <RouterLink to="/profile">我的</RouterLink>
      </nav>
      <span class="avatar" title="当前为匿名身份">匿</span>
    </header>

    <div v-if="reminderToast" class="reminder-toast" role="status">{{ reminderToast }}</div>

    <main class="main" :class="{ wide: ['/activities', '/chat', '/groups', '/schedule', '/profile'].includes(route.path) }">
      <RouterView />
    </main>

    <footer class="footer">CampusMesh · 第 8 组 · 2026</footer>
  </div>
</template>
