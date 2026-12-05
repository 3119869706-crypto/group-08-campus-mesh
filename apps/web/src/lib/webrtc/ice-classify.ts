/**
 * Issue #11：根据 ICE 候选类型判断连接方式（直连 / 中继）。
 * - host / srflx / prflx 候选对：直连（局域网或公网 P2P）。
 * - 任一候选为 relay（TURN 中继）：中继。
 * 纯函数，便于在 Node 环境单测；运行时由 WebRtcChatConnection 从 getStats() 取数后调用。
 */

export type PeerConnectionKind = 'direct' | 'relay'

export interface CandidatePairLike {
  localCandidateType?: string
  remoteCandidateType?: string
}

export function classifyCandidatePair(pair: CandidatePairLike | null | undefined): PeerConnectionKind {
  if (!pair) return 'direct'
  const types = [pair.localCandidateType, pair.remoteCandidateType]
  if (types.some(t => t === 'relay')) return 'relay'
  return 'direct'
}

/**
 * 从 RTCPeerConnection.getStats() 报告中找到被选中的候选对。
 * 兼容浏览器差异：优先 selected，其次 nominated。
 * 返回的对象仅含判定所需字段，避免依赖完整 RTCStats 类型。
 */
export function extractSelectedPair(
  stats: Map<
    string,
    {
      type: string
      selected?: boolean
      nominated?: boolean
      localCandidateId?: string
      remoteCandidateId?: string
      candidateType?: string
    }
  >
): CandidatePairLike | null {
  let selectedId: string | undefined
  for (const [id, report] of stats.entries()) {
    if (report.type === 'candidate-pair' && (report.selected || report.nominated)) {
      selectedId = id
      break
    }
  }
  if (!selectedId) return null
  const pair = stats.get(selectedId)
  if (!pair) return null
  const local = pair.localCandidateId ? stats.get(pair.localCandidateId) : undefined
  const remote = pair.remoteCandidateId ? stats.get(pair.remoteCandidateId) : undefined
  return {
    localCandidateType: local?.candidateType,
    remoteCandidateType: remote?.candidateType
  }
}
