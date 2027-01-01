import test from 'node:test'
import assert from 'node:assert/strict'
import { captionHtml, parseMarks, splitCaption } from './lib/text.mjs'
import { buildTimeline, parseProject } from './lib/timeline.mjs'
import { align, weight } from './lib/voice.mjs'

const cfg = { video: { fps: 30 }, timing: { lead: .25, lineGap: .3, tail: .25, chapterGap: .45 }, captions: { maxChars: 26, targetChars: 20 }, presenter: { maxClipSeconds: 28 } }
const say = l => ({ file: '', from: 0, length: l.plain.length / 7, charTime: i => i / 7 })
const make = (scenes, c = cfg) => { const s = parseProject({ scenes }); return buildTimeline(s, s.map(x => x.lines.map(say)), c) }

test('強調の記号は読み上げと字幕の文字数に入らない', () => {
  const { plain, marks } = parseMarks('基本は[[無料]]です。')
  assert.equal(plain, '基本は無料です。')
  assert.equal(captionHtml(plain, marks, [0, plain.length]), '基本は<em>無料</em>です')
  assert.throws(() => parseMarks('[[閉じ忘れ'))
})

test('字幕は上限を超えず、文字を落とさず、英数字の途中で切れない', () => {
  const texts = [
    'そんなときは、AIに冷蔵庫の中身を伝えるだけで、1週間分の献立表を作ってもらえます。',
    'チャットで聞くだけでなく自分専用のアプリにしておくと毎日開くだけで手伝ってくれるので頼れる相棒になります。',
    'ChatGPTとClaudeとGeminiを、同じ質問で比べてみました。',
  ]
  for (const t of texts) {
    const cuts = splitCaption(t, cfg.captions)
    assert.equal(cuts.map(c => t.slice(...c)).join(''), t)
    for (const [a, b] of cuts) {
      assert.ok(t.slice(a, b).replace(/[、。]$/, '').length <= 26, t.slice(a, b))
      if (a > 0) assert.ok(!(/[A-Za-z0-9]/.test(t[a - 1]) && /[A-Za-z0-9]/.test(t[a])), t.slice(a - 3, a + 3))
    }
  }
})

test('登場の時刻は語句に合う。ない語句や行は止める', () => {
  const s = lines => [{ id: 'a', type: 'diagram', items: [{ title: 'x', at: '1:人数' }], lines }]
  const [a] = make(s(['はじめに。', '食材と人数です。']))
  assert.ok(Math.abs(a.items[0].at - (a.lines[1].start + 3 / 7)) < 1e-9)
  assert.throws(() => make(s(['はじめに。', '食材です。'])), /人数/)
  assert.throws(() => make(s(['はじめに。'])), /1 行目がありません/)
})

test('場面の長さはコマの整数倍で、隙間なく続く', () => {
  const tl = make([{ id: 'a', type: 'diagram', items: [], lines: ['あいうえお。', 'かきくけこさ。'] }, { id: 'b', type: 'endcard', duration: 3.01 }])
  for (const s of tl) assert.equal(Math.round(s.length * 30), s.frames)
  assert.equal(tl[1].start, tl[0].length)
})

test('長い話す映像は、文の切れ目で上限以内に分かれ、場面全体を覆う', () => {
  const lines = Array.from({ length: 14 }, (_, i) => `これは${i}番目の少し長めの説明の文章になっています。`)
  const [s] = make([{ id: 'p', type: 'presenter', lines }])
  assert.ok(s.clips.length > 1)
  assert.equal(s.clips[0].start, 0)
  assert.equal(s.clips.at(-1).end, s.length)
  s.clips.forEach((c, i) => {
    assert.ok(c.end - c.start <= 28.01 && c.end - c.start >= 4)
    if (i) assert.equal(c.start, s.clips[i - 1].end)
    assert.ok(s.lines.every(l => !(l.start < c.end - .01 && l.end > c.end + .01) || i === s.clips.length - 1))
  })
})

/** 声のかわりに雑音を並べた音声を作る。文の間と読点に無音を入れる */
function fake(lines) {
  const R = 48000
  const out = []
  const truth = []
  let seed = 3
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const push = (sec, amp) => { for (let i = 0; i < sec * R; i++) out.push(amp * (rnd() * 2 - 1)) }
  push(.2, .0005)
  for (const l of lines) {
    const start = out.length / R
    l.split(/(?<=、)/).forEach((c, i) => { if (i && rnd() > .3) push(.15 + rnd() * .25, .0005); push([...c].reduce((a, x) => a + weight(x), 0) * .13 * (.9 + rnd() * .2), .2) })
    truth.push([start, out.length / R])
    push(.4 + rnd() * .4, .0005)
  }
  return { samples: Float32Array.from(out), truth }
}

test('1本の音声を、読点の間に惑わされずに文ごとに区切る', () => {
  const lines = ['毎日の献立を考えるの、地味に大変じゃないですか？', 'そんなときは、AIに冷蔵庫の中身を伝えるだけで、1週間分の献立表を作ってもらえます。', '今回は、そのまま使える頼み方を、順番に紹介します。', '家にある食材を伝える。', '食べる人数を伝える。', 'この3つを覚えておけば、献立に悩む時間がぐっと減ります。']
  const { samples, truth } = fake(lines)
  align(samples, lines).forEach((p, i) => {
    assert.ok(Math.abs(p.from + .04 - truth[i][0]) < .05, `${i} 始まり`)
    assert.ok(Math.abs(p.to - .1 - truth[i][1]) < .05, `${i} 終わり`)
    assert.ok(p.starts.every((t, k) => k === 0 || t >= p.starts[k - 1]))
    assert.equal(p.starts.length, lines[i].length)
  })
  assert.throws(() => align(samples.slice(0, 48000), lines), /切れ目が足りません/)
})

test('文の間が読点の間より短くても、かぎ括弧で間があいても区切れる', () => {
  const R = 48000
  const say = [[['そんなときは、', .45], ['地味に大変な作業も楽になります。', .2]], [['ただ', .4], ['「献立を考えて」', .4], ['と頼むと、', .45], ['家にない食材が並びます。', .2]], [['これで安心です。', .2]]]
  const out = []
  const truth = []
  for (const l of say) {
    const start = out.length / R
    for (const [i, [c, gap]] of l.entries()) {
      const n = [...c].reduce((a, x) => a + weight(x), 0) * .12 * R
      for (let k = 0; k < n; k++) out.push(.2 * Math.sin(k * .05))
      if (i === l.length - 1) truth.push([start, out.length / R])
      for (let k = 0; k < gap * R; k++) out.push(0)
    }
  }
  align(Float32Array.from(out), say.map(l => l.map(c => c[0]).join(''))).forEach((p, i) => {
    assert.ok(Math.abs(p.from - truth[i][0]) < .15 && Math.abs(p.to - truth[i][1]) < .15, `${i}`)
  })
})
