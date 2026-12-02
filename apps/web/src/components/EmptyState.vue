<script setup lang="ts">
withDefaults(defineProps<{ title?: string; hint?: string; icon?: string }>(), {
  title: '暂无内容',
  hint: '',
  icon: '📭'
})
</script>

<template>
  <div class="state-box" role="status">
    <div class="empty-icon" aria-hidden="true">{{ icon }}</div>
    <p class="state-title">{{ title }}</p>
    <p v-if="hint" class="muted">{{ hint }}</p>
    <slot />
  </div>
</template>
