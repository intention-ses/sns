// ナレーション。ElevenLabs のサイト「テキスト読み上げ」で作った音声を受け取り、文ごとに区切る。
//   voice/01.txt … サイトに貼り付ける原稿（このツールが書き出す）
//   voice/01.mp3 … サイトからダウンロードした音声（mp3 / wav / m4a）
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode, ffmpeg, RATE, writeWav } from './media.mjs'

const BLOCK_CHARS = 1800
const HOP = 0.01

const spoken = l => l.say ?? l.plain

/** 原稿を、場面の切れ目で BLOCK_CHARS 以内のまとまりに分ける */
export function blocks(scenes) {
  const out = []
  let cur = null
  for (const s of scenes) {
    if (!s.lines.length) continue
    const size = s.lines.reduce((a, l) => a + spoken(l).length, 0)
    if (!cur || cur.size + size > BLOCK_CHARS) { cur = { size: 0, scenes: [] }; out.push(cur) }
    cur.size += size
    cur.scenes.push(s)
  }
  return out.map((b, i) => ({
    name: String(i + 1).padStart(2, '0'),
    lines: b.scenes.flatMap(s => s.lines),
    text: b.scenes.map(s => s.lines.map(spoken).join('\n')).join('\n\n') + '\n',
  }))
}

export function writeManuscripts(scenes, dir) {
  const d = join(dir, 'voice')
  mkdirSync(d, { recursive: true })
  return blocks(scenes).map(b => { const f = join(d, `${b.name}.txt`); writeFileSync(f, b.text); return { ...b, file: f } })
}

/** 読み上げの長さの見積もり。漢字は約2拍、小さい「ゃゅょ」は数えない */
export function weight(ch) {
  if (/[ぁぃぅぇぉゃゅょァィゥェォャュョ]/.test(ch)) return 0
  if (/[ぁ-んァ-ヶー]/.test(ch)) return 1
  if (/[\u4e00-\u9fff々]/.test(ch)) return 1.9
  if (/[0-9０-９]/.test(ch)) return 2
  if (/[A-Z]/.test(ch)) return 2
  if (/[a-z]/.test(ch)) return 0.7
  return 0
}
const sum = s => [...s].reduce((a, c) => a + weight(c), 0)

/** 無音の区間を探す */
function silences(samples) {
  const win = Math.round(RATE * HOP)
  const n = Math.floor(samples.length / win)
  const e = new Float32Array(n)
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < win; k++) s += samples[i * win + k] ** 2; e[i] = Math.sqrt(s / win) }
  const loud = [...e].sort((a, b) => a - b)[Math.floor(n * 0.9)]
  const th = Math.max(0.0015, loud * 0.045)
  const out = []
  for (let i = 0; i < n;) {
    if (e[i] >= th) { i++; continue }
    let j = i
    while (j < n && e[j] < th) j++
    if ((j - i) * HOP >= 0.1) out.push([i * HOP, j * HOP])
    i = j
  }
  return { list: out, total: n * HOP }
}

/** 息つぎが入りうる所（、や文末の記号）で文を分ける。拍のない切れ端は前につなげる */
function phrases(text) {
  const out = []
  let from = 0
  for (let i = 1; i <= text.length; i++) {
    const [a, b] = [text[i - 1], text[i] ?? '']
    const comma = /[、。？！?!,，…]/.test(a) && !/[、。？！?!,，…」』）)]/.test(b)
    const quote = /[「『（(]/.test(b) || (/[」』）)]/.test(a) && !/[、。？！?!,，…」』）)]/.test(b))
    if (b && !comma && !quote) continue
    const w = sum(text.slice(from, i))
    if (!w && b) continue
    // skip: 無音がなかったときの不自然さ。かぎ括弧の前後は続けて読むのがふつう
    if (!w && out.length) out.at(-1).to = i
    else out.push({ from, to: i, w, skip: comma ? 0.7 : 0.05 })
    from = i
  }
  return out
}

/**
 * 1本の音声を文ごとに分ける。
 * 句読点の並びと無音の並びを突き合わせ、読む長さの比に最も合う組み合わせを選ぶ。
 * 文の終わりは必ず無音に当てる。文の途中の読点は、無音がなくてもよい。
 */
export function align(samples, texts) {
  const { list, total } = silences(samples)
  const head = list[0]?.[0] < 0.02 ? list.shift()[1] : 0
  const tail = list.length && list.at(-1)[1] > total - 0.03 ? list.pop()[0] : total
  if (list.length < texts.length - 1) throw new Error(`音声の切れ目が足りません（文 ${texts.length} に対して無音 ${list.length} か所）。原稿と音声が合っているか確認してください`)

  // edges[j]: j番目の無音。voiced[j]: そこまでに声が出ていた時間
  const edges = [[head, head], ...list, [tail, tail]]
  const voiced = [0]
  for (let i = 1; i < edges.length; i++) voiced.push(voiced[i - 1] + edges[i][0] - edges[i - 1][1])

  const parts = texts.map(phrases)
  const ph = parts.flatMap((ps, line) => ps.map((p, i) => ({ ...p, line, last: i === ps.length - 1 })))
  const P = ph.length
  const M = edges.length - 1
  const acc = [0]
  for (const p of ph) acc.push(acc.at(-1) + p.w)
  const rate = voiced[M] / acc[P]
  const width = j => edges[j][1] - edges[j][0]
  // 長い無音ほど、どの句読点にも当てずに読み飛ばすのは不自然
  const skipped = [0]
  for (let j = 1; j <= M; j++) skipped.push(skipped[j - 1] + Math.min(3, (width(j) / 0.2) ** 2))

  const best = Array.from({ length: P + 1 }, () => new Float64Array(M + 1).fill(Infinity))
  const back = Array.from({ length: P + 1 }, () => new Array(M + 1))
  best[0][0] = 0
  for (let p = 1; p <= P; p++) for (let j = 1; j <= M; j++) {
    if ((p === P) !== (j === M)) continue
    const short = p < P && ph[p - 1].last ? 1.5 * (1 - Math.min(1, width(j) / 0.35)) : 0
    let miss = 0
    for (let q = p - 1; q >= 0; q--) {
      // q と p の間に文の終わりがあれば、そこは飛ばせない
      if (q < p - 1) { if (ph[q].last) break; miss += ph[q].skip }
      const want = rate * (acc[p] - acc[q])
      for (let k = j - 1; k >= 0; k--) {
        const got = voiced[j] - voiced[k]
        if (got > want * 2.5 + 1) break
        if (best[q][k] === Infinity) continue
        const c = best[q][k] + ((got - want) / (0.1 * want + 0.15)) ** 2 + short + miss + skipped[j - 1] - skipped[k]
        if (c < best[p][j]) { best[p][j] = c; back[p][j] = [q, k] }
      }
    }
  }
  if (best[P][M] === Infinity) throw new Error('音声を文に分けられません。原稿と音声が合っているか確認してください')

  // 句読点ごとに当てた無音。-1 は無音なし
  const hit = new Int32Array(P + 1).fill(-1)
  for (let p = P, j = M; p > 0;) { hit[p] = j; [p, j] = back[p][j] }
  hit[0] = 0

  let p0 = 0
  return texts.map((text, i) => {
    const p1 = p0 + parts[i].length
    const [a, b] = [hit[p0], hit[p1]]
    const start = edges[a][1]
    const end = edges[b][0]
    const before = i ? width(a) / 2 : head
    const after = i < texts.length - 1 ? width(b) / 2 : total - tail
    const marks = [[0, start, start]]
    for (let p = p0 + 1; p < p1; p++) if (hit[p] >= 0) marks.push([ph[p].from, ...edges[hit[p]]])
    marks.push([text.length, end, end])
    const ratio = (voiced[b] - voiced[a]) / (rate * (acc[p1] - acc[p0]))
    p0 = p1
    return { from: start - Math.min(0.04, before), to: end + Math.min(0.1, after), starts: charTimes(text, marks), ratio }
  })
}

/** 文字ごとの時刻。息つぎの間は拍数で割り振る */
function charTimes(text, marks) {
  const acc = [0]
  for (const c of text.split('')) acc.push(acc.at(-1) + weight(c))
  const out = []
  for (let k = 0; k < marks.length - 1; k++) {
    const [i0, , t0] = marks[k]
    const [i1, t1] = marks[k + 1]
    const span = acc[i1] - acc[i0] || 1
    for (let i = i0; i < i1; i++) out.push(t0 + ((t1 - t0) * (acc[i] - acc[i0])) / span)
  }
  return out
}

/** 声のデータから、時間割が使う形を作る */
function entry(line, file, a) {
  const text = spoken(line)
  const length = a.to - a.from
  const at = i => a.starts[Math.min(i, a.starts.length - 1)] - a.from
  return { file, from: a.from, length, ratio: a.ratio, charTime: text === line.plain ? at : i => at(Math.round((i * text.length) / line.plain.length)) }
}

const findAudio = (dir, name) => {
  const d = join(dir, 'voice')
  const f = existsSync(d) && readdirSync(d).find(x => x.startsWith(`${name}.`) && /\.(mp3|wav|m4a|aac|flac)$/i.test(x))
  return f ? join(d, f) : null
}

export function loadVoices(scenes, voice, dir, { mock }) {
  const tmp = join(dir, 'build')
  mkdirSync(tmp, { recursive: true })
  const map = new Map()
  const notes = []
  if (mock) {
    const file = join(tmp, 'silence.wav')
    if (!existsSync(file)) writeWav(file, new Float32Array(RATE * 60))
    for (const s of scenes) for (const l of s.lines) {
      const sec = Math.max(0.8, spoken(l).length / 7)
      map.set(l, { file, from: 0, length: sec, ratio: 1, charTime: i => (i / l.plain.length) * sec })
    }
  } else {
    for (const b of blocks(scenes)) {
      const src = findAudio(dir, b.name)
      const txt = join(dir, 'voice', `${b.name}.txt`)
      if (!src) throw new Error(`voice/${b.name}.mp3 がありません。voice/${b.name}.txt をサイトで読み上げて、音声を置いてください`)
      if (existsSync(txt) && readFileSync(txt, 'utf8') !== b.text) throw new Error(`台本が voice/${b.name}.txt から変わっています。script で原稿を書き出し直し、音声も作り直してください`)
      const tempo = voice.tempo ?? 1
      const wav = join(tmp, `voice_${b.name}_${tempo}_${statSync(src).size}.wav`)
      if (!existsSync(wav)) ffmpeg(['-i', src, '-ac', '1', '-ar', String(RATE), ...(tempo === 1 ? [] : ['-af', `atempo=${tempo}`]), '-c:a', 'pcm_s16le', wav])
      const parts = align(decode(wav), b.lines.map(spoken))
      b.lines.forEach((l, i) => {
        map.set(l, entry(l, wav, parts[i]))
        if (parts[i].ratio < 0.6 || parts[i].ratio > 1.5) notes.push(`読む長さが予想と違います（${Math.round(parts[i].ratio * 100)}%）: ${l.plain}`)
      })
    }
  }
  return { voices: scenes.map(s => s.lines.map(l => map.get(l))), notes }
}
