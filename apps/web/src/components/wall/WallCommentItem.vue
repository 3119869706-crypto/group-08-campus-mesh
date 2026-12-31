<script setup lang="ts">
import type { WallComment } from '@campusmesh/shared'

defineProps<{
  comment: WallComment
  replyName: string | undefined
  timeText: string
}>()

const emit = defineEmits<{
  report: [id: number]
  reply: [id: number]
}>()
</script>

<template>
  <div class="comment-item" :class="{ reply: comment.parentId !== null }">
    <div class="comment-head">
      <strong>{{ comment.authorName }}</strong>
      <span
        v-if="comment.authorCode"
        class="identity-badge"
        :title="`身份特征码 ${comment.authorCode}（公开资料模式）`"
      >
        身份码 {{ comment.authorCode }}
      </span>
      <span v-if="comment.parentId !== null" class="muted"> 回复 {{ replyName }}</span>
      <span class="muted"> · {{ timeText }}</span>
      <button
        class="icon-btn small"
        type="button"
        aria-label="举报该评论"
        @click="emit('report', comment.id)"
      >
        ⚑
      </button>
    </div>
    <p class="comment-text">{{ comment.content }}</p>
    <button class="link-btn" type="button" @click="emit('reply', comment.id)">回复</button>
  </div>
</template>

<style scoped>
.comment-item {
  background: var(--pale);
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 8px;
}
.comment-item.reply {
  margin-left: 22px;
}
.comment-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: 13px;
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
.icon-btn {
  margin-left: auto;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 15px;
  color: var(--gray);
}
.icon-btn.small {
  margin-left: 4px;
  font-size: 13px;
}
.comment-text {
  margin: 6px 0;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.link-btn {
  border: 0;
  background: transparent;
  color: var(--blue);
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}

@media (max-width: 640px) {
  .comment-item.reply {
    margin-left: 10px;
  }
}
</style>
