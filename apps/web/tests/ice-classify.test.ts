import { describe, expect, it } from 'vitest'
import { classifyCandidatePair, extractSelectedPair } from '../src/lib/webrtc/ice-classify'

describe('ICE candidate classification', () => {
  it('classifies host/srflx as direct', () => {
    expect(classifyCandidatePair({ localCandidateType: 'host', remoteCandidateType: 'srflx' })).toBe('direct')
    expect(classifyCandidatePair({ localCandidateType: 'srflx', remoteCandidateType: 'host' })).toBe('direct')
  })

  it('classifies any relay candidate as relay', () => {
    expect(classifyCandidatePair({ localCandidateType: 'relay', remoteCandidateType: 'host' })).toBe('relay')
    expect(classifyCandidatePair({ localCandidateType: 'host', remoteCandidateType: 'relay' })).toBe('relay')
  })

  it('defaults to direct when no pair is available', () => {
    expect(classifyCandidatePair(null)).toBe('direct')
    expect(classifyCandidatePair(undefined)).toBe('direct')
  })

  it('extracts selected pair from stats report', () => {
    const stats = new Map<string, { type: string; selected?: boolean; nominated?: boolean; localCandidateId?: string; remoteCandidateId?: string; candidateType?: string }>()
    stats.set('pair1', { type: 'candidate-pair', selected: true, localCandidateId: 'lc1', remoteCandidateId: 'rc1' })
    stats.set('lc1', { type: 'local-candidate', candidateType: 'host' })
    stats.set('rc1', { type: 'remote-candidate', candidateType: 'srflx' })
    const pair = extractSelectedPair(stats)
    expect(pair).toEqual({ localCandidateType: 'host', remoteCandidateType: 'srflx' })
  })

  it('returns null when no selected pair exists', () => {
    const stats = new Map()
    stats.set('pair1', { type: 'candidate-pair', nominated: false })
    expect(extractSelectedPair(stats)).toBeNull()
  })
})
