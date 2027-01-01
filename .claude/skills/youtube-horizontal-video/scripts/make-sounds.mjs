#!/usr/bin/env node
// BGMと効果音を計算で作る。外部の素材を使わないので、権利の確認がいらない。
// 差し替えるときは assets/bgm.ogg を上書きする。
import { dirname, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ffmpeg, RATE, writeWav } from './lib/media.mjs'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets')
mkdirSync(join(out, 'sfx'), { recursive: true })
const hz = n => 440 * 2 ** ((n - 69) / 12)
let seed = 7
const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1 }

const BPM = 112
const beat = 60 / BPM
const BARS = 16
const N = Math.round(BARS * 4 * beat * RATE)
const L = new Float32Array(N)
const R = new Float32Array(N)

// 終わりからはみ出す余韻は頭に回して、つなぎ目なく繰り返せるようにする
function add(at, len, pan, fn) {
  const s = Math.round(at * RATE)
  const n = Math.round(len * RATE)
  const l = Math.cos(((pan + 1) * Math.PI) / 4)
  const r = Math.sin(((pan + 1) * Math.PI) / 4)
  for (let i = 0; i < n; i++) {
    const v = fn(i / RATE) * Math.min(1, (n - i) / 400)
    const k = (((s + i) % N) + N) % N
    L[k] += v * l
    R[k] += v * r
  }
}
const ep = (f, g) => t => g * Math.min(1, t / .006) * Math.exp(-t * 1.9) * Math.sin(2 * Math.PI * f * t + 1.1 * Math.exp(-t * 5) * Math.sin(2 * Math.PI * f * 2 * t))
const mallet = (f, g) => t => g * Math.min(1, t / .002) * (Math.exp(-t * 7) * Math.sin(2 * Math.PI * f * t) + .3 * Math.exp(-t * 22) * Math.sin(2 * Math.PI * f * 4 * t))
const bass = (f, g) => t => g * Math.min(1, t / .01) * Math.exp(-t * 2.6) * (Math.sin(2 * Math.PI * f * t) + .25 * Math.sin(4 * Math.PI * f * t))

// C - Am - F - G を基本に、後半は Em を混ぜて単調さを避ける
const CH = { C: [48, 60, 64, 67, 71], Am: [45, 57, 60, 64, 67], F: [41, 57, 60, 64, 65], G: [43, 59, 62, 65, 67], Em: [40, 59, 62, 64, 67], Dm: [38, 57, 60, 62, 65] }
const prog = ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G', 'F', 'G', 'Em', 'Am', 'Dm', 'G', 'C', 'G']
const arp = [1, 3, 2, 4, 3, 2, 4, 3]
prog.forEach((name, b) => {
  const t0 = b * 4 * beat
  const c = CH[name]
  for (const [pos, g] of [[0, 1], [1.5, .6], [2.5, .7]]) c.slice(1).forEach((n, i) => add(t0 + pos * beat + i * .006, 1.6, -.25 + i * .12, ep(hz(n), .075 * g)))
  add(t0, 1.1, 0, bass(hz(c[0]), .2))
  add(t0 + 2.5 * beat, .7, 0, bass(hz(c[0]), .14))
  for (let i = 0; i < 8; i++) if (!(b % 2 === 0 && i === 7)) add(t0 + i * .5 * beat, .6, .35, mallet(hz(c[arp[(i + b) % 8]] + 12), i % 2 ? .05 : .075))
  for (let q = 0; q < 4; q++) {
    if (q % 2 === 0) add(t0 + q * beat, .22, 0, t => .22 * Math.exp(-t * 20) * Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t * 32)))))
    else { let p = 0; add(t0 + q * beat, .12, .1, t => { const x = noise(); const y = x - p; p = x; return .035 * Math.exp(-t * 38) * y }) }
  }
  for (let e = 0; e < 8; e++) { let p = 0; add(t0 + e * .5 * beat, .05, -.3, t => { const x = noise(); const y = x - p; p = x; return (e % 2 ? .016 : .009) * Math.exp(-t * 90) * y }) }
})
let peak = 0
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
const both = new Float32Array(N * 2)
for (let i = 0; i < N; i++) { both[i * 2] = (L[i] / peak) * .8; both[i * 2 + 1] = (R[i] / peak) * .8 }
ffmpeg(['-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '128k', join(out, 'bgm.ogg')], { input: Buffer.from(both.buffer) })

const sound = (name, len, fn) => { const a = new Float32Array(Math.round(len * RATE)); for (let i = 0; i < a.length; i++) a[i] = fn(i / RATE) * Math.min(1, (a.length - i) / 200); writeWav(join(out, 'sfx', `${name}.wav`), a) }
sound('pop', .16, t => .7 * Math.min(1, t / .002) * Math.exp(-t * 34) * Math.sin(2 * Math.PI * (520 * t + 9 * (1 - Math.exp(-t * 60)))))
sound('turn', .5, t => .45 * (Math.exp(-t * 9) * Math.sin(2 * Math.PI * 784 * t) * Math.min(1, t / .004) + (t > .09 ? Math.exp(-(t - .09) * 8) * Math.sin(2 * Math.PI * 1175 * t) * Math.min(1, (t - .09) / .004) : 0)))
