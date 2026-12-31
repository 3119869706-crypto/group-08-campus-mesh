<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { POST_TAGS, type PostSort } from '@campusmesh/shared'
import type { WallFilterMode } from '../../composables/wall/useWallPosts'

const filterTag = defineModel<string>('filterTag', { required: true })
const sort = defineModel<PostSort>('sort', { required: true })
const searchQuery = defineModel<string>('searchQuery', { required: true })
const filterMode = defineModel<WallFilterMode>('filterMode', { required: true })

const emit = defineEmits<{ change: [] }>()

const SEARCH_DEBOUNCE_MS = 300
let searchTimer: ReturnType<typeof setTimeout> | undefined

function clearSearchTimer() {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }
}

/** 立即应用当前条件（点击分类/排序/视角，或按 Enter 提交搜索） */
function applyNow() {
  clearSearchTimer()
  emit('change')
}

/** 输入时防抖：停止输入 300ms 后自动搜索 */
function onSearchInput() {
  clearSearchTimer()
  searchTimer = setTimeout(() => {
    searchTimer = undefined
    emit('change')
  }, SEARCH_DEBOUNCE_MS)
}

function selectTag(tag: string) {
  filterTag.value = tag
  applyNow()
}

function selectSort(value: PostSort) {
  sort.value = value
  applyNow()
}

function toggleMode(value: Exclude<WallFilterMode, 'all'>) {
  filterMode.value = filterMode.value === value ? 'all' : value
  applyNow()
}

onBeforeUnmount(clearSearchTimer)
</script>

<template>
  <div class="toolbar card" role="group" aria-label="信息流筛选与排序">
    <form class="search-form" role="search" @submit.prevent="applyNow">
      <label class="visually-hidden" for="wall-search">搜索帖子</label>
      <input
        id="wall-search"
        v-model="searchQuery"
        class="search-input"
        type="search"
        maxlength="80"
        placeholder="搜索内容、作者或分类（回车立即搜索）"
        @input="onSearchInput"
      />
    </form>
    <div class="toolbar-row">
      <div class="filter-group" role="group" aria-label="按分类筛选">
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
      <div class="scope-group" role="group" aria-label="按范围筛选">
        <button
          class="chip"
          :class="{ active: filterMode === 'mine' }"
          type="button"
          :aria-pressed="filterMode === 'mine'"
          @click="toggleMode('mine')"
        >
          我的帖子
        </button>
        <button
          class="chip"
          :class="{ active: filterMode === 'favorites' }"
          type="button"
          :aria-pressed="filterMode === 'favorites'"
          @click="toggleMode('favorites')"
        >
          收藏
        </button>
      </div>
      <div class="sort-group" role="group" aria-label="排序方式">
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
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px;
}
.search-form {
  display: flex;
}
.search-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 7px 14px;
  font-size: 13px;
  font-family: inherit;
  color: #262626;
  background: #fff;
}
.search-input::placeholder {
  color: #9aa3af;
}
.toolbar-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.filter-group,
.scope-group,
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
