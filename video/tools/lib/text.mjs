// 台本の1文を扱う関数。字幕の強調は [[語句]] で書く。
import { loadDefaultJapaneseParser } from 'budoux'

const parser = loadDefaultJapaneseParser()
const PUNCT = /[、。？！?!]/

/** "[[無料]]です" → { plain: "無料です", marks: [[0, 2]] } */
export function parseMarks(text) {
  let plain = ''
  const marks = []
  let open = -1
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('[[', i)) { open = plain.length; i++; continue }
    if (text.startsWith(']]', i) && open >= 0) { marks.push([open, plain.length]); open = -1; i++; continue }
    plain += text[i]
  }
  if (open >= 0) throw new Error(`[[ が閉じられていません: ${text}`)
  return { plain, marks }
}

/** 字幕を切ってよい位置で分けた断片。英数字の途中や文節の途中では切らない。 */
function phrases(plain, max) {
  const out = []
  for (const p of parser.parse(plain)) {
    // 句読点の直後でも切れるようにする
    let buf = ''
    for (const ch of p) {
      buf += ch
      if (PUNCT.test(ch)) { out.push(buf); buf = '' }
    }
    if (buf) out.push(buf)
  }
  // 句読点や閉じかっこだけの断片は前に付ける
  const merged = []
  for (const p of out) {
    if (merged.length && /^[、。？！?!」』）)]+$/.test(p)) merged[merged.length - 1] += p
    else merged.push(p)
  }
  return merged.flatMap(p => {
    if (p.length <= max) return [p]
    const cut = []
    for (let i = 0; i < p.length; i += max) cut.push(p.slice(i, i + max))
    return cut
  })
}

/** 1文を字幕の単位に分ける。返り値は [開始文字, 終了文字) の配列。 */
export function splitCaption(plain, { maxChars, targetChars }) {
  const ph = phrases(plain, maxChars)
  const n = ph.length
  const best = Array(n + 1).fill(Infinity)
  const prev = Array(n + 1).fill(0)
  best[0] = 0
  for (let j = 1; j <= n; j++) {
    let len = 0
    for (let i = j - 1; i >= 0; i--) {
      len += ph[i].length
      const shown = len - (/[、。]$/.test(ph[j - 1]) ? 1 : 0)
      if (shown > maxChars) break
      let cost = ((targetChars - shown) / targetChars) ** 2 * 10
      if (shown < 7) cost += 12
      if (j < n && !PUNCT.test(ph[j - 1].slice(-1))) cost += 6
      // 「〜」の中では切らない
      const head = ph.slice(0, j).join('')
      if (count(head, '「') > count(head, '」')) cost += 15
      if (best[i] + cost < best[j]) { best[j] = best[i] + cost; prev[j] = i }
    }
  }
  const cuts = []
  for (let j = n; j > 0; j = prev[j]) cuts.unshift([prev[j], j])
  let pos = 0
  return cuts.map(([a, b]) => {
    const start = pos
    pos += ph.slice(a, b).join('').length
    return [start, pos]
  })
}

const count = (s, c) => s.split(c).length - 1

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** 字幕1枚分のHTML。末尾の「、」「。」は表示しない。 */
export function captionHtml(plain, marks, [start, end]) {
  let stop = end
  while (stop > start && /[、。]/.test(plain[stop - 1])) stop--
  let html = ''
  let on = false
  for (let i = start; i < stop; i++) {
    const hit = marks.some(([a, b]) => i >= a && i < b)
    if (hit !== on) { html += hit ? '<em>' : '</em>'; on = hit }
    html += esc(plain[i])
  }
  return html + (on ? '</em>' : '')
}
