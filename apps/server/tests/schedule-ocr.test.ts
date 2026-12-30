import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async () => ({
    recognize: vi.fn(async () => ({
      data: { text: '中 国 古 代 经 济\n史\n(W7303)\n陈 金 凤 #1 班' }
    })),
    terminate: vi.fn(async () => undefined)
  }))
}))

import {
  canonicalCourseTitle,
  detectGreenCells,
  extractTimetableCourses,
  mergeOcrCourses,
  parseCourseCell,
  periodsFromY,
  terminateOcrWorker,
  weekdayFromX
} from '../src/schedule/ocr'

beforeEach(() => {
  vi.stubEnv('OCR_ENGINE', 'tesseract')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('schedule OCR geometry', () => {
  it('maps screenshot x positions to weekdays', () => {
    expect(weekdayFromX(80, 648)).toBe(1)
    expect(weekdayFromX(250, 648)).toBe(3)
    expect(weekdayFromX(605, 648)).toBe(7)
    expect(weekdayFromX(10, 648)).toBeUndefined()
  })

  it('maps standard period bands', () => {
    expect(periodsFromY(106, 211, 1492)).toEqual({ startPeriod: 1, endPeriod: 2 })
    expect(periodsFromY(215, 320, 1492)).toEqual({ startPeriod: 3, endPeriod: 3 })
    expect(periodsFromY(323, 429, 1492)).toEqual({ startPeriod: 4, endPeriod: 4 })
    expect(periodsFromY(432, 501, 1492)).toEqual({ startPeriod: 5, endPeriod: 5 })
    expect(periodsFromY(528, 633, 1492)).toEqual({ startPeriod: 6, endPeriod: 7 })
    expect(periodsFromY(637, 742, 1492)).toEqual({ startPeriod: 8, endPeriod: 9 })
    expect(periodsFromY(745, 820, 1492)).toEqual({ startPeriod: 10, endPeriod: 11 })
  })

  it('detects green course cells and ignores white/blue areas', () => {
    const width = 100
    const height = 100
    const rgba = new Uint8Array(width * height * 4)
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 255
      rgba[i + 1] = 255
      rgba[i + 2] = 255
      rgba[i + 3] = 255
    }
    for (let y = 30; y < 90; y += 1) {
      for (let x = 30; x < 90; x += 1) {
        const i = (y * width + x) * 4
        rgba[i] = 102
        rgba[i + 1] = 254
        rgba[i + 2] = 203
      }
    }
    const cells = detectGreenCells(rgba, width, height)
    expect(cells).toHaveLength(1)
    expect(cells[0]).toMatchObject({ x: 30, y: 30, width: 60, height: 60 })
  })
})

describe('timetable pipeline', () => {
  it('detects a green cell, OCRs it and maps its weekday/period', async () => {
    const green = await sharp({
      create: { width: 80, height: 105, channels: 4, background: { r: 102, g: 254, b: 203, alpha: 1 } }
    })
      .png()
      .toBuffer()
    const image = await sharp({
      create: { width: 648, height: 1492, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
    })
      .composite([{ input: green, left: 41, top: 215 }])
      .png()
      .toBuffer()
    const result = await extractTimetableCourses(image)
    expect(result.cellsFound).toBe(1)
    expect(result.courses).toHaveLength(1)
    expect(result.courses[0]).toMatchObject({
      title: '中国古代经济史',
      teacher: '陈金凤',
      location: 'W7303',
      weekday: 1,
      startPeriod: 3,
      endPeriod: 3
    })
    await terminateOcrWorker()
  })

  it('uses the optional RapidOCR helper when it is configured', async () => {
    vi.stubEnv('OCR_ENGINE', 'auto')
    vi.stubEnv(
      'RAPIDOCR_SCRIPT',
      fileURLToPath(new URL('./fixtures/fake-rapidocr.mjs', import.meta.url))
    )
    vi.stubEnv('RAPIDOCR_PYTHON', process.execPath)
    const green = await sharp({
      create: { width: 80, height: 105, channels: 4, background: { r: 102, g: 254, b: 203, alpha: 1 } }
    })
      .png()
      .toBuffer()
    const image = await sharp({
      create: { width: 648, height: 1492, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
    })
      .composite([{ input: green, left: 41, top: 215 }])
      .png()
      .toBuffer()
    const result = await extractTimetableCourses(image)
    expect(result.courses[0]).toMatchObject({
      title: '中国古代经济史',
      teacher: '陈金凤',
      location: 'W7303',
      weekday: 1,
      startPeriod: 3
    })
    await terminateOcrWorker()
  })

  it('returns a warning when the image has no green course cells', async () => {
    const image = await sharp({
      create: { width: 200, height: 200, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
    })
      .png()
      .toBuffer()
    const result = await extractTimetableCourses(image)
    expect(result.courses).toHaveLength(0)
    expect(result.cellsFound).toBe(0)
    expect(result.warnings[0]).toContain('课表')
  })
})

describe('course cell text parsing', () => {
  it('separates title, room and teacher/class', () => {
    const parsed = parseCourseCell('中 国 古 代 经 济\n史\n(W7303)\n陈 金 凤 #1 班')
    expect(parsed).toEqual({
      title: '中国古代经济史',
      location: 'W7303',
      teacher: '陈金凤'
    })
  })

  it('keeps theory suffix and finds the room after it', () => {
    const parsed = parseCourseCell('数 据 采 集 与 预 处 理 技 术\n(理论)\n(W2403)\n24级数据科学与大数据技术2班')
    expect(parsed?.title).toBe('数据采集与预处理技术(理论)')
    expect(parsed?.location).toBe('W2403')
    expect(parsed?.teacher).toBeUndefined()
  })

  it('handles cells without teacher or room gracefully', () => {
    expect(parseCourseCell('')).toBeNull()
    expect(parseCourseCell('大 学 物 理 实 验\n(L北-523)\n')).toMatchObject({
      title: '大学物理实验',
      location: 'L北-523'
    })
  })

  it('parses RapidOCR-style line output and normalizes 慕课 typos', () => {
    expect(parseCourseCell('中国古代经济史\nW7303\n陈金凤#1班')).toMatchObject({
      title: '中国古代经济史',
      location: 'W7303',
      teacher: '陈金凤'
    })
    expect(canonicalCourseTitle('生态学（票课）')).toBe('生态学（慕课）')
    expect(canonicalCourseTitle('企业战略管理(募课)')).toBe('企业战略管理（慕课）')
  })
})

describe('OCR row merging', () => {
  it('merges adjacent rows of the same course', () => {
    const base = { weeks: '1-18', weekday: 1, title: '中国古代经济史', location: 'W7303', teacher: '陈金凤' }
    const merged = mergeOcrCourses([
      { ...base, startPeriod: 3, endPeriod: 3 },
      { ...base, startPeriod: 4, endPeriod: 4 },
      { ...base, startPeriod: 5, endPeriod: 5 }
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ startPeriod: 3, endPeriod: 5 })
  })

  it('keeps different courses separate', () => {
    const merged = mergeOcrCourses([
      { weeks: '1-18', weekday: 1, title: 'A', startPeriod: 6, endPeriod: 7 },
      { weeks: '1-18', weekday: 1, title: 'B', startPeriod: 8, endPeriod: 9 }
    ])
    expect(merged).toHaveLength(2)
  })
})
