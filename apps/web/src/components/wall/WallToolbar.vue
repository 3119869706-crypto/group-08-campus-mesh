<script setup lang="ts">
import { POST_TAGS, type PostSort } from '@campusmesh/shared'

const filterTag = defineModel<string>('filterTag', { required: true })
const sort = defineModel<PostSort>('sort', { required: true })

const emit = defineEmits<{ change: [] }>()

function selectTag(tag: string) {
  filterTag.value = tag
  emit('change')
}

function selectSort(value: PostSort) {
  sort.value = value
  emit('change')
}
</script>

<template>
  <div class="toolbar card" role="group" aria-label="信息流筛选与排序">
    <div class="filter-group">
      <button class="chip" :class="{ active: filterTag === '' }" type="button" @click="selectTag('')">
        全部
      </button>
      <button
        v-for="t in POST_TAGS"
        :key="t"
        class="chip"
        :class="{ active: filterTag === t }"
        type="button"
        @click="selectTag(t)"
      >
        {{ t }}
      </button>
    </div>
    <div class="sort-group">
      <button
        class="chip"
        :class="{ active: sort === 'latest' }"
        type="button"
        @click="selectSort('latest')"
      >
        最新
      </button>
      <button
        class="chip"
        :class="{ active: sort === 'hot' }"
        type="button"
        @click="selectSort('hot')"
      >
        最热
      </button>
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
}
.filter-group,
.sort-group {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.chip {
  border: 1px solid var(--border);
  background: #fff;
  border-radius: 999px;
  padding: 5px 13px;
  font-size: 13px;
  cursor: pointer;
  color: var(--gray);
}
.chip.active {
  background: var(--blue);
  border-color: var(--blue);
  color: #fff;
}
</style>
