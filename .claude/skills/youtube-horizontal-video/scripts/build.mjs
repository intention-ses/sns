#!/usr/bin/env node
// 使い方:
//   node build.mjs check  <project>            台本・素材・はみ出しの確認だけ（声は不要）
//   node build.mjs script <project>            ElevenLabsのサイトに貼る原稿を voice/01.txt … に書き出す
//   node build.mjs voice  <project>            voice/01.mp3 … を文ごとに区切り、話す映像用の音声を書き出す
//   node build.mjs render <project> [--mock]   動画を書き出す
// <project> は project.json があるフォルダ（<作業フォルダ>/projects/<名前>）。作業フォルダの中からなら名前だけでもよい。
// --mock は声がないまま、無音で見た目だけ確認する。
// 設定は、このツールの config.json に <作業フォルダ>/config.json、project.json の config の順に重ねる。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildTimeline, parseProject } from './lib/timeline.mjs'
import { loadVoices, writeManuscripts } from './lib/voice.mjs'
import { lufs, mix, writeClipAudio } from './lib/audio.mjs'
import { duration, ffmpeg } from './lib/media.mjs'
import { grab, renderAll } from './lib/render.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const mock = argv.includes('--mock')
const [cmd, target] = argv.filter(a => !a.startsWith('--'))
const log = m => console.log(m)
const readJson = f => JSON.parse(readFileSync(f, 'utf8'))
const merge = (a, b) => { for (const [k, v] of Object.entries(b ?? {})) a[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge({ ...a[k] }, v) : v; return a }
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

async function main() {
  const base = readJson(join(root, 'config.json'))
  if (!['check', 'script', 'voice', 'render'].includes(cmd) || !target) { log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).map(l => l.slice(3)).join('\n')); process.exit(1) }

  const dir = [resolve(target), resolve('projects', target)].find(d => existsSync(join(d, 'project.json')))
  if (!dir) throw new Error(`project.json が見つかりません: ${target}`)
  const name = basename(dir)
  const project = readJson(join(dir, 'project.json'))
  const own = resolve(dir, '..', '..', 'config.json')
  const cfg = merge(merge(base, existsSync(own) && own !== join(root, 'config.json') ? readJson(own) : {}), project.config)
  const scenes = parseProject(project)

  const flat = scenes.flatMap(s => s.lines)
  if (cmd === 'script') {
    for (const b of writeManuscripts(scenes, dir)) log(`原稿: ${b.file} (${b.text.trim().length}文字)`)
    return
  }
  const silent = mock || cmd === 'check'
  const { voices, notes } = loadVoices(scenes, cfg.voice, dir, { mock: silent })
  for (const n of notes) log(`  注意: ${n}`)
  for (const [i, s] of scenes.entries()) {
    // HTMLの差し込み画面は times に出す時刻を書く
    if (s.times) s.fragmentTimes = Object.fromEntries(Object.entries(s.times).map(([k, at]) => [k, { at }]))
    if (s.type === 'html' && !s.src) throw new Error(`scenes[${i}] (${s.id}): src がありません`)
  }
  const timeline = buildTimeline(scenes, voices, cfg)
  for (const s of timeline) if (s.fragmentTimes) s.fragmentTimes = Object.fromEntries(Object.entries(s.fragmentTimes).map(([k, v]) => [k, v.at]))
  const total = timeline.at(-1).start + timeline.at(-1).length
  mkdirSync(join(dir, 'build'), { recursive: true })

  const chars = flat.reduce((a, l) => a + l.plain.length, 0)
  const talk = timeline.filter(s => s.lines.length).reduce((a, s) => a + s.length, 0)
  log(`全体 ${clock(total)} / ${scenes.length}場面 / ${chars}文字 / 話す速さ ${Math.round(chars / (talk / 60))}文字/分${silent ? '（仮の長さ）' : ''}`)

  if (cmd === 'voice') {
    for (const s of timeline) for (const l of s.lines) log(`  ${(s.start + l.start).toFixed(1).padStart(6)}秒 ${(l.end - l.start).toFixed(1)}秒 ${Math.round(l.voice.ratio * 100)}% ${l.plain}`)
    mkdirSync(join(dir, 'clips'), { recursive: true })
    for (const s of timeline) for (const c of s.clips ?? []) {
      const f = join(dir, 'clips', `${c.name}.wav`)
      writeClipAudio(s, c, f)
      log(`話す映像用: clips/${c.name}.wav ${(c.end - c.start).toFixed(1)}秒`)
    }
    return
  }

  const opts = { crf: 18, workers: 4, checkOnly: cmd === 'check' }
  if (!mock && cmd === 'render') for (const s of timeline) for (const c of s.clips ?? []) {
    const f = join(dir, 'clips', `${c.name}.wav`)
    mkdirSync(dirname(f), { recursive: true })
    writeClipAudio(s, c, f)
  }
  const parts = await renderAll(timeline, cfg, dir, root, opts, log)
  const warns = parts.reduce((a, p) => a + p.warnings, 0)
  if (cmd === 'check') { log(warns ? `注意が ${warns} 件あります` : '問題は見つかりませんでした'); return }

  // 使わなくなった場面の動画を消す
  const keep = new Set(parts.map(p => p.out))
  for (const f of readdirSync(join(dir, 'build', 'scenes'))) { const p = join(dir, 'build', 'scenes', f); if (!keep.has(p)) unlinkSync(p) }

  const audio = mix(timeline, cfg, dir, root)
  const listFile = join(dir, 'build', 'scenes.txt')
  writeFileSync(listFile, parts.map(p => `file '${p.out.replace(/'/g, "'\\''")}'`).join('\n'))
  mkdirSync(join(dir, 'out'), { recursive: true })
  const out = join(dir, 'out', `${name}${mock ? '_mock' : ''}.mp4`)
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-i', audio.file, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
  writeFileSync(join(dir, 'build', 'timeline.json'), JSON.stringify(timeline.map(s => ({ id: s.id, type: s.type, start: +s.start.toFixed(3), length: +s.length.toFixed(3), captions: s.captions.map(c => [+(s.start + c.start).toFixed(2), +(s.start + c.end).toFixed(2), c.text]) })), null, 1))

  // 各場面の終わり近くの絵を並べて確認できるようにする
  const shots = timeline.map((s, i) => { const f = join(dir, 'build', `shot_${String(i).padStart(3, '0')}.png`); grab(out, s.start + Math.max(0, s.length - .45), f); return f })
  log(`書き出し: ${out} (${clock(duration(out))}, ${(statSync(out).size / 1e6).toFixed(1)}MB)`)
  if (Math.abs(duration(out) - total) > .1) log(`  注意: 長さが予定 ${total.toFixed(2)}秒 と違います`)
  if (!audio.silent) { const l = lufs(['-i', out]); log(`音量 ${l.input_i} LUFS / 最大 ${l.input_tp} dBTP`) }
  log(`確認用の画像: ${dirname(shots[0])}/shot_*.png`)
}

main().catch(e => { console.error(`失敗: ${e.message}`); process.exit(1) })
