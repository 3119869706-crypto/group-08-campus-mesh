<script setup lang="ts">
defineProps<{ message?: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="state-box" role="alert">
    <div class="empty-icon" aria-hidden="true">⚠️</div>
    <p class="state-title">加载失败</p>
    <p class="muted">{{ message || '网络开小差了，请稍后重试' }}</p>
    <button class="btn" type="button" @click="$emit('retry')">重新加载</button>
  </div>
</template>
