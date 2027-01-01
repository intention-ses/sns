// project.json と音声から、全場面・字幕・登場物の時刻を決める
import { captionHtml, parseMarks, splitCaption } from './text.mjs'

export const TYPES = ['presenter', 'diagram', 'compare', 'prompt', 'media', 'html', 'list', 'endcard']

/** 場面の中にある at / until をすべて秒に直す */
function resolveTimes(node, toSec, path) {
  if (Array.isArray(node)) return node.map((v, i) => resolveTimes(v, toSec, `${path}[${i}]`))
  if (!node || typeof node !== 'object') return node
  const out = {}
  for (const [k, v] of Object.entries(node)) {
    out[k] = k === 'at' || k === 'until' ? toSec(v, `${path}.${k}`) : resolveTimes(v, toSec, `${path}.${k}`)
  }
  return out
}

export function parseProject(project) {
  const ids = new Set()
  return project.scenes.map((s, i) => {
    const where = `scenes[${i}]${s.id ? ` (${s.id})` : ''}`
    if (!s.id) throw new Error(`${where}: id がありません`)
    if (ids.has(s.id)) throw new Error(`${where}: id が重複しています`)
    ids.add(s.id)
    if (!TYPES.includes(s.type)) throw new Error(`${where}: type は ${TYPES.join(' / ')} のどれかにしてください`)
    const lines = (s.lines ?? []).map(l => {
      const o = typeof l === 'string' ? { text: l } : l
      return { ...o, ...parseMarks(o.text) }
    })
    if (!lines.length && !s.duration) throw new Error(`${where}: lines か duration が必要です`)
    return { ...s, lines }
  })
}

/**
 * voices[場面][行] は speak() の返り値。
 * 場面の長さは必ずフレームの整数倍にして、映像と音がずれないようにする。
 */
export function buildTimeline(scenes, voices, cfg) {
  const { fps } = cfg.video
  const T = cfg.timing
  let cursor = 0
  let chapter = null
  return scenes.map((s, si) => {
    const newChapter = s.chapter && s.chapter.no !== chapter
    chapter = s.chapter?.no ?? null
    let t = (s.lead ?? T.lead) + (newChapter && si > 0 ? T.chapterGap : 0)
    const lines = s.lines.map((l, li) => {
      const v = voices[si][li]
      if (li > 0) t += l.gap ?? T.lineGap
      const line = { plain: l.plain, marks: l.marks, start: t, end: t + v.length, voice: v }
      t = line.end
      return line
    })
    const raw = lines.length ? Math.max(t + (s.tail ?? T.tail), s.duration ?? 0) : s.duration
    const frames = Math.round(raw * fps)
    const length = frames / fps

    const captions = lines.flatMap((l, li) => {
      const cuts = splitCaption(l.plain, cfg.captions)
      const next = lines[li + 1]?.start ?? length
      return cuts.map((c, ci) => ({
        start: ci === 0 ? l.start : l.start + l.voice.charTime(c[0]),
        end: ci === cuts.length - 1 ? Math.min(l.end + 0.25, next) : l.start + l.voice.charTime(cuts[ci + 1][0]),
        html: captionHtml(l.plain, l.marks, c),
        text: l.plain.slice(...c),
      }))
    })

    const toSec = (v, path) => {
      const m = String(v).match(/^(\d+)(?::(.+))?$/s)
      if (!m) throw new Error(`${s.id}${path}: at は「行番号」か「行番号:語句」で書いてください (${v})`)
      const line = lines[+m[1]]
      if (!line) throw new Error(`${s.id}${path}: ${m[1]} 行目がありません (行番号は0から)`)
      if (!m[2]) return line.start
      const pos = line.plain.indexOf(m[2])
      if (pos < 0) throw new Error(`${s.id}${path}: 「${m[2]}」が ${m[1]} 行目にありません: ${line.plain}`)
      return line.start + line.voice.charTime(pos)
    }
    const { lines: _l, ...rest } = s
    const scene = { ...resolveTimes(rest, toSec, ''), newChapter: !!newChapter, index: si, start: cursor, frames, length, lines, captions }
    if (s.type === 'presenter') scene.clips = splitClips(scene, cfg)
    cursor += length
    return scene
  })
}

/** 話す映像は1本の長さに上限があるので、文の切れ目で分ける */
function splitClips(scene, cfg) {
  const { fps } = cfg.video
  const max = cfg.presenter.maxClipSeconds
  const snap = t => Math.round(t * fps) / fps
  // 文と文の間の真ん中を、分けてよい位置にする
  const cuts = scene.lines.slice(1).map((l, i) => snap((scene.lines[i].end + l.start) / 2))
  const parts = Math.ceil(scene.length / max)
  const clips = []
  let from = 0
  for (let p = parts; p > 1; p--) {
    const ideal = from + (scene.length - from) / p
    const ok = cuts.filter(c => c > from + 4 && c - from <= max && scene.length - c >= 4)
    if (!ok.length) throw new Error(`${scene.id}: ${max}秒以内で分けられる文の切れ目がありません。文を短くしてください`)
    const c = ok.reduce((a, b) => (Math.abs(b - ideal) < Math.abs(a - ideal) ? b : a))
    clips.push([from, c])
    from = c
  }
  clips.push([from, scene.length])
  if (clips.some(([a, b]) => b - a > max + 0.01)) {
    // 均等に切れないときは、入るだけ詰める
    clips.length = 0
    from = 0
    while (scene.length - from > max) {
      const ok = cuts.filter(c => c > from + 4 && c - from <= max)
      if (!ok.length) throw new Error(`${scene.id}: ${max}秒以内で分けられる文の切れ目がありません。文を短くしてください`)
      clips.push([from, ok.at(-1)])
      from = ok.at(-1)
    }
    clips.push([from, scene.length])
  }
  return clips.map(([start, end], i) => ({ name: `${scene.id}_${i + 1}`, start, end }))
}
