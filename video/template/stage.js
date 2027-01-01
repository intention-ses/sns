// 1場面ぶんの画面を作り、seek(秒) でその瞬間の見た目にする。
// 時計を使わないので、同じ秒なら必ず同じ絵になる。
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
// 見出しの書式: ==黄色マーカー==  **青字**  改行は \n
const rich = s => esc(s).replace(/==(.+?)==/g, '<mark>$1</mark>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')
const attr = (o, kind = 'up') => `data-in="${o?.at ?? 0}" data-kind="${o?.motion ?? kind}"${o?.until != null ? ` data-out="${o.until}"` : ''}`

const DUR = { up: .35, pop: .3, fade: .35, left: .35, draw: .3 }
const clamp = x => Math.min(1, Math.max(0, x))
const ease = x => 1 - (1 - x) ** 3
const back = x => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2

let S, ICON, el
const svg = name => {
  if (!ICON[name]) throw new Error(`アイコン「${name}」がありません (lucide.dev の名前で指定)`)
  return ICON[name]
}
const icon = name => `<div class="svg">${svg(name)}</div>`

const views = {
  presenter: s => (s.overlays ?? []).map(o => {
    const side = `side ${o.side ?? 'right'}`
    if (o.src) return `<div class="${side} photo ${o.hot ? 'hot' : ''}" ${attr(o, 'fade')}><img src="${o.src}">${o.title ? `<p>${rich(o.title)}</p>` : ''}</div>`
    return `<div class="${side} pane" ${attr(o, 'pop')}>${o.icon ? icon(o.icon) : ''}${o.title ? `<div class="t">${rich(o.title)}</div>` : ''}${o.text ? `<div class="d">${rich(o.text)}</div>` : ''}${o.items ? `<ol>${o.items.map((t, i) => `<li><b>${i + 1}</b>${rich(t)}</li>`).join('')}</ol>` : ''}</div>`
  }).join('') + (s.draft ? `<div class="draft">${esc(s.draft)}</div>` : ''),

  diagram: s => body(s, `<div class="row">${s.items.map((c, i) => c.arrow
    ? `<div class="arrow" ${attr({ at: c.at ?? s.items[i + 1]?.at }, 'left')}>${svg(c.arrow === true ? 'arrow-right' : c.arrow)}</div>`
    : `<div class="card ${c.hot ? 'hot' : ''}" ${attr(c)}>${c.src ? `<img src="${c.src}">` : ''}${c.icon ? icon(c.icon) : ''}${c.title ? `<div class="t">${rich(c.title)}</div>` : ''}${c.text ? `<div class="d">${rich(c.text)}</div>` : ''}</div>`).join('')}</div>`),

  compare: s => body(s, `<div class="row">${[['', s.left, 'x'], ['good', s.right, 'check']].map(([k, c, ic]) =>
    `<div class="col ${k}" ${attr(c)}><h2>${rich(c.title)}</h2><ul>${c.items.map(t => { const o = typeof t === 'string' ? { text: t, at: c.at } : t; return `<li ${attr(o, 'fade')}>${icon(o.icon ?? ic)}<span>${rich(o.text)}</span></li>` }).join('')}</ul></div>`).join('')}</div>`),

  prompt: s => body(s, `<div class="win ${s.theme === 'dark' ? 'dark' : ''}" ${attr({ at: 0 })}>
    <div class="app">${icon(s.icon ?? 'sparkles')}${esc(s.app ?? 'AIチャット')}</div>
    <div class="box"><span class="ghost">${esc(s.prompt)}</span><span class="typed"></span><div class="send">${svg('arrow-up')}</div></div>
    ${s.reply ? `<div class="reply" ${attr(s.reply)}>${rich(s.reply.text)}</div>` : ''}</div>
    <div class="ring"></div><div class="cursor">${svg('mouse-pointer-2')}</div>`),

  media: s => body(s, `<div class="media" id="media"><div class="zoom">${s.video ? '' : `<img src="${s.src}">`}${marks(s)}</div></div>`) + small(s),

  html: s => body(s, `<div class="fragment" ${s.fragmentMotion === 'none' ? '' : attr({ at: 0 }, 'fade')}>${s.fragment}</div>`) + small(s),

  list: s => body(s, `<div class="list" style="grid-template-rows:repeat(${Math.ceil(s.items.length / (s.columns ?? 2))},auto)" ${attr({ at: 0 })}>${s.items.map(t => (typeof t === 'string' ? { text: t } : t)).map((t, i) => `<div data-focus="${t.at ?? 0}"><b>${t.no ?? i + 1}</b><span>${rich(t.text)}</span></div>`).join('')}</div>`),

  endcard: s => `<div class="body end"><h1 ${attr({ at: 0 }, 'fade')}>${rich(s.heading ?? 'Thank you')}</h1><div class="slots"><div class="slot"></div><div class="face"></div><div class="slot"></div></div>${s.text ? `<p>${rich(s.text)}</p>` : ''}</div>`,
}
const small = s => (s.caution ? `<div class="small">${esc(s.caution)}</div>` : '')
const marks = s => (s.boxes ?? []).map(b => `<div class="mark" style="left:${b.x}%;top:${b.y}%;width:${b.w}%;height:${b.h}%" ${attr(b, 'draw')}></div>`).join('')
const body = (s, inner) => `<div class="body">${s.heading ? `<h1 ${attr({ at: s.headingAt ?? 0 }, 'fade')}>${rich(s.heading)}</h1>` : ''}${inner}${s.note ? `<div class="note" ${attr(s.note, 'pop')}>${rich(s.note.text)}</div>` : ''}</div>`

function chrome(s, channel) {
  const c = s.chapter
  const badge = c && s.type !== 'endcard'
    ? `<div class="badge ${c.no ? '' : 'plain'}"${s.newChapter ? ' data-in="0" data-kind="left"' : ''}>${c.no ? `<b>${esc(c.no)}</b>` : ''}${esc(c.title)}</div>` : ''
  const name = channel.accent ? esc(channel.name).replace(esc(channel.accent), m => `<mark>${m}</mark>`) : esc(channel.name)
  return badge + (channel.name ? `<div class="channel"><i></i><i></i><span><p>${name}</p></span></div>` : '') + '<div class="caption"></div>'
}

window.setScene = async (scene, { channel, icons, opaque }) => {
  S = scene
  ICON = icons
  el = document.getElementById('stage')
  el.className = opaque ? 'opaque' : ''
  el.innerHTML = views[S.type](S) + chrome(S, channel)
  await document.fonts.load('700 40px "Noto Sans JP"', 'あ')
  await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => { throw new Error(`画像を読めません: ${i.src}`) })))
  fit()
  S.moving = [...el.querySelectorAll('[data-in]')].map(n => ({ n, in: +n.dataset.in, out: n.dataset.out == null ? null : +n.dataset.out, kind: n.dataset.kind }))
  S.focus = [...el.querySelectorAll('[data-focus]')].map(n => ({ n, at: +n.dataset.focus }))
  if (S.type === 'prompt') plan()
  seek(0)
  await document.fonts.ready
  // 字幕で初めて出る文字のフォントも先に読んでおく
  const text = el.textContent + S.captions.map(c => c.text).join('')
  await Promise.all([500, 700, 900].map(w => document.fonts.load(`${w} 40px "Noto Sans JP"`, text)))
  return { windows: windows(), rect: rect(), overflow: overflow() }
}

/** 操作画面を、比率を保ったまま枠いっぱいに置く */
function fit() {
  const m = document.getElementById('media')
  if (!m) return
  const img = m.querySelector('img')
  const ratio = S.video ? S.video.width / S.video.height : img.naturalWidth / img.naturalHeight
  const H = 800 - (S.heading ? 130 : 0) - (S.note ? 120 : 0)
  const w = Math.min(1640, H * ratio)
  m.style.width = `${Math.round(w / 2) * 2}px`
  m.style.height = `${Math.round(w / ratio / 2) * 2}px`
}
const rect = () => {
  const m = document.getElementById('media')
  if (!m || !S.video) return null
  const r = m.getBoundingClientRect()
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
}

/** 入力とクリックの時刻を決める */
function plan() {
  const first = S.promptAt ?? .5
  const until = S.replyAt ?? S.reply?.at ?? S.length - .6
  S.type0 = first
  S.type1 = Math.min(first + [...S.prompt].length / 28, until - .9)
  S.click = S.type1 + .6
}

function windows() {
  const w = S.moving.flatMap(m => [[m.in, m.in + DUR[m.kind]], ...(m.out == null ? [] : [[m.out, m.out + .25]])])
  w.push(...S.focus.map(f => [f.at, f.at + .25]))
  w.push(...S.captions.flatMap(c => [[c.start, c.start], [c.end, c.end]]))
  for (const z of S.zoom ?? []) w.push([z.at, z.at + .6])
  if (S.type === 'prompt') w.push([S.type0, S.type1 + .1], [S.type1, S.click + .5])
  return w
}

/** はみ出しを見つける。字幕は1行に収まっているかも見る */
function overflow() {
  const bad = []
  const safe = { l: 0, r: 1920, t: 20, b: 950 }
  for (const n of el.querySelectorAll('.body > *:not(.ring):not(.cursor), .side, .badge')) {
    const r = n.getBoundingClientRect()
    if (r.left < safe.l || r.right > safe.r || r.top < safe.t || r.bottom > safe.b) bad.push(`${n.className || n.tagName} が画面または字幕の位置にはみ出しています (${Math.round(r.top)}〜${Math.round(r.bottom)}px)`)
  }
  const cap = el.querySelector('.caption')
  for (const c of S.captions) {
    cap.innerHTML = `<span>${c.html}</span>`
    const w = cap.firstChild.getBoundingClientRect().width
    if (w > 1560) bad.push(`字幕が長すぎます: ${c.text}`)
  }
  return bad
}

window.seek = t => {
  for (const m of S.moving) {
    const p = clamp((t - m.in) / DUR[m.kind])
    const q = m.out == null ? 1 : 1 - clamp((t - m.out) / .25)
    const e = ease(p)
    m.n.style.opacity = m.kind === 'pop' ? Math.min(1, p * 2) * q : e * q
    m.n.style.transform = {
      up: `translateY(${(1 - e) * 36}px)`,
      left: `translateX(${(1 - e) * -40}px)`,
      pop: `scale(${p === 0 ? .6 : .6 + .4 * back(p)})`,
      draw: `scale(${1.12 - .12 * e})`,
      fade: 'none',
    }[m.kind]
  }
  const now = S.focus.filter(f => f.at <= t).at(-1)
  for (const f of S.focus) {
    f.n.style.opacity = f.at <= t ? .3 + .7 * ease(clamp((t - f.at) / .25)) : .3
    f.n.querySelector('span').className = f === now && f.at > 0 ? 'mk' : ''
  }
  const z = el.querySelector('.zoom')
  if (z) {
    let cur = { s: 1, x: 50, y: 50 }
    for (const k of S.zoom ?? []) {
      if (t < k.at) break
      const e = ease(clamp((t - k.at) / .6))
      const to = { s: k.scale, x: k.x ?? 50, y: k.y ?? 50 }
      cur = { s: cur.s + (to.s - cur.s) * e, x: cur.x + (to.x - cur.x) * e, y: cur.y + (to.y - cur.y) * e }
    }
    // (x, y)% の点が枠の中央に来るように拡大し、端は枠の外に出さない
    const W = z.clientWidth, H = z.clientHeight
    const tx = Math.min(0, Math.max(W - W * cur.s, W / 2 - (W * cur.s * cur.x) / 100))
    const ty = Math.min(0, Math.max(H - H * cur.s, H / 2 - (H * cur.s * cur.y) / 100))
    z.style.transform = `translate(${tx}px, ${ty}px) scale(${cur.s})`
  }
  if (S.type === 'prompt') {
    const chars = [...S.prompt]
    const p = clamp((t - S.type0) / (S.type1 - S.type0))
    const typed = el.querySelector('.typed')
    typed.textContent = chars.slice(0, Math.round(p * chars.length)).join('')
    typed.classList.toggle('done', t >= S.click)
    const box = el.querySelector('.send').getBoundingClientRect()
    const base = el.querySelector('.body').getBoundingClientRect()
    const e = ease(clamp((t - S.type1) / .5))
    const to = { x: box.x - base.x + box.width / 2, y: box.y - base.y + box.height / 2 }
    const cur = el.querySelector('.cursor')
    cur.style.opacity = t < S.type1 ? 0 : 1
    cur.style.left = `${to.x + (1 - e) * 130 - 6}px`
    cur.style.top = `${to.y + (1 - e) * 110 - 4}px`
    const k = clamp((t - S.click) / .4)
    const ring = el.querySelector('.ring')
    ring.style.opacity = k > 0 && k < 1 ? 1 - k : 0
    ring.style.left = `${to.x - 45}px`
    ring.style.top = `${to.y - 45}px`
    ring.style.transform = `scale(${.5 + k * .9})`
  }
  const c = S.captions.find(c => t >= c.start - 1e-6 && t < c.end - 1e-6)
  const cap = el.querySelector('.caption')
  const html = c ? `<span>${c.html}</span>` : ''
  if (cap.innerHTML !== html) cap.innerHTML = html
}
