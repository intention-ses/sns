// ffmpeg / ffprobe の呼び出し
import { spawn, spawnSync } from 'node:child_process'

export const RATE = 48000

export function ffmpeg(args, opts = {}) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 30, ...opts })
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr?.toString().slice(-1500)}`)
  return r
}

export function ffmpegPipe(args) {
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''
  p.stderr.on('data', d => { err += d })
  const done = new Promise((res, rej) => {
    p.on('error', rej)
    p.on('close', c => (c === 0 ? res() : rej(new Error(`ffmpeg: ${err.slice(-1500)}`))))
  })
  done.catch(() => {})
  p.stdin.on('error', () => {})
  const write = buf => new Promise(res => (p.stdin.write(buf) ? res() : p.stdin.once('drain', res)))
  return { write, end: () => { p.stdin.end(); return done }, done }
}

export function duration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  const d = parseFloat(r.stdout?.toString())
  if (!(d > 0)) throw new Error(`長さを読めません: ${file}`)
  return d
}

/** 音声をモノラルの Float32Array で読む。映像に対して遅れて始まる音声は、その分を無音で埋める */
export function decode(file, rate = RATE) {
  const { stdout } = ffmpeg(['-i', file, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1'])
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)))
}

export function writeWav(file, samples, rate = RATE) {
  ffmpeg(['-f', 'f32le', '-ac', '1', '-ar', String(rate), '-i', 'pipe:0', '-c:a', 'pcm_s16le', file], {
    input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength),
  })
}
