import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { WallComment, WallPost } from '@campusmesh/shared'

vi.mock('../src/api', () => ({
  ApiRequestError: class MockApiRequestError extends Error {
    status = 0
  },
  fetchComments: vi.fn(),
  postComment: vi.fn()
}))

import { fetchComments } from '../src/api'
import { useWallComments } from '../src/composables/wall/useWallComments'

function makePost(id = 1): WallPost {
  return {
    id,
    tag: '树洞',
    content: '正文',
    authorAnonId: 'u1',
    authorName: '匿名同学#1',
    createdAt: new Date().toISOString(),
    likeCount: 0,
    commentCount: 0,
    hotScore: 0,
    hidden: false
  }
}

function makeComment(id: number, postId: number): WallComment {
  return {
    id,
    postId,
    parentId: null,
    authorAnonId: 'u1',
    authorName: `同学${id}`,
    content: `评论${id}`,
    createdAt: new Date().toISOString(),
    hidden: false
  }
}

describe('useWallComments pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads the first page when a post is expanded', async () => {
    vi.mocked(fetchComments).mockResolvedValueOnce({
      items: [1, 2, 3, 4, 5].map((i) => makeComment(i, 1)),
      page: 1,
      pageSize: 5,
      total: 7,
      hasMore: true
    })

    const c = useWallComments({ anonId: ref('u1'), showNotice: vi.fn() })
    await c.toggleComments(makePost(1))

    expect(c.openPostId.value).toBe(1)
    expect(c.commentsMap.value[1]).toHaveLength(5)
    expect(c.commentPages.value[1]).toBe(1)
    expect(c.commentHasMore.value[1]).toBe(true)
    expect(fetchComments).toHaveBeenCalledTimes(1)
  })

  it('appends the next page on loadMoreComments', async () => {
    vi.mocked(fetchComments)
      .mockResolvedValueOnce({
        items: [1, 2, 3, 4, 5].map((i) => makeComment(i, 1)),
        page: 1,
        pageSize: 5,
        total: 7,
        hasMore: true
      })
      .mockResolvedValueOnce({
        items: [6, 7].map((i) => makeComment(i, 1)),
        page: 2,
        pageSize: 5,
        total: 7,
        hasMore: false
      })

    const c = useWallComments({ anonId: ref('u1'), showNotice: vi.fn() })
    const post = makePost(1)
    await c.toggleComments(post)
    await c.loadMoreComments(post)

    expect(c.commentsMap.value[1]).toHaveLength(7)
    expect(c.commentPages.value[1]).toBe(2)
    expect(c.commentHasMore.value[1]).toBe(false)
    expect(fetchComments).toHaveBeenCalledTimes(2)
  })

  it('does not reload when collapsing and reopening', async () => {
    vi.mocked(fetchComments).mockResolvedValueOnce({
      items: [makeComment(1, 1)],
      page: 1,
      pageSize: 5,
      total: 1,
      hasMore: false
    })

    const c = useWallComments({ anonId: ref('u1'), showNotice: vi.fn() })
    const post = makePost(1)
    await c.toggleComments(post)
    await c.toggleComments(post) // 收起
    await c.toggleComments(post) // 再展开

    expect(c.openPostId.value).toBe(1)
    expect(fetchComments).toHaveBeenCalledTimes(1)
  })
})
