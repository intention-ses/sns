// ナレーション・BGM・効果音を1本にまとめる
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { decode, ffmpeg, RATE, writeWav } from './media.mjs'

const cache = new Map()
const load = f => cache.get(f) ?? cache.set(f, decode(f)).get(f)

function put(track, samples, at, gain = 1, from = 0, length = Infinity) {
  const o = Math.round(at * RATE)
  const a = Math.round(from * RATE)
  const n = Math.min(samples.length - a, Math.round(length * RATE), track.length - o)
  const edge = Math.round(.004 * RATE)
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / edge, (n - i) / edge)
    track[o + i] += samples[a + i] * gain * fade
  }
}

export function narration(scenes, from, length) {
  const track = new Float32Array(Math.round(length * RATE))
  for (const s of scenes) for (const l of s.lines) {
    const at = s.start + l.start - from
    if (at > -.001 && at < length) put(track, load(l.voice.file), Math.max(0, at), 1, l.voice.from, l.voice.length)
  }
  return track
}

/** 話す映像に渡す音声を書き出す */
export function writeClipAudio(scene, clip, file) {
  writeWav(file, narration([{ ...scene, start: 0 }], clip.start, clip.end - clip.start))
}

const lufs = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'])
  return JSON.parse(r.stderr.toString().match(/\{[^{}]+\}\s*$/)[0])
}

export function mix(timeline, cfg, dir, root) {
  const total = timeline.at(-1).start + timeline.at(-1).length
  const A = cfg.audio
  const voice = join(dir, 'build', 'voice.wav')
  const sfx = join(dir, 'build', 'sfx.wav')
  const out = join(dir, 'build', 'mix.wav')
  writeWav(voice, narration(timeline, 0, total))

  // 効果音: 見出しが変わるとき、カードが出るとき、送信を押すとき
  const fx = new Float32Array(Math.round(total * RATE))
  const g = 10 ** (A.sfxDb / 20)
  const one = (name, at, k = 1) => { const f = join(root, 'assets', 'sfx', `${name}.wav`); if (A.sfxDb > -60 && existsSync(f)) put(fx, load(f), Math.max(0, at), g * k) }
  for (const s of timeline) {
    if (s.newChapter) one('turn', s.start)
    for (const o of s.overlays ?? []) one('pop', s.start + (o.at ?? 0), .8)
    if (s.type === 'diagram') for (const c of s.items) if (!c.arrow && c.at > .5) one('pop', s.start + c.at, .5)
    for (const b of s.boxes ?? []) one('pop', s.start + (b.at ?? 0), .6)
  }
  writeWav(sfx, fx)

  // 声の大きさを先にそろえ、BGMは声が出ている間だけさらに下げる
  const silent = narrationIsSilent(voice)
  const level = f => { const v = +lufs(['-i', f]).input_i; return isFinite(v) ? A.lufs - v : 0 }
  const even = join(dir, 'build', 'voice_even.wav')
  const raw = join(dir, 'build', 'mix_raw.wav')
  if (!silent) ffmpeg(['-i', voice, '-af', `volume=${level(voice).toFixed(2)}dB,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120`, '-ar', String(RATE), '-c:a', 'pcm_f32le', even])
  const gain = silent ? 0 : level(even)
  const bgm = A.bgm && [join(dir, A.bgm), join(dir, '..', '..', A.bgm), join(root, A.bgm)].find(existsSync)
  const inputs = ['-i', silent ? voice : even, '-i', sfx, ...(bgm ? ['-stream_loop', '-1', '-i', bgm] : [])]
  const f = [
    `[0:a]volume=${gain.toFixed(2)}dB,asplit=2[v][key]`,
    bgm
      ? `[2:a]aformat=channel_layouts=stereo,volume=${A.bgmDb + 9}dB,atrim=duration=${total},afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, total - 2)}:d=2[b0];[b0][key]sidechaincompress=threshold=0.02:ratio=6:attack=40:release=500[b];[v]aformat=channel_layouts=stereo[vs];[1:a]aformat=channel_layouts=stereo[x];[vs][b][x]amix=inputs=3:normalize=0[o]`
      : '[key]anullsink;[v]aformat=channel_layouts=stereo[vs];[1:a]aformat=channel_layouts=stereo[x];[vs][x]amix=inputs=2:normalize=0[o]',
  ]
  ffmpeg([...inputs, '-filter_complex', f.join(';'), '-map', '[o]', '-t', String(total), '-ar', String(RATE), '-c:a', 'pcm_f32le', raw])
  // 最後に全体の音量を目標に合わせ、山だけを抑える（リミッターで下がるぶんを1回だけ足す）
  const finish = g => ffmpeg(['-i', raw, '-af', `volume=${g.toFixed(2)}dB,aresample=192000,alimiter=limit=0.82:level=disabled,aresample=${RATE}`, '-c:a', 'pcm_s16le', out])
  const g1 = silent ? 0 : level(raw)
  finish(g1)
  if (!silent) finish(g1 + Math.min(2, Math.max(0, level(out))))
  return { file: out, silent }
}

const narrationIsSilent = f => !decode(f, 8000).some(v => Math.abs(v) > .002)

export { lufs }
