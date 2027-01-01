// 場面ごとに、絵が変わる瞬間だけを撮影して動画にする
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { decode, duration, ffmpegPipe } from './media.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const ICON_DIR = new URL('../../node_modules/lucide-static/icons/', import.meta.url)
const STAGE = new URL('../../template/stage.html', import.meta.url).href
const TEMPLATE = ['stage.html', 'stage.css', 'stage.js'].map(f => readFileSync(new URL(`../../template/${f}`, import.meta.url))).join('')
const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']

const isVideo = f => /\.(mp4|mov|webm|m4v)$/i.test(f ?? '')

function collectIcons(node, out = new Set(['arrow-right', 'arrow-up', 'mouse-pointer-2', 'sparkles', 'x', 'check'])) {
  if (Array.isArray(node)) node.forEach(v => collectIcons(v, out))
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'icon' || k === 'arrow') && typeof v === 'string') out.add(v)
      else collectIcons(v, out)
    }
  }
  return out
}

function loadIcons(scene) {
  const icons = {}
  for (const n of collectIcons(scene)) {
    const f = new URL(`${n}.svg`, ICON_DIR)
    if (!/^[a-z0-9-]+$/.test(n) || !existsSync(f)) throw new Error(`${scene.id}: アイコン「${n}」がありません (lucide.dev の名前で指定してください)`)
    icons[n] = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim()
  }
  return icons
}

/** 素材のパスを、ブラウザが読める形に直す */
function prepare(scene, dir, root) {
  const s = structuredClone({ ...scene, lines: undefined })
  const files = []
  const find = p => {
    const f = [resolve(dir, p), resolve(root, p)].find(existsSync)
    if (!f) throw new Error(`${scene.id}: 素材が見つかりません: ${p}`)
    files.push(f)
    return f
  }
  const walk = n => {
    if (Array.isArray(n)) n.forEach(walk)
    else if (n && typeof n === 'object') {
      if (typeof n.src === 'string' && !isVideo(n.src) && n !== s) n.src = pathToFileURL(find(n.src)).href
      Object.values(n).forEach(walk)
    }
  }
  walk(s)
  if (s.type === 'media') {
    const f = find(s.src)
    if (isVideo(f)) {
      const [width, height] = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).stdout.toString().trim().split(',').map(Number)
      s.video = { file: f, width, height }
    } else s.src = pathToFileURL(f).href
  }
  if (s.type === 'html') {
    const f = find(s.src)
    s.fragment = readFileSync(f, 'utf8').replace(/data-at="([^"]+)"/g, (_, v) => {
      const at = scene.fragmentTimes?.[v]
      if (at == null) throw new Error(`${scene.id}: ${s.src} の data-at="${v}" が times にありません`)
      return `data-in="${at}" data-kind="up"`
    })
  }
  return { s, files }
}

/** 生成された映像の声と元の音声のずれ(秒)。正なら映像側が遅れている */
export function lag(clip, wav) {
  const R = 8000
  const env = f => {
    const a = decode(f, R)
    const n = Math.floor(a.length / 40)
    const e = new Float32Array(n)
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < 40; k++) s += Math.abs(a[i * 40 + k]); e[i] = s / 40 }
    const m = e.reduce((x, y) => x + y, 0) / n
    return e.map(v => v - m)
  }
  const a = env(clip)
  const b = env(wav)
  let best = { v: -Infinity, d: 0 }
  let norm = 0
  for (const v of b) norm += v * v
  for (let d = -120; d <= 120; d++) {
    let v = 0
    for (let i = 0; i < b.length; i++) if (i + d >= 0 && i + d < a.length) v += a[i + d] * b[i]
    if (v > best.v) best = { v, d }
  }
  return { seconds: best.d / 200, score: best.v / (norm || 1) }
}

/** 下に敷く映像があるときの ffmpeg の入力と合成 */
function layers(scene, s, rect, cfg, dir, log) {
  const { width: W, height: H, fps } = cfg.video
  const still = ['-loop', '1', '-framerate', String(fps)]
  if (scene.type === 'presenter') {
    const inputs = []
    const filters = []
    const tags = []
    scene.clips.forEach((c, i) => {
      const len = c.end - c.start
      const file = join(dir, 'clips', `${c.name}.mp4`)
      let pre = ''
      if (existsSync(file)) {
        const wav = join(dir, 'clips', `${c.name}.wav`)
        const { seconds, score } = lag(file, wav)
        if (score < .3) log(`  注意: ${c.name}.mp4 の声が ${c.name}.wav と一致しません。古い映像かもしれません`)
        else if (Math.abs(seconds) > .5 / fps) {
          log(`  ${c.name}: 口の動きを ${Math.round(seconds * 1000)}ms 補正`)
          pre = seconds > 0 ? `trim=start=${seconds},setpts=PTS-STARTPTS,` : `tpad=start_duration=${-seconds}:start_mode=clone,`
        }
        inputs.push('-i', file)
      } else {
        const img = [resolve(dir, '..', '..', cfg.presenter.still)].find(existsSync)
        if (img) inputs.push(...still, '-t', String(len), '-i', img)
        else inputs.push('-f', 'lavfi', '-t', String(len), '-i', `color=0xC9CED6:s=${W}x${H}:r=${fps}`)
      }
      // 2本目以降は少し寄せて、つなぎ目を意図したカットに見せる
      const k = i % 2 ? 1.06 : 1
      const w = Math.round((W * k) / 2) * 2
      const h = Math.round((H * k) / 2) * 2
      filters.push(`[${i}:v]${pre}fps=${fps},scale=${w}:${h}:force_original_aspect_ratio=increase:out_color_matrix=bt709:out_range=tv,crop=${W}:${H}:(iw-${W})/2:(ih-${H})/3,setsar=1,tpad=stop_mode=clone:stop_duration=10,trim=duration=${len},setpts=PTS-STARTPTS,format=yuv420p[c${i}]`)
      tags.push(`[c${i}]`)
    })
    filters.push(tags.length > 1 ? `${tags.join('')}concat=n=${tags.length}:v=1[bg]` : '[c0]null[bg]')
    return { inputs, filters, count: scene.clips.length }
  }
  const from = s.from ?? 0
  const speed = s.speed ?? 1
  const need = scene.length * speed
  const have = duration(s.video.file) - from
  if (have < need - .5) log(`  注意: ${scene.id} の操作画面は ${have.toFixed(1)}秒しかなく、最後の絵で ${((need - have) / speed).toFixed(1)}秒止まります`)
  return {
    inputs: ['-f', 'lavfi', '-t', String(scene.length), '-i', `color=0xF4F6FA:s=${W}x${H}:r=${fps},format=rgb24,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p`, '-ss', String(from), '-i', s.video.file],
    filters: [`[1:v]setpts=(PTS-STARTPTS)/${speed},fps=${fps},scale=${rect.w}:${rect.h}:out_color_matrix=bt709:out_range=tv,setsar=1,tpad=stop_mode=clone:stop_duration=600,trim=duration=${scene.length}[v]`, `[0:v][v]overlay=${rect.x}:${rect.y}:shortest=1[bg]`],
    count: 2,
  }
}

async function renderScene(page, scene, cfg, dir, root, opts, log) {
  const { fps } = cfg.video
  const { s, files } = prepare(scene, dir, root)
  const clipFiles = (scene.clips ?? []).map(c => join(dir, 'clips', `${c.name}.mp4`)).filter(existsSync)
  const under = scene.type === 'presenter' || !!s.video
  if (scene.type === 'presenter' && clipFiles.length < scene.clips.length) s.draft = '仮の映像（話す映像はまだありません）'
  const stamp = f => `${f}:${statSync(f).size}:${statSync(f).mtimeMs}`
  const key = createHash('sha1').update(JSON.stringify([s, TEMPLATE, cfg.channel, cfg.video, opts.crf, files.map(stamp), clipFiles.map(stamp)])).digest('hex').slice(0, 12)
  const out = join(dir, 'build', 'scenes', `${String(scene.index).padStart(3, '0')}_${scene.id}_${key}.mp4`)

  await page.goto(STAGE)
  const info = await page.evaluate(([a, b]) => window.setScene(a, b), [s, { channel: cfg.channel, icons: loadIcons(scene), opaque: !under }])
  for (const b of info.overflow) log(`  注意: ${scene.id}: ${b}`)
  if (opts.checkOnly || existsSync(out)) return { out, warnings: info.overflow.length }

  // 絵が変わるコマの番号
  const change = new Set([0])
  for (const [a, b] of info.windows) for (let f = Math.max(0, Math.floor(a * fps)); f <= Math.min(scene.frames - 1, Math.ceil(b * fps)); f++) change.add(f)
  const keys = [...change].sort((a, b) => a - b)

  const args = []
  if (under) {
    const l = layers(scene, s, info.rect, cfg, dir, log)
    args.push(...l.inputs, '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0',
      '-filter_complex', [...l.filters, `[${l.count}:v]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuva420p[ui]`, '[bg][ui]overlay=shortest=1:format=yuv420[o]'].join(';'), '-map', '[o]')
  } else {
    args.push('-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
      '-vf', 'scale=in_color_matrix=bt601:in_range=full:flags=accurate_rnd+full_chroma_int,format=gbrp,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p')
  }
  const tmp = `${out}.part.mp4`
  const enc = ffmpegPipe([...args, '-an', '-frames:v', String(scene.frames), '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(opts.crf), '-pix_fmt', 'yuv420p', '-g', String(fps * 2), ...BT709, tmp])
  for (let i = 0; i < keys.length; i++) {
    await page.evaluate(t => window.seek(t), keys[i] / fps)
    const shot = await page.screenshot(under ? { type: 'png', omitBackground: true } : { type: 'jpeg', quality: 95 })
    const repeat = (keys[i + 1] ?? scene.frames) - keys[i]
    for (let r = 0; r < repeat; r++) await enc.write(shot)
  }
  await enc.end()
  renameSync(tmp, out)
  return { out, warnings: info.overflow.length }
}

export async function renderAll(timeline, cfg, dir, root, opts, log) {
  mkdirSync(join(dir, 'build', 'scenes'), { recursive: true })
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] })
  const results = Array(timeline.length)
  let next = 0
  const worker = async () => {
    const page = await browser.newPage({ viewport: { width: cfg.video.width, height: cfg.video.height } })
    page.on('pageerror', e => log(`  画面のエラー: ${e.message}`))
    while (next < timeline.length) {
      const i = next++
      results[i] = await renderScene(page, timeline[i], cfg, dir, root, opts, log)
      if (!opts.checkOnly) log(`  場面 ${i + 1}/${timeline.length} ${timeline[i].id}`)
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(opts.workers, timeline.length) }, worker)) } finally { await browser.close() }
  return results
}

/** 指定した時刻の1コマを画像にする (確認用) */
export function grab(video, seconds, out) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(seconds), '-i', video, '-frames:v', '1', '-vf', 'scale=960:-2:in_color_matrix=bt709:in_range=tv:out_range=full,format=rgb24', out])
  if (r.status !== 0) throw new Error(r.stderr.toString())
}
