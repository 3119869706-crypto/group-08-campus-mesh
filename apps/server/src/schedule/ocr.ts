import { createRequire } from 'node:module'
import sharp from 'sharp'
import { createWorker, type Worker } from 'tesseract.js'
import type { OcrCourse, ScheduleOcrResponse } from '@campusmesh/shared'

/**
 * 课表截图 OCR。
 *
 * 只针对教务系统“江西师范大学学生课表”这类布局：
 * - 先用绿色课程格子的连通域定位每个课程块（比整图 OCR 准得多）
 * - 按横坐标映射星期、按纵坐标映射节次
 * - 每个格子单独做 OCR；识别结果由前端生成可编辑预览，人工校正后再入库
 * 图片只在内存中处理，不写磁盘、不落库。
 */
const require = createRequire(import.meta.url)
const chiSim = require('@tesseract.js-data/chi_sim') as { langPath: string }
const WEEKDAY_CENTERS = [0.124, 0.253, 0.387, 0.526, 0.67, 0.807, 0.934]

interface PeriodBand {
  startPeriod: number
  endPeriod: number
  top: number
  bottom: number
}

// 24-25/26-27 学生课表标准版式（行 1-2、3、4、5、6-7、8-9、10-11）。
const PERIOD_BANDS: PeriodBand[] = [
  { startPeriod: 1, endPeriod: 2, top: 0.07, bottom: 0.142 },
  { startPeriod: 3, endPeriod: 3, top: 0.142, bottom: 0.215 },
  { startPeriod: 4, endPeriod: 4, top: 0.215, bottom: 0.289 },
  { startPeriod: 5, endPeriod: 5, top: 0.289, bottom: 0.336 },
  { startPeriod: 6, endPeriod: 7, top: 0.354, bottom: 0.425 },
  { startPeriod: 8, endPeriod: 9, top: 0.427, bottom: 0.498 },
  { startPeriod: 10, endPeriod: 11, top: 0.499, bottom: 0.55 }
]

export interface GreenCell {
  x: number
  y: number
  width: number
  height: number
  area: number
}

export function detectGreenCells(
  rgba: Uint8Array,
  width: number,
  height: number
): GreenCell[] {
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      const r = rgba[i]
      const g = rgba[i + 1]
      const b = rgba[i + 2]
      // 样本绿色格子约 RGB(102, 254, 203)；排除蓝色表头与白色背景。
      if (g > 220 && g > r + 80 && g > b + 20) mask[y * width + x] = 1
    }
  }
  const visited = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  const cells: GreenCell[] = []
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    let area = 0
    while (head < tail) {
      const pos = queue[head++]
      const x = pos % width
      const y = Math.floor(pos / width)
      area += 1
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x > 0) {
        const n = pos - 1
        if (mask[n] && !visited[n]) {
          visited[n] = 1
          queue[tail++] = n
        }
      }
      if (x + 1 < width) {
        const n = pos + 1
        if (mask[n] && !visited[n]) {
          visited[n] = 1
          queue[tail++] = n
        }
      }
      if (y > 0) {
        const n = pos - width
        if (mask[n] && !visited[n]) {
          visited[n] = 1
          queue[tail++] = n
        }
      }
      if (y + 1 < height) {
        const n = pos + width
        if (mask[n] && !visited[n]) {
          visited[n] = 1
          queue[tail++] = n
        }
      }
    }
    const cell = {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      area
    }
    if (cell.area >= 1800 && cell.width >= 40 && cell.height >= 30 && cell.x >= 25) {
      cells.push(cell)
    }
  }
  return cells.sort((a, b) => a.y - b.y || a.x - b.x)
}

export function weekdayFromX(centerX: number, width: number): number | undefined {
  const ratio = centerX / width
  let best = 0
  let bestDistance = Infinity
  WEEKDAY_CENTERS.forEach((value, index) => {
    const distance = Math.abs(value - ratio)
    if (distance < bestDistance) {
      bestDistance = distance
      best = index + 1
    }
  })
  return bestDistance <= 0.085 ? best : undefined
}

export function periodsFromY(top: number, bottom: number, height: number): { startPeriod: number; endPeriod: number } | undefined {
  const center = (top + bottom) / 2 / height
  const band = PERIOD_BANDS.find((item) => center >= item.top && center <= item.bottom)
  if (!band) return undefined
  // 格子本身高度可能对应多个节次；使用当前格子的中心落入的标准行。
  return { startPeriod: band.startPeriod, endPeriod: band.endPeriod }
}

export function normalizeOcrText(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, '').trim())
    .filter(Boolean)
}

/**
 * 解析单个课程格 OCR 文本：课程名、（教室）、教师/班级。
 * 人工校正界面会展示这些字段，OCR 只负责尽量提取。
 */
export function parseCourseCell(raw: string): { title: string; teacher?: string; location?: string } | null {
  const lines = normalizeOcrText(raw)
  if (!lines.length) return null
  const joined = lines.join('')
  // OCR 经常把英文圆括号识别成中文括号/书名号/花括号，这里统一兜底。
  const locationPattern = /[（(《〈{]([A-Za-z0-9\u4e00-\u9fa5-]*\d{2,}[A-Za-z]?)[)）》〉}]/g
  const matches = [...joined.matchAll(locationPattern)]
  let location: string | undefined
  let locationIndex = -1
  let locationLength = 0
  if (matches.length) {
    const match = matches[matches.length - 1]
    location = match[1]
    locationIndex = match.index ?? 0
    locationLength = match[0].length
  } else {
    // 房间号没有括号时，退化为识别“W2403 / X4313a / 北-523”这种独立编码。
    const code = [...joined.matchAll(/([A-Za-z]?\d{3,}[A-Za-z]?|[北东南西]-?\d{2,})/g)]
    if (code.length) {
      const match = code[code.length - 1]
      location = match[1]
      locationIndex = match.index ?? 0
      locationLength = match[0].length
    }
  }
  if (!location) {
    const title = joined.replace(/[#＃].*$/, '').trim()
    if (!title) return null
    return { title }
  }
  const title = joined.slice(0, locationIndex).trim()
  if (!title) return null
  const rest = joined.slice(locationIndex + locationLength)
  const teacherMatch = rest.match(/^(?:教工)?([\u4e00-\u9fa5]{2,5})[#＃]/)
  const teacher = teacherMatch?.[1]
  return { title, teacher, location: location.toUpperCase() }
}

export function mergeOcrCourses(courses: OcrCourse[]): OcrCourse[] {
  const sorted = [...courses].sort(
    (a, b) =>
      a.weekday - b.weekday ||
      a.startPeriod - b.startPeriod ||
      a.title.localeCompare(b.title)
  )
  const merged: OcrCourse[] = []
  for (const course of sorted) {
    const previous = [...merged]
      .reverse()
      .find(
        (item) =>
          item.weekday === course.weekday &&
          item.title === course.title &&
          item.location === course.location &&
          item.endPeriod + 1 >= course.startPeriod
      )
    if (previous) {
      previous.endPeriod = Math.max(previous.endPeriod, course.endPeriod)
    } else {
      merged.push({ ...course })
    }
  }
  return merged
}

let workerPromise: Promise<Worker> | null = null

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker('chi_sim', 1, { langPath: chiSim.langPath }).catch((error) => {
      workerPromise = null
      throw error
    })
  }
  return workerPromise
}

async function ocrCell(image: Buffer, cell: GreenCell): Promise<string> {
  const crop = await sharp(image)
    .extract({ left: cell.x, top: cell.y, width: cell.width, height: cell.height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const data = crop.data
  const channels = crop.info.channels
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (g > 200 && g > r + 60 && g > b + 10) {
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
    }
  }
  const processed = await sharp(data, {
    raw: { width: crop.info.width, height: crop.info.height, channels }
  })
    .resize({ width: Math.max(240, crop.info.width * 3) })
    .grayscale()
    .normalise()
    .png()
    .toBuffer()
  const worker = await getWorker()
  const result = await worker.recognize(processed)
  return result.data.text
}

export async function extractTimetableCourses(image: Buffer): Promise<ScheduleOcrResponse> {
  const decoded = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { data, info } = decoded
  const cells = detectGreenCells(new Uint8Array(data), info.width, info.height)
  if (!cells.length) {
    return { courses: [], rawText: '', cellsFound: 0, warnings: ['未识别到课程格子，请确认上传的是课表截图'] }
  }
  const candidates: OcrCourse[] = []
  const rawChunks: string[] = []
  const warnings: string[] = []
  for (const cell of cells) {
    const weekday = weekdayFromX(cell.x + cell.width / 2, info.width)
    const periods = periodsFromY(cell.y, cell.y + cell.height, info.height)
    if (!weekday || !periods) {
      warnings.push('有课程格子的位置无法映射到星期/节次，请手动校正')
      continue
    }
    try {
      const raw = await ocrCell(image, cell)
      rawChunks.push(raw)
      const parsed = parseCourseCell(raw)
      if (!parsed) {
        warnings.push('有课程格子未识别出课程名')
        continue
      }
      candidates.push({
        title: parsed.title,
        teacher: parsed.teacher,
        location: parsed.location,
        weekday,
        startPeriod: periods.startPeriod,
        endPeriod: periods.endPeriod,
        weeks: '1-18'
      })
    } catch {
      warnings.push('有课程格子 OCR 失败，请手动补录')
    }
  }
  return {
    courses: mergeOcrCourses(candidates),
    rawText: rawChunks.join('\n').slice(0, 12000),
    cellsFound: cells.length,
    warnings
  }
}

export async function terminateOcrWorker(): Promise<void> {
  if (!workerPromise) return
  const worker = await workerPromise.catch(() => null)
  workerPromise = null
  await worker?.terminate()
}
