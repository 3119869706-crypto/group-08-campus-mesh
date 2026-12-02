#!/usr/bin/env bash
set -euo pipefail

owner="${GH_REPO%/*}"
name="${GH_REPO#*/}"

threads=$(gh api graphql -f owner="$owner" -f name="$name" -f query='
  query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: 24) {
        reviewThreads(first: 50) {
          nodes {
            id
            isResolved
            comments(first: 1) { nodes { id path } }
          }
        }
      }
    }
  }')

echo "$threads" | jq -r '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved == false) | [.id, .comments.nodes[0].id, .comments.nodes[0].path] | @tsv' |
while IFS=$'\t' read -r thread_id comment_id path; do
  reply="已按评审意见修复并补测试（dc16ffa）：1) 保存 createdAt 并在 loadIdentity 判断过期；2) resetIdentity 改为先创建成功再覆盖，失败保留旧身份；3) saveIdentity 捕获 QuotaExceededError 并返回 boolean。"
  gh api -X POST "repos/$GH_REPO/pulls/24/comments/$comment_id/replies" -f body="$reply" >/dev/null
  gh api graphql -f threadId="$thread_id" -f query='
    mutation($threadId: ID!) {
      resolveReviewThread(input: { threadId: $threadId }) {
        thread { isResolved }
      }
    }' >/dev/null
  echo "resolved $path"
done

gh pr edit 24 --add-reviewer chen520825 || true
