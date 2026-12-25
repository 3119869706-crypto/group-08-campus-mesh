<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { POST_TAGS, type PostTag, type PostSort, type SensitiveHit, type WallComment, type WallPost } from '@campusmesh/shared'
import Skeleton from '../components/Skeleton.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import {
  ApiRequestError,
  checkSensitive,
  createIdentity,
  createPostApi,
  fetchComments,
  fetchPosts,
  likePost,
  postComment,
  reportComment,
  reportPost
} from '../api'
import { useLikedPosts } from '../lib/wall/like-store'

const PAGE_SIZE = 10
const IDENTITY_KEY = 'campusmesh_anon_id'

type LoadState = 'loading' | 'error' | 'ready'
const loadState = ref<LoadState>('loading')
const pageError = ref('')

const anonId = ref('')
const posts = ref<WallPost[]>([])
const page = ref(1)
const total = ref(0)
const hasMore = ref(false)
const loadingMore = ref(false)

// 筛选与排序
const filterTag = ref<PostTag | ''>('')
const sort = ref<PostSort>('latest')

// 当前用户已点赞的帖子（响应式并持久化到 localStorage，刷新后高亮不丢失）
const { isLiked, toggle: persistLike } = useLikedPosts()

// ---------- 身份 ----------

async function ensureIdentity(): Promise<string> {
  let id = localStorage.getItem(IDENTITY_KEY)
  if (!id) {
    const identity = await createIdentity()
    id = identity.anonId
    localStorage.setItem(IDENTITY_KEY, id)
  }
  anonId.value = id
  return id
}

// ---------- 加载信息流 ----------

async function loadPosts(targetPage: number, append = false) {
  const res = await fetchPosts({
    page: targetPage,
    pageSize: PAGE_SIZE,
    tag: filterTag.value || undefined,
    sort: sort.value
  })
  if (append) {
    posts.value = [...posts.value, ...res.items]
  } else {
    posts.value = res.items
  }
  page.value = targetPage
  total.value = res.total
  hasMore.value = res.hasMore
}

async function init() {
  loadState.value = 'loading'
  try {
    await ensureIdentity()
    await loadPosts(1)
    loadState.value = 'ready'
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 401) {
      // 身份失效（如服务端重启），清除后重建
      localStorage.removeItem(IDENTITY_KEY)
    }
    pageError.value = e instanceof Error ? e.message : '加载失败'
    loadState.value = 'error'
  }
}

async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  try {
    await loadPosts(page.value + 1, true)
  } catch (e) {
    showNotice(e instanceof Error ? e.message : '加载更多失败')
  } finally {
    loadingMore.value = false
  }
}

async function changeFilter() {
  try {
    await loadPosts(1)
  } catch (e) {
    showNotice(e instanceof Error ? e.message : '筛选失败')
  }
}

// ---------- 发帖 ----------

const formTag = ref<PostTag>('树洞')
const formContent = ref('')
const formImage = ref<string | undefined>(undefined)
const submitting = ref(false)
const liveHits = ref<SensitiveHit[]>([])
let sensitiveTimer: ReturnType<typeof setTimeout> | undefined

const contentLen = computed(() => formContent.value.length)

function onContentInput() {
  if (sensitiveTimer) clearTimeout(sensitiveTimer)
  sensitiveTimer = setTimeout(async () => {
    if (!formContent.value.trim()) {
      liveHits.value = []
      return
    }
    try {
      const r = await checkSensitive(formContent.value)
      liveHits.value = r.hits
    } catch {
      /* 实时检测失败不阻塞输入 */
    }
  }, 400)
}

function onPickImage(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    showNotice('图片不能超过 2MB')
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    formImage.value = reader.result as string
  }
  reader.readAsDataURL(file)
}

function removeImage() {
  formImage.value = undefined
}

async function submitPost() {
  const text = formContent.value.trim()
  if (!text || submitting.value) return
  submitting.value = true
  try {
    const created = await createPostApi({
      tag: formTag.value,
      content: text,
      image: formImage.value,
      anonId: anonId.value
    })
    formContent.value = ''
    formImage.value = undefined
    liveHits.value = []
    if (sort.value === 'latest' && !filterTag.value) {
      posts.value = [created, ...posts.value]
      total.value += 1
    } else {
      await loadPosts(1)
    }
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 422) {
      liveHits.value = e.data.hits ?? []
      showNotice('内容包含敏感词，已标出位置，请修改后再发布')
    } else if (e instanceof ApiRequestError && e.status === 401) {
      localStorage.removeItem(IDENTITY_KEY)
      await ensureIdentity()
      showNotice('身份已刷新，请再次点击发布')
    } else {
      showNotice(e instanceof Error ? e.message : '发布失败')
    }
  } finally {
    submitting.value = false
  }
}

// ---------- 点赞 ----------

async function toggleLike(post: WallPost) {
  const wasLiked = isLiked(post.id)
  // 乐观更新计数，并切换本地持久化的点赞标记
  post.likeCount += wasLiked ? -1 : 1
  persistLike(post.id)
  try {
    const r = await likePost(post.id, anonId.value)
    post.likeCount = r.likeCount
  } catch (e) {
    // 回滚计数，并把点赞标记切回原状态
    post.likeCount += wasLiked ? 1 : -1
    persistLike(post.id)
    showNotice(e instanceof Error ? e.message : '操作失败')
  }
}

// ---------- 评论 ----------

const openPostId = ref<number | null>(null)
const commentsMap = ref<Record<number, WallComment[]>>({})
const commentDrafts = ref<Record<number, string>>({})
const replyTo = ref<Record<number, number>>({})
const commentLoading = ref(false)

async function toggleComments(post: WallPost) {
  if (openPostId.value === post.id) {
    openPostId.value = null
    return
  }
  openPostId.value = post.id
  if (!commentsMap.value[post.id]) {
    commentLoading.value = true
    try {
      commentsMap.value[post.id] = await fetchComments(post.id)
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '评论加载失败')
    } finally {
      commentLoading.value = false
    }
  }
}

function setReply(postId: number, commentId: number) {
  replyTo.value[postId] = replyTo.value[postId] === commentId ? undefined! : commentId
}

async function submitComment(post: WallPost) {
  const text = (commentDrafts.value[post.id] ?? '').trim()
  if (!text) return
  if (text.length > 500) {
    showNotice('评论不能超过 500 字')
    return
  }
  try {
    const created = await postComment(post.id, {
      anonId: anonId.value,
      content: text,
      parentId: replyTo.value[post.id] ?? null
    })
    commentDrafts.value[post.id] = ''
    replyTo.value[post.id] = undefined!
    commentsMap.value[post.id] = [...(commentsMap.value[post.id] ?? []), created]
    post.commentCount += 1
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 422) {
      showNotice('评论包含敏感词，请修改后再发布')
    } else {
      showNotice(e instanceof Error ? e.message : '评论失败')
    }
  }
}

function authorOf(postId: number, commentId: number): string {
  const c = commentsMap.value[postId]?.find((x) => x.id === commentId)
  return c?.authorName ?? ''
}

// ---------- 举报 ----------

const reportTarget = ref<{ type: 'post' | 'comment'; id: number } | null>(null)
const reportReason = ref('垃圾广告')
const reportReasons = ['垃圾广告', '辱骂攻击', '色情低俗', '虚假信息', '其他']

function openReport(type: 'post' | 'comment', id: number) {
  reportTarget.value = { type, id }
  reportReason.value = '垃圾广告'
}

async function submitReport() {
  if (!reportTarget.value) return
  const { type, id } = reportTarget.value
  try {
    const r =
      type === 'post'
        ? await reportPost(id, anonId.value, reportReason.value)
        : await reportComment(id, anonId.value, reportReason.value)
    reportTarget.value = null
    if (r.autoHidden) {
      if (type === 'post') {
        posts.value = posts.value.filter((p) => p.id !== id)
      }
      showNotice('该内容已被多次举报并自动隐藏')
    } else {
      showNotice('举报已提交，我们会尽快处理')
    }
  } catch (e) {
    showNotice(e instanceof Error ? e.message : '举报失败')
  }
}

// ---------- 轻提示 ----------

const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined
function showNotice(msg: string) {
  notice.value = msg
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    notice.value = ''
  }, 3000)
}

// ---------- 工具 ----------

function timeAgo(iso: string): string {
  const diff = Date.now() - Date.parse(iso)
  const minute = Math.floor(diff / 60000)
  if (minute < 1) return '刚刚'
  if (minute < 60) return `${minute} 分钟前`
  const hour = Math.floor(minute / 60)
  if (hour < 24) return `${hour} 小时前`
  return `${Math.floor(hour / 24)} 天前`
}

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
      <form class="card compose" aria-label="发布新帖" @submit.prevent="submitPost">
        <h2>发布到校园墙</h2>
        <div class="compose-row">
          <label class="field-label" for="post-tag">分类</label>
          <select id="post-tag" v-model="formTag">
            <option v-for="t in POST_TAGS" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>

        <label class="field-label" for="post-content">正文</label>
        <textarea
          id="post-content"
          v-model="formContent"
          maxlength="2000"
          rows="4"
          placeholder="说点什么吧……（系统会自动转义，无法注入脚本）"
          @input="onContentInput"
        ></textarea>

        <div v-if="liveHits.length" class="sensitive-warn" role="alert">
          检测到敏感词：
          <span v-for="(h, i) in liveHits" :key="i">「{{ h.word }}」(位置 {{ h.index }}) </span>
        </div>

        <div class="compose-footer">
          <span class="muted">{{ contentLen }}/2000</span>
          <div class="compose-actions">
            <input id="post-image" type="file" accept="image/*" class="visually-hidden" @change="onPickImage" />
            <label for="post-image" class="btn btn-ghost" role="button">添加图片</label>
            <button v-if="formImage" type="button" class="btn btn-ghost" @click="removeImage">移除图片</button>
            <button class="btn" type="submit" :disabled="submitting || !formContent.trim()">
              {{ submitting ? '发布中…' : '发布' }}
            </button>
          </div>
        </div>

        <div v-if="formImage" class="image-preview">
          <img :src="formImage" alt="待发布图片预览" />
        </div>
      </form>

      <!-- 筛选与排序工具栏 -->
      <div class="toolbar card" role="group" aria-label="信息流筛选与排序">
        <div class="filter-group">
          <button
            class="chip"
            :class="{ active: filterTag === '' }"
            type="button"
            @click="filterTag = ''; changeFilter()"
          >
            全部
          </button>
          <button
            v-for="t in POST_TAGS"
            :key="t"
            class="chip"
            :class="{ active: filterTag === t }"
            type="button"
            @click="filterTag = t; changeFilter()"
          >
            {{ t }}
          </button>
        </div>
        <div class="sort-group">
          <button
            class="chip"
            :class="{ active: sort === 'latest' }"
            type="button"
            @click="sort = 'latest'; changeFilter()"
          >
            最新
          </button>
          <button
            class="chip"
            :class="{ active: sort === 'hot' }"
            type="button"
            @click="sort = 'hot'; changeFilter()"
          >
            最热
          </button>
        </div>
      </div>

      <!-- 空态 -->
      <EmptyState
        v-if="!posts.length"
        title="还没有帖子"
        hint="来做第一个发声的人吧，用上方表单发布"
        icon="📢"
      />

      <!-- 信息流 -->
      <article v-for="post in posts" :key="post.id" class="post-card">
        <div class="post-head">
          <span class="tag">{{ post.tag }}</span>
          <span class="muted">{{ post.authorName }} · {{ timeAgo(post.createdAt) }}</span>
          <button
            class="icon-btn"
            type="button"
            aria-label="举报该帖子"
            title="举报"
            @click="openReport('post', post.id)"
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
            :class="{ on: isLiked(post.id) }"
            :aria-pressed="isLiked(post.id)"
            @click="toggleLike(post)"
          >
            👍 {{ post.likeCount }}
          </button>
          <button
            class="action-btn"
            type="button"
            :aria-expanded="openPostId === post.id"
            @click="toggleComments(post)"
          >
            💬 {{ post.commentCount }}
          </button>
        </div>

        <!-- 评论区 -->
        <div v-if="openPostId === post.id" class="comments-panel">
          <p v-if="commentLoading" class="muted">评论加载中…</p>
          <p v-else-if="!(commentsMap[post.id]?.length)" class="muted">还没有评论，来抢沙发</p>

          <div
            v-for="c in commentsMap[post.id] ?? []"
            :key="c.id"
            class="comment-item"
            :class="{ reply: c.parentId !== null }"
          >
            <div class="comment-head">
              <strong>{{ c.authorName }}</strong>
              <span v-if="c.parentId !== null" class="muted"> 回复 {{ authorOf(post.id, c.parentId!) }}</span>
              <span class="muted"> · {{ timeAgo(c.createdAt) }}</span>
              <button
                class="icon-btn small"
                type="button"
                aria-label="举报该评论"
                @click="openReport('comment', c.id)"
              >
                ⚑
              </button>
            </div>
            <p class="comment-text">{{ c.content }}</p>
            <button class="link-btn" type="button" @click="setReply(post.id, c.id)">回复</button>
          </div>

          <div class="comment-compose">
            <label class="visually-hidden" :for="`comment-${post.id}`">写下评论</label>
            <textarea
              :id="`comment-${post.id}`"
              v-model="commentDrafts[post.id]"
              rows="2"
              maxlength="500"
              :placeholder="replyTo[post.id] ? `回复 ${authorOf(post.id, replyTo[post.id])}…` : '写下你的评论（≤500 字）'"
            ></textarea>
            <div class="comment-actions">
              <button
                v-if="replyTo[post.id]"
                class="link-btn"
                type="button"
                @click="replyTo[post.id] = undefined!"
              >
                取消回复
              </button>
              <button class="btn" type="button" @click="submitComment(post)">发送评论</button>
            </div>
          </div>
        </div>
      </article>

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

.btn-ghost {
  background: #fff;
  color: var(--blue);
  border: 1px solid var(--border);
}

.image-preview img {
  max-width: 200px;
  border-radius: 8px;
  margin-top: 12px;
}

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
.icon-btn.small {
  margin-left: 4px;
  font-size: 13px;
}

.comments-panel {
  margin-top: 12px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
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
  align-items: center;
  gap: 4px;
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

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 640px) {
  .compose-row {
    align-items: stretch;
    flex-direction: column;
  }
  .compose-row select {
    width: 100%;
  }
  .comment-item.reply {
    margin-left: 10px;
  }
}
</style>
