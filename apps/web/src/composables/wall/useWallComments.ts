import { ref, type Ref } from 'vue'
import { type WallComment, type WallPost } from '@campusmesh/shared'
import { ApiRequestError, fetchComments, postComment } from '../../api'

interface WallCommentsDeps {
  anonId: Ref<string>
  showNotice: (msg: string) => void
}

/** 校园墙评论：展开/收起、按需加载、回复标记与提交，均为组件原有逻辑 */
export function useWallComments(deps: WallCommentsDeps) {
  const { anonId, showNotice } = deps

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

  return {
    openPostId,
    commentsMap,
    commentDrafts,
    replyTo,
    commentLoading,
    toggleComments,
    setReply,
    submitComment,
    authorOf
  }
}
