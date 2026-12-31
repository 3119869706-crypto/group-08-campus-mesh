import { computed, ref, type Ref } from 'vue'
import {
  POST_TAGS,
  type PagedResult,
  type PostSort,
  type PostTag,
  type SensitiveHit,
  type WallPost
} from '@campusmesh/shared'
import { ApiRequestError, checkSensitive, createPostApi, fetchPosts, likePost } from '../../api'
import { useBookmarkedPosts } from '../../lib/wall/bookmark-store'
import { useLikedPosts } from '../../lib/wall/like-store'

const PAGE_SIZE = 10
const MAX_IDS_PER_QUERY = 100

type LoadState = 'loading' | 'error' | 'ready'

/** 信息流视角：全部 / 仅收藏 / 仅我的帖子 */
export type WallFilterMode = 'all' | 'favorites' | 'mine'

interface WallPostsDeps {
  anonId: Ref<string>
  ensureIdentity: () => Promise<string>
  clearIdentity: () => void
  showNotice: (msg: string) => void
}

interface PostFilterParams {
  tag?: PostTag
  sort: PostSort
  q?: string
  authorAnonId?: string
}

/** 校园墙信息流：加载/分页/筛选/搜索、发帖（含敏感词实时检测）、点赞、收藏，均为组件原有逻辑 */
export function useWallPosts(deps: WallPostsDeps) {
  const { anonId, ensureIdentity, clearIdentity, showNotice } = deps

  const loadState = ref<LoadState>('loading')
  const pageError = ref('')
  const posts = ref<WallPost[]>([])
  const page = ref(1)
  const total = ref(0)
  const hasMore = ref(false)
  const loadingMore = ref(false)

  // 筛选、搜索与排序
  const filterTag = ref<PostTag | ''>('')
  const sort = ref<PostSort>('latest')
  const searchQuery = ref('')
  const filterMode = ref<WallFilterMode>('all')

  // 当前用户已点赞的帖子（响应式并持久化到 localStorage，刷新后高亮不丢失）
  const { isLiked, toggle: persistLike } = useLikedPosts()

  // 本地收藏（持久化到 localStorage，刷新后不丢失；收藏筛选按 ids 请求服务端）
  const { bookmarkedIds, isBookmarked, toggle: persistBookmark } = useBookmarkedPosts()

  // 当前生效的筛选参数；服务端按 AND 组合 q/tag/authorAnonId/ids
  function currentFilter(): PostFilterParams {
    return {
      tag: filterTag.value || undefined,
      sort: sort.value,
      q: searchQuery.value.trim() || undefined,
      authorAnonId: filterMode.value === 'mine' ? anonId.value || undefined : undefined
    }
  }

  // 让每次加载都能判断自己是否已被更新的筛选请求取代，避免旧响应覆盖新结果
  let requestSeq = 0

  async function fetchBookmarkedPage(
    ids: number[],
    targetPage: number,
    filter: PostFilterParams
  ): Promise<PagedResult<WallPost>> {
    if (ids.length <= MAX_IDS_PER_QUERY) {
      return fetchPosts({ ...filter, page: targetPage, pageSize: PAGE_SIZE, ids })
    }

    // 服务端一次最多接受 100 个 ids：超过时按批次取回全部收藏，再在本地排序分页。
    const chunks: number[][] = []
    for (let i = 0; i < ids.length; i += MAX_IDS_PER_QUERY) {
      chunks.push(ids.slice(i, i + MAX_IDS_PER_QUERY))
    }
    const results = await Promise.all(
      chunks.map((chunk) =>
        fetchPosts({
          ...filter,
          page: 1,
          pageSize: MAX_IDS_PER_QUERY,
          ids: chunk
        })
      )
    )
    const seen = new Set<number>()
    const all: WallPost[] = []
    for (const result of results) {
      for (const post of result.items) {
        if (seen.has(post.id)) continue
        seen.add(post.id)
        all.push(post)
      }
    }
    if (filter.sort === 'hot') {
      all.sort((a, b) => b.hotScore - a.hotScore || b.id - a.id)
    } else {
      all.sort((a, b) => b.id - a.id)
    }
    const start = (targetPage - 1) * PAGE_SIZE
    const items = all.slice(start, start + PAGE_SIZE)
    return {
      items,
      page: targetPage,
      pageSize: PAGE_SIZE,
      total: all.length,
      hasMore: start + PAGE_SIZE < all.length
    }
  }

  // ---------- 加载信息流 ----------

  async function loadPosts(targetPage: number, append = false) {
    const requestId = ++requestSeq
    const filter = currentFilter()
    let res: PagedResult<WallPost>

    if (filterMode.value === 'favorites') {
      const ids = [...bookmarkedIds.value].sort((a, b) => b - a)
      if (!ids.length) {
        // 没有收藏时不发请求，直接展示空态
        posts.value = []
        page.value = 1
        total.value = 0
        hasMore.value = false
        return
      }
      res = await fetchBookmarkedPage(ids, targetPage, filter)
    } else {
      res = await fetchPosts({ ...filter, page: targetPage, pageSize: PAGE_SIZE })
    }

    if (requestId !== requestSeq) return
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
      const canPrepend =
        sort.value === 'latest' &&
        !filterTag.value &&
        !searchQuery.value.trim() &&
        filterMode.value === 'all'
      if (canPrepend) {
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

  // ---------- 收藏 ----------

  async function toggleBookmark(post: WallPost) {
    const wasBookmarked = isBookmarked(post.id)
    persistBookmark(post.id)
    // 收藏视图里取消收藏后重新加载，保证列表、总数与分页一致
    if (wasBookmarked && filterMode.value === 'favorites') {
      await changeFilter()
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
    searchQuery,
    filterMode,
    isLiked,
    isBookmarked,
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
    toggleLike,
    toggleBookmark
  }
}

export { POST_TAGS }
