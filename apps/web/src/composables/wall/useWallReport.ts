import { ref, type Ref } from 'vue'
import { reportComment, reportPost } from '../../api'

interface WallReportDeps {
  anonId: Ref<string>
  showNotice: (msg: string) => void
  onPostHidden: (id: number) => void
}

/** 校园墙举报：弹层状态、原因选择与提交，自动隐藏时回调移除帖子，均为组件原有逻辑 */
export function useWallReport(deps: WallReportDeps) {
  const { anonId, showNotice, onPostHidden } = deps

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
          onPostHidden(id)
        }
        showNotice('该内容已被多次举报并自动隐藏')
      } else {
        showNotice('举报已提交，我们会尽快处理')
      }
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '举报失败')
    }
  }

  return { reportTarget, reportReason, reportReasons, openReport, submitReport }
}
