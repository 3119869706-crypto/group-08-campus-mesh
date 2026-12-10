<script setup lang="ts">
withDefaults(defineProps<{ lines?: number }>(), { lines: 3 })
</script>

<template>
  <div class="card" role="status" aria-live="polite" aria-label="内容加载中">
    <div
      v-for="i in lines"
      :key="i"
      class="skeleton-bar"
      :style="{ width: i === lines ? '62%' : '100%' }"
    ></div>
  </div>
</template>
