import { ref, type Ref } from 'vue'
import { type WallComment, type WallPost } from '@campusmesh/shared'
import { ApiRequestError, fetchComments, postComment } from '../../api'

const COMMENT_PAGE_SIZE = 5

interface WallCommentsDeps {
  anonId: Ref<string>
  showNotice: (msg: string) => void
}

/** 校园墙评论：展开/收起、分页加载、回复标记与提交，均为组件原有逻辑 */
export function useWallComments(deps: WallCommentsDeps) {
  const { anonId, showNotice } = deps

  const openPostId = ref<number | null>(null)
  const commentsMap = ref<Record<number, WallComment[]>>({})
  const commentDrafts = ref<Record<number, string>>({})
  const replyTo = ref<Record<number, number>>({})
  const commentLoading = ref(false)

  // 每个帖子的评论分页进度
  const commentPages = ref<Record<number, number>>({})
  const commentHasMore = ref<Record<number, boolean>>({})
  const loadingMoreComments = ref(false)

  async function toggleComments(post: WallPost) {
    if (openPostId.value === post.id) {
      openPostId.value = null
      return
    }
    openPostId.value = post.id
    // 首次展开才请求第一页，之后本地展开不重复请求
    if (commentPages.value[post.id] === undefined) {
      commentLoading.value = true
      try {
        const res = await fetchComments(post.id, { page: 1, pageSize: COMMENT_PAGE_SIZE })
        commentsMap.value[post.id] = res.items
        commentPages.value[post.id] = 1
        commentHasMore.value[post.id] = res.hasMore
      } catch (e) {
        showNotice(e instanceof Error ? e.message : '评论加载失败')
      } finally {
        commentLoading.value = false
      }
    }
  }

  async function loadMoreComments(post: WallPost) {
    if (loadingMoreComments.value || !commentHasMore.value[post.id]) return
    loadingMoreComments.value = true
    try {
      const nextPage = (commentPages.value[post.id] ?? 1) + 1
      const res = await fetchComments(post.id, { page: nextPage, pageSize: COMMENT_PAGE_SIZE })
      commentsMap.value[post.id] = [...(commentsMap.value[post.id] ?? []), ...res.items]
      commentPages.value[post.id] = nextPage
      commentHasMore.value[post.id] = res.hasMore
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '评论加载失败')
    } finally {
      loadingMoreComments.value = false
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

  return {
    openPostId,
    commentsMap,
    commentDrafts,
    replyTo,
    commentLoading,
    commentPages,
    commentHasMore,
    loadingMoreComments,
    toggleComments,
    loadMoreComments,
    setReply,
    submitComment,
    authorOf
  }
}
