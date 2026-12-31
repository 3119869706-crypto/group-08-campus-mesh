<script setup lang="ts">
import type { WallComment, WallPost } from '@campusmesh/shared'
import WallCommentItem from './WallCommentItem.vue'

const draft = defineModel<string>('draft', { required: true })

defineProps<{
  post: WallPost
  liked: boolean
  bookmarked: boolean
  open: boolean
  comments: WallComment[]
  commentLoading: boolean
  hasMoreComments: boolean
  loadingMoreComments: boolean
  replyToId: number | undefined
  timeAgo: (iso: string) => string
  authorOf: (postId: number, commentId: number) => string
}>()

const emit = defineEmits<{
  toggleLike: [post: WallPost]
  toggleBookmark: [post: WallPost]
  toggleComments: [post: WallPost]
  loadMoreComments: [post: WallPost]
  reportPost: [id: number]
  reportComment: [id: number]
  setReply: [postId: number, commentId: number]
  cancelReply: [postId: number]
  submitComment: [post: WallPost]
}>()
</script>

<template>
  <article class="post-card">
    <div class="post-head">
      <span class="tag">{{ post.tag }}</span>
      <span class="muted author-line">
        {{ post.authorName }}
        <span
          v-if="post.authorCode"
          class="identity-badge"
          :title="`身份特征码 ${post.authorCode}（公开资料模式）`"
        >
          身份码 {{ post.authorCode }}
        </span>
        · {{ timeAgo(post.createdAt) }}
      </span>
      <button
        class="icon-btn"
        type="button"
        aria-label="举报该帖子"
        title="举报"
        @click="emit('reportPost', post.id)"
      >
        ⚑
      </button>
    </div>

    <!-- 插值默认转义，防 XSS；绝不使用 v-html -->
    <p class="post-content">{{ post.content }}</p>
    <img v-if="post.image" :src="post.image" class="post-image" alt="帖子配图" />

    <div class="post-actions">
      <button
        class="action-btn"
        type="button"
        :class="{ on: liked }"
        :aria-pressed="liked"
        @click="emit('toggleLike', post)"
      >
        👍 {{ post.likeCount }}
      </button>
      <button
        class="action-btn"
        type="button"
        :aria-expanded="open"
        @click="emit('toggleComments', post)"
      >
        💬 {{ post.commentCount }}
      </button>
      <button
        class="action-btn"
        type="button"
        :class="{ on: bookmarked }"
        :aria-pressed="bookmarked"
        :title="bookmarked ? '取消收藏' : '收藏'"
        @click="emit('toggleBookmark', post)"
      >
        <span aria-hidden="true">{{ bookmarked ? '★' : '☆' }}</span>
        {{ bookmarked ? '已收藏' : '收藏' }}
      </button>
    </div>

    <!-- 评论区 -->
    <div v-if="open" class="comments-panel">
      <p v-if="commentLoading" class="muted">评论加载中…</p>
      <p v-else-if="!comments.length" class="muted">还没有评论，来抢沙发</p>

      <WallCommentItem
        v-for="c in comments"
        :key="c.id"
        :comment="c"
        :reply-name="c.parentId !== null ? authorOf(post.id, c.parentId) : undefined"
        :time-text="timeAgo(c.createdAt)"
        @report="(id: number) => emit('reportComment', id)"
        @reply="(id: number) => emit('setReply', post.id, id)"
      />

      <button
        v-if="hasMoreComments"
        class="link-btn more-comments"
        type="button"
        :disabled="loadingMoreComments"
        @click="emit('loadMoreComments', post)"
      >
        {{ loadingMoreComments ? '加载中…' : '加载更多评论' }}
      </button>

      <div class="comment-compose">
        <label class="visually-hidden" :for="`comment-${post.id}`">写下评论</label>
        <textarea
          :id="`comment-${post.id}`"
          v-model="draft"
          rows="2"
          maxlength="500"
          :placeholder="
            replyToId !== undefined ? `回复 ${authorOf(post.id, replyToId)}…` : '写下你的评论（≤500 字）'
          "
        ></textarea>
        <div class="comment-actions">
          <button
            v-if="replyToId !== undefined"
            class="link-btn"
            type="button"
            @click="emit('cancelReply', post.id)"
          >
            取消回复
          </button>
          <button class="btn" type="button" @click="emit('submitComment', post)">发送评论</button>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.post-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  margin-bottom: 12px;
}
.post-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.author-line {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.identity-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--light);
  color: var(--navy);
  font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace;
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
}
.post-content {
  margin: 0 0 10px;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.post-image {
  max-width: 100%;
  border-radius: 8px;
  margin-bottom: 10px;
}
.post-actions {
  display: flex;
  gap: 10px;
}
.action-btn {
  border: 1px solid var(--border);
  background: var(--pale);
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
}
.action-btn.on {
  background: var(--light);
  color: var(--blue);
  border-color: var(--blue);
}
.icon-btn {
  margin-left: auto;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 15px;
  color: var(--gray);
}

.comments-panel {
  margin-top: 12px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
.link-btn {
  border: 0;
  background: transparent;
  color: var(--blue);
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}
.link-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.more-comments {
  display: block;
  margin: 2px 0 8px;
}
.comment-compose textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 13px;
  font-family: inherit;
}
.comment-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 6px;
}
</style>
