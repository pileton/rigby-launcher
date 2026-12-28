'use client'

import { useEffect, useRef } from 'react'

export const REEL = {
  stepDur: 130,
  stagger: 90,
  ease: [0.35, -0.02, 0.43, 1] as const,
  sideScale: 0.7,
  sideOffset: 0.52,
  sideOpacity: 0.17,
  centerScale: 0.9,
  centerBlur: 0.042,
  anticDur: 100,
  anticScale: 0.94,
  anticLift: 0.125,
  landDur: 740,
  landPeak: 1.03,
}
const sideBlur = (em: number) => Math.max(0.067 * em, 0.171 * em - 2.1)

const STEP = (50 * Math.PI) / 180
const ENTER_MS = 120
const FADE_END = 1.8
const LAND_AT = 0.6
const ARRIVE_AT = 0.29
const CLEAR_MS = 200

const CSS = `
.t-reel{--reel-cell:1.2em;display:inline-flex;align-items:center;height:var(--reel-cell);font-variant-numeric:tabular-nums;white-space:pre}
.t-reel-col{position:relative;display:inline-block;height:var(--reel-cell);line-height:var(--reel-cell)}
.t-reel-sizer{visibility:hidden}
.t-reel-digit{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;will-change:transform,filter,opacity}
.t-reel-sep{display:inline-block;height:var(--reel-cell);line-height:var(--reel-cell)}
@media (prefers-reduced-motion:reduce){.t-reel-digit{filter:none!important}}
`

type Tokens = { offset: number; sideBlur: number; centerBlur: number; anticLift: number }
type Look = { angle: number; scale: number; back: number }
type Land = { scale: number; lift: number; opacity: number; arrive: number }
type Column = {
  cells: HTMLElement[]
  digit: number
  pos: number
  from: number
  total: number
  dir: number
  start: number
  carried: boolean
  landAt?: number
  landFrom?: Look
  done: boolean
}

function bezier([x1, y1, x2, y2]: readonly [number, number, number, number]) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0
    let hi = 1
    let t = x
    for (let i = 0; i < 20; i++) {
      if (at(x1, x2, t) < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return at(y1, y2, t)
  }
}
const ease = bezier(REEL.ease)
function smooth(x: number) {
  x = Math.max(0, Math.min(1, x))
  return x * x * (3 - 2 * x)
}
function wave(s: number) {
  return s >= 1 ? 0 : Math.exp(-3 * s) * Math.cos(3 * Math.PI * s) * (1 - s)
}
const WAVE_TROUGH = (() => {
  let low = 0
  for (let i = 1; i < 400; i++) low = Math.min(low, wave(i / 400))
  return -low
})()

const isDigit = (ch: string) => ch >= '0' && ch <= '9'

function buildColumns(el: HTMLElement, str: string) {
  el.replaceChildren()
  const cols: Column[] = []
  for (const ch of str) {
    if (!isDigit(ch)) {
      const sep = document.createElement('span')
      sep.className = 't-reel-sep'
      sep.textContent = ch
      el.appendChild(sep)
      continue
    }
    const col = document.createElement('span')
    col.className = 't-reel-col'
    const sizer = document.createElement('span')
    sizer.className = 't-reel-sizer'
    sizer.textContent = '0'
    col.appendChild(sizer)
    const cells: HTMLElement[] = []
    for (let d = 0; d < 10; d++) {
      const cell = document.createElement('span')
      cell.className = 't-reel-digit'
      cell.textContent = String(d)
      col.appendChild(cell)
      cells.push(cell)
    }
    el.appendChild(col)
    cols.push({ cells, digit: +ch, pos: +ch, from: +ch, total: 0, dir: 1, start: 0, carried: false, done: true })
  }
  return cols
}
function rest(col: Column, digit: number) {
  col.pos = digit
  col.cells.forEach((cell, d) => {
    cell.style.transform = 'none'
    cell.style.filter = 'none'
    cell.style.zIndex = ''
    cell.style.opacity = d === digit ? '1' : '0'
  })
}
function look(dist: number, middle: number): Look {
  const angle = Math.min(dist * STEP, Math.PI / 2)
  const face = (Math.cos(angle) - Math.cos(STEP)) / (1 - Math.cos(STEP))
  return {
    angle,
    scale: REEL.sideScale + (middle - REEL.sideScale) * face,
    back: dist <= 1 ? 1 + (REEL.sideOpacity - 1) * dist : REEL.sideOpacity * (1 - (dist - 1) / (FADE_END - 1)),
  }
}
function place(col: Column, pos: number, spread: number, middle: number, o: Tokens, land: Land | null) {
  const radius = o.offset / Math.sin(STEP)
  col.cells.forEach((cell, d) => {
    let p = (((d - pos) % 10) + 10) % 10
    if (p > 5) p -= 10
    const dist = Math.abs(p)
    if (dist >= FADE_END) {
      cell.style.opacity = '0'
      return
    }
    const l = look(dist, middle)
    let y = (p < 0 ? 1 : -1) * radius * Math.sin(l.angle)
    const blur = (o.centerBlur + (o.sideBlur - o.centerBlur) * Math.min(dist, 1)) * spread
    const away = Math.max(0, Math.min(1, (dist - 0.3) / 0.5))
    let opacity = l.back * (1 - (1 - spread) * away)
    let scale = l.scale
    let z = 100 - Math.round(dist * 10)
    if (land && d === col.digit) {
      y = y * land.arrive + land.lift
      scale = land.scale
      opacity = land.opacity
      z = 200
    }
    cell.style.transform = `translateY(${y.toFixed(2)}px) scale(${scale.toFixed(4)})`
    cell.style.filter = blur > 0.01 ? `blur(${blur.toFixed(2)}px)` : 'none'
    cell.style.opacity = opacity.toFixed(3)
    cell.style.zIndex = String(z)
  })
}

function step(c: Column, t: number, o: Tokens) {
  if (c.done) return false
  const local = t - c.start
  if (local <= 0) return true
  const share = c.total > 0 ? local / (c.total * REEL.stepDur) : 1
  const left = c.total * (1 - (c.carried ? Math.min(1, share) : ease(share)))
  const pos = c.from + c.dir * (c.total - left)
  c.pos = pos
  const enter = c.carried ? 1 : Math.min(1, local / ENTER_MS)
  if (c.landAt === undefined && left < LAND_AT) c.landAt = t
  const since = c.landAt === undefined ? -1 : t - c.landAt
  if (since >= REEL.anticDur + REEL.landDur) {
    rest(c, c.digit)
    c.done = true
    return false
  }
  const middle = 1 + (REEL.centerScale - 1) * enter
  let spread = enter
  let land: Land | null = null
  if (since >= 0) {
    if (!c.landFrom) c.landFrom = look(left, middle)
    const arrive = 1 - smooth(since / (REEL.anticDur + REEL.landDur * ARRIVE_AT))
    if (since < REEL.anticDur) {
      const a = smooth(since / REEL.anticDur)
      land = {
        scale: c.landFrom.scale + (REEL.anticScale - c.landFrom.scale) * a,
        lift: -o.anticLift * a,
        opacity: c.landFrom.back + (1 - c.landFrom.back) * a,
        arrive,
      }
    } else {
      const sp = since - REEL.anticDur
      const sn = sp / REEL.landDur
      const w = wave(sn)
      land = {
        scale: sn < 1 / 6 ? 1 + (REEL.anticScale - 1) * w : 1 - ((REEL.landPeak - 1) * w) / WAVE_TROUGH,
        lift: -o.anticLift * w,
        opacity: 1,
        arrive,
      }
      spread = 1 - Math.min(1, sp / CLEAR_MS)
    }
  }
  place(c, pos, spread, middle, o, land)
  return true
}

export type GlassCounterProps = {
  value: number
  follow?: boolean
  locales?: Intl.LocalesArgument
  format?: Intl.NumberFormatOptions
  className?: string
}

export function GlassCounter({ value, follow = false, locales, format, className }: GlassCounterProps) {
  const text = new Intl.NumberFormat(locales, format).format(value)
  const reel = useRef<HTMLSpanElement>(null)
  const first = useRef(text).current
  const state = useRef<{ text: string; value: number; cols: Column[] | null; raf: number }>({ text, value, cols: null, raf: 0 })

  useEffect(() => {
    const el = reel.current
    if (!el) return
    const s = state.current
    if (s.cols && text === s.text) {
      s.value = value
      return
    }
    cancelAnimationFrame(s.raf)
    const before = s.cols
    const cols = buildColumns(el, text)
    const dir = follow && value < s.value ? -1 : 1
    const oldDigits = s.text.replace(/\D/g, '')
    s.cols = cols
    s.text = text
    s.value = value
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cols.forEach((c) => rest(c, c.digit))
      return
    }
    const em = parseFloat(getComputedStyle(el).fontSize) || 16
    const o: Tokens = { offset: REEL.sideOffset * em, sideBlur: sideBlur(em), centerBlur: REEL.centerBlur * em, anticLift: REEL.anticLift * em }
    const now = performance.now()
    cols.forEach((c, i) => {
      const fromEnd = cols.length - 1 - i
      const was = before[before.length - 1 - fromEnd]
      c.carried = !!was && !was.done
      if (was && c.carried && was.digit === c.digit && was.start <= now) {
        Object.assign(c, { from: was.from, total: was.total, dir: was.dir, start: was.start, carried: was.carried, landAt: was.landAt, landFrom: was.landFrom, done: false })
        step(c, now, o)
        return
      }
      c.from = c.carried ? (((was.pos % 10) + 10) % 10) : +(oldDigits[oldDigits.length - 1 - fromEnd] ?? 0)
      c.dir = dir
      c.total = (((c.digit - c.from) * dir) % 10 + 10) % 10
      if (c.carried && c.total > 9.5) {
        c.dir = -dir
        c.total = 10 - c.total
      }
      c.start = c.carried ? now : now + i * REEL.stagger
      c.done = !c.carried && c.from === c.digit
      if (c.done) rest(c, c.digit)
      else if (c.carried) step(c, now + 0.01, o)
      else rest(c, c.from)
    })
    const tick = () => {
      const t = performance.now()
      let running = false
      for (const c of cols) if (step(c, t, o)) running = true
      if (running) s.raf = requestAnimationFrame(tick)
    }
    tick()
  }, [text, value, follow])

  useEffect(() => () => cancelAnimationFrame(state.current.raf), [])

  return (
    <span className={className}>
      <style href="glass-counter" precedence="default">
        {CSS}
      </style>
      <span ref={reel} aria-hidden className="t-reel" suppressHydrationWarning>
        {first}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  )
}

export default GlassCounter
