<script setup lang="ts">
import { computed, onMounted } from 'vue'
import Skeleton from '../components/Skeleton.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import WallCompose from '../components/wall/WallCompose.vue'
import WallToolbar from '../components/wall/WallToolbar.vue'
import WallPostCard from '../components/wall/WallPostCard.vue'
import { useNotice } from '../composables/useNotice'
import { useNow } from '../composables/useNow'
import { useWallIdentity } from '../composables/wall/useWallIdentity'
import { useWallPosts } from '../composables/wall/useWallPosts'
import { useWallComments } from '../composables/wall/useWallComments'
import { useWallReport } from '../composables/wall/useWallReport'

// 轻提示
const { notice, showNotice } = useNotice()

// 匿名身份
const { anonId, ensureIdentity, clearIdentity } = useWallIdentity()

// 信息流 / 发帖 / 点赞
const {
  loadState,
  pageError,
  posts,
  total,
  hasMore,
  loadingMore,
  filterTag,
  sort,
  searchQuery,
  filterMode,
  isLiked,
  isBookmarked,
  formTag,
  formContent,
  formImage,
  submitting,
  liveHits,
  contentLen,
  init,
  loadMore,
  changeFilter,
  onContentInput,
  onPickImage,
  removeImage,
  submitPost,
  toggleLike,
  toggleBookmark
} = useWallPosts({ anonId, ensureIdentity, clearIdentity, showNotice })

// 评论
const {
  openPostId,
  commentsMap,
  commentDrafts,
  replyTo,
  commentLoading,
  commentHasMore,
  loadingMoreComments,
  toggleComments,
  loadMoreComments,
  setReply,
  submitComment,
  authorOf
} = useWallComments({ anonId, showNotice })

// 举报
const { reportTarget, reportReason, reportReasons, openReport, submitReport } = useWallReport({
  anonId,
  showNotice,
  onPostHidden: (id: number) => {
    posts.value = posts.value.filter((p) => p.id !== id)
  }
})

// ---------- 工具 ----------

// 每 30 秒更新，驱动所有相对时间自动刷新
const now = useNow(30000)

function timeAgo(iso: string): string {
  const diff = now.value - Date.parse(iso)
  const minute = Math.floor(diff / 60000)
  if (minute < 1) return '刚刚'
  if (minute < 60) return `${minute} 分钟前`
  const hour = Math.floor(minute / 60)
  if (hour < 24) return `${hour} 小时前`
  return `${Math.floor(hour / 24)} 天前`
}

// 空态文案随搜索/收藏/我的帖子等筛选状态变化
const emptyState = computed(() => {
  const keyword = searchQuery.value.trim()
  if (keyword) {
    if (filterMode.value === 'favorites') {
      return {
        title: '收藏中没有匹配的帖子',
        hint: `没有收藏匹配“${keyword}”的帖子，换个关键词试试`,
        icon: '🔍'
      }
    }
    if (filterMode.value === 'mine') {
      return {
        title: '我的帖子中没有匹配的帖子',
        hint: `你没有发布匹配“${keyword}”的帖子，换个关键词试试`,
        icon: '🔍'
      }
    }
    return {
      title: '没有找到相关帖子',
      hint: `没有匹配“${keyword}”的帖子，换个关键词或分类试试`,
      icon: '🔍'
    }
  }
  if (filterMode.value === 'favorites') {
    return {
      title: '还没有收藏的帖子',
      hint: '在帖子卡片上点击 ☆ 收藏，之后可在这里集中查看',
      icon: '⭐'
    }
  }
  if (filterMode.value === 'mine') {
    return { title: '你还没有发布过帖子', hint: '用上方表单发布第一条动态吧', icon: '📝' }
  }
  if (filterTag.value) {
    return {
      title: '这个分类下还没有帖子',
      hint: '换个分类看看，或来做第一个发声的人',
      icon: '📢'
    }
  }
  return { title: '还没有帖子', hint: '来做第一个发声的人吧，用上方表单发布', icon: '📢' }
})

onMounted(init)
</script>

<template>
  <div>
    <!-- 加载骨架 -->
    <Skeleton v-if="loadState === 'loading'" :lines="6" />

    <!-- 错误态 -->
    <ErrorState v-else-if="loadState === 'error'" :message="pageError" @retry="init" />

    <template v-else>
      <!-- 轻提示 -->
      <p v-if="notice" class="notice-bar" role="status" aria-live="polite">{{ notice }}</p>

      <!-- 发帖表单 -->
      <WallCompose
        v-model:tag="formTag"
        v-model:content="formContent"
        :image="formImage"
        :submitting="submitting"
        :live-hits="liveHits"
        :content-len="contentLen"
        @submit="submitPost"
        @content-input="onContentInput"
        @pick-image="onPickImage"
        @remove-image="removeImage"
      />

      <!-- 筛选、搜索与排序工具栏 -->
      <WallToolbar
        v-model:filter-tag="filterTag"
        v-model:sort="sort"
        v-model:search-query="searchQuery"
        v-model:filter-mode="filterMode"
        @change="changeFilter"
      />

      <!-- 空态 -->
      <EmptyState
        v-if="!posts.length"
        :title="emptyState.title"
        :hint="emptyState.hint"
        :icon="emptyState.icon"
      />

      <!-- 信息流 -->
      <WallPostCard
        v-for="post in posts"
        :key="post.id"
        v-model:draft="commentDrafts[post.id]"
        :post="post"
        :liked="isLiked(post.id)"
        :bookmarked="isBookmarked(post.id)"
        :open="openPostId === post.id"
        :comments="commentsMap[post.id] ?? []"
        :comment-loading="commentLoading"
        :has-more-comments="commentHasMore[post.id] ?? false"
        :loading-more-comments="loadingMoreComments"
        :reply-to-id="replyTo[post.id]"
        :time-ago="timeAgo"
        :author-of="authorOf"
        @toggle-like="toggleLike"
        @toggle-bookmark="toggleBookmark"
        @toggle-comments="toggleComments"
        @load-more-comments="loadMoreComments"
        @report-post="(id: number) => openReport('post', id)"
        @report-comment="(id: number) => openReport('comment', id)"
        @set-reply="setReply"
        @cancel-reply="(pid: number) => (replyTo[pid] = undefined!)"
        @submit-comment="submitComment"
      />

      <!-- 分页加载更多 -->
      <div v-if="hasMore" class="more-wrap">
        <button class="btn btn-ghost" type="button" :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? '加载中…' : '加载更多' }}
        </button>
      </div>
      <p v-else-if="posts.length" class="muted end-tip">— 已经到底啦，共 {{ total }} 条 —</p>
    </template>

    <!-- 举报弹层 -->
    <div v-if="reportTarget" class="modal-mask" @click.self="reportTarget = null">
      <div class="modal" role="dialog" aria-modal="true" aria-label="举报内容">
        <h3>选择举报原因</h3>
        <select v-model="reportReason" aria-label="举报原因">
          <option v-for="r in reportReasons" :key="r" :value="r">{{ r }}</option>
        </select>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" @click="reportTarget = null">取消</button>
          <button class="btn" type="button" @click="submitReport">提交举报</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.notice-bar {
  background: var(--light);
  color: var(--navy);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin-bottom: 12px;
}

.more-wrap {
  text-align: center;
  margin: 8px 0;
}
.end-tip {
  text-align: center;
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
}
.modal {
  background: #fff;
  border-radius: 12px;
  padding: 22px;
  width: min(360px, 90%);
}
.modal select {
  width: 100%;
  margin: 12px 0;
  padding: 9px;
  border-radius: 8px;
  border: 1px solid var(--border);
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
