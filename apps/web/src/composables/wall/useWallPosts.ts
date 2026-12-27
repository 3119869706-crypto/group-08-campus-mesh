import { computed, ref, type Ref } from 'vue'
import { POST_TAGS, type PostTag, type PostSort, type SensitiveHit, type WallPost } from '@campusmesh/shared'
import { ApiRequestError, checkSensitive, createPostApi, fetchPosts, likePost } from '../../api'
import { useLikedPosts } from '../../lib/wall/like-store'

const PAGE_SIZE = 10

type LoadState = 'loading' | 'error' | 'ready'

interface WallPostsDeps {
  anonId: Ref<string>
  ensureIdentity: () => Promise<string>
  clearIdentity: () => void
  showNotice: (msg: string) => void
}

/** 校园墙信息流：加载/分页/筛选、发帖（含敏感词实时检测）、点赞，均为组件原有逻辑 */
export function useWallPosts(deps: WallPostsDeps) {
  const { anonId, ensureIdentity, clearIdentity, showNotice } = deps

  const loadState = ref<LoadState>('loading')
  const pageError = ref('')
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
        clearIdentity()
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
        clearIdentity()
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

  return {
    // 状态
    loadState,
    pageError,
    posts,
    total,
    hasMore,
    loadingMore,
    filterTag,
    sort,
    isLiked,
    // 发帖
    formTag,
    formContent,
    formImage,
    submitting,
    liveHits,
    contentLen,
    // 操作
    init,
    loadMore,
    changeFilter,
    onContentInput,
    onPickImage,
    removeImage,
    submitPost,
    toggleLike
  }
}

export { POST_TAGS }
