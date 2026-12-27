<script setup lang="ts">
import { POST_TAGS, type PostTag, type SensitiveHit } from '@campusmesh/shared'

const tag = defineModel<PostTag>('tag', { required: true })
const content = defineModel<string>('content', { required: true })

defineProps<{
  image: string | undefined
  submitting: boolean
  liveHits: SensitiveHit[]
  contentLen: number
}>()

const emit = defineEmits<{
  submit: []
  contentInput: []
  pickImage: [event: Event]
  removeImage: []
}>()

function onPick(event: Event) {
  emit('pickImage', event)
}
</script>

<template>
  <form class="card compose" aria-label="发布新帖" @submit.prevent="emit('submit')">
    <h2>发布到校园墙</h2>
    <div class="compose-row">
      <label class="field-label" for="post-tag">分类</label>
      <select id="post-tag" v-model="tag">
        <option v-for="t in POST_TAGS" :key="t" :value="t">{{ t }}</option>
      </select>
    </div>

    <label class="field-label" for="post-content">正文</label>
    <textarea
      id="post-content"
      v-model="content"
      maxlength="2000"
      rows="4"
      placeholder="说点什么吧……（系统会自动转义，无法注入脚本）"
      @input="emit('contentInput')"
    ></textarea>

    <div v-if="liveHits.length" class="sensitive-warn" role="alert">
      检测到敏感词：
      <span v-for="(h, i) in liveHits" :key="i">「{{ h.word }}」(位置 {{ h.index }}) </span>
    </div>

    <div class="compose-footer">
      <span class="muted">{{ contentLen }}/2000</span>
      <div class="compose-actions">
        <input id="post-image" type="file" accept="image/*" class="visually-hidden" @change="onPick" />
        <label for="post-image" class="btn btn-ghost" role="button">添加图片</label>
        <button v-if="image" type="button" class="btn btn-ghost" @click="emit('removeImage')">移除图片</button>
        <button class="btn" type="submit" :disabled="submitting || !content.trim()">
          {{ submitting ? '发布中…' : '发布' }}
        </button>
      </div>
    </div>

    <div v-if="image" class="image-preview">
      <img :src="image" alt="待发布图片预览" />
    </div>
  </form>
</template>

<style scoped>
.compose select,
.compose textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 14px;
  font-family: inherit;
  margin: 6px 0 10px;
  background: #fff;
}

.compose-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.compose-row select {
  width: auto;
  margin: 0;
}

.field-label {
  font-size: 13px;
  color: var(--gray);
}

.sensitive-warn {
  font-size: 13px;
  color: #c00000;
  background: #fdeeee;
  border-radius: 8px;
  padding: 8px 12px;
  margin-bottom: 10px;
}

.compose-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.compose-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.image-preview img {
  max-width: 200px;
  border-radius: 8px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .compose-row {
    align-items: stretch;
    flex-direction: column;
  }
  .compose-row select {
    width: 100%;
  }
}
</style>
