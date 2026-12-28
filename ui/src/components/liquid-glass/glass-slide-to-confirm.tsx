'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

import { drawAround, drawDom } from './dom-snapshot'
import { GlassStyles } from './glass-layer'
import { SPRINGS, clamp, getGlassEngine, lerp, mixRgb, smooth, stepSpring, surfaceColorOf, type GlassView, type Rgb, type Spring } from './engine'

export type GlassSlideState = 'idle' | 'pending' | 'success'
export type GlassSlideSize = 'sm' | 'md' | 'lg' | 'xl'

export type GlassSlideToConfirmProps = {
  children: string
  onConfirm: () => unknown
  onConfirmError?: (error: unknown) => void
  pendingLabel?: string
  successLabel?: string
  errorLabel?: string
  threshold?: number
  resetAfter?: number
  hint?: boolean
  shimmer?: boolean
  icon?: ReactNode
  size?: GlassSlideSize
  fillClassName?: string
  fill?: boolean
  mirror?: boolean
  disabled?: boolean
  className?: string
}

const OPTION_UNITS = 80
const FLICK = { speed: 0.6, from: 0.5, window: 80 }
const OPTICS = (OPTION_UNITS * 1.35) / 120
const SWELL = 0.12
const STRETCH_W = 0.2
const STRETCH_H = 0.12
const TAIL = { omega: 17, zeta: 0.8 }
const NECK_SLOPE = 0.2
const NECK_PINCH = 0.74
const BULGE = 0.043
const BULGE_REACH = 1.35
const BULGE_SPEED = 0.8
const MEMBRANE = { omega: 24, zeta: 0.32 }
const RUBBER_TRACK = 0.78
const OVERFLOW = 16
const WALL_GIVE = 0.75
const SQUASH_RATE = 1.15
const SQUASH = 0.2
const SQUASH_TALL = 0.6
const MARK_GLOW = 'transition-[filter] duration-200 [[data-glass-traveling]_&]:[filter:drop-shadow(0_0_5px_rgb(255_255_255/0.35))]'
const FILL_BULGE = 0.8
const FILL_SHOWN = 6
const REST = 'inset(8px 0 round 999px)'
const HOLD_SECONDS = 0.9
const HINT_EVERY = 4200
const SHIMMER = { seconds: 2, spread: 2, reach: 75 }
const bandOf = (letters: number): CSSProperties => {
  const mask = `linear-gradient(90deg,#0000,#000,#0000) center / ${2 * SHIMMER.spread * letters}px 100% no-repeat`
  return { mask, WebkitMask: mask }
}
const SPIN_AT = 0.6
const SPIN = { omega: 18, zeta: 1 }
const DISSOLVE = { omega: 40, zeta: 1 }
const MORPH = { omega: 20, zeta: 1 }
const SWAP = { omega: 30, zeta: 1 }
const SWAP_SCALE = 0.25
const SWAP_BLUR = 4
const REFORM = 0.75
const REOPEN = 0.09
const POP = 0.12
const POP_KICK_X = 29
const POP_KICK_Y = 18.7
const DRAWN = 0.99
const DRAW = { omega: 13.4, zeta: 1 }
const HOME = { omega: 22, zeta: 0.75 }

const sizes: Record<GlassSlideSize, { host: string; thumb: string; fill: string; label: string; copy: string }> = {
  sm: { host: 'h-10 text-[13px] [&_svg]:size-4', thumb: 'size-8', fill: 'h-12 w-8', label: 'left-10', copy: 'left-9 h-10' },
  md: { host: 'h-12 text-sm [&_svg]:size-[18px]', thumb: 'size-10', fill: 'h-14 w-10', label: 'left-12', copy: 'left-11 h-12' },
  lg: { host: 'h-14 text-[15px] [&_svg]:size-5', thumb: 'size-12', fill: 'h-16 w-12', label: 'left-14', copy: 'left-[52px] h-14' },
  xl: { host: 'h-24 text-[20px] [&_svg]:size-8', thumb: 'size-[88px]', fill: 'h-[104px] w-[88px]', label: 'left-24', copy: 'left-[92px] h-24' },
}

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const CHEVRON = [9.5, 5.5, 16, 12, 9.5, 18.5]
const CHECK = [4.5, 12.75, 10.5, 18.75, 19.5, 5.25]
const markPath = (k: number) => {
  const p = CHEVRON.map((from, i) => +lerp(from, CHECK[i], k).toFixed(2))
  return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}`
}
const Spinner = () => (
  <svg {...svg} strokeWidth="2.5" data-glass-spin="">
    <path d="M21 12a9 9 0 1 1-6.22-8.56" />
  </svg>
)

type Controller = { unlock: () => void; wake: () => void }

export function GlassSlideToConfirm({
  children,
  onConfirm,
  onConfirmError,
  pendingLabel,
  successLabel,
  errorLabel,
  threshold = 0.9,
  resetAfter = 0,
  hint = true,
  shimmer = true,
  icon,
  size = 'md',
  fillClassName = 'bg-[#3291FF] text-white',
  fill = true,
  mirror = false,
  disabled = false,
  className = '',
}: GlassSlideToConfirmProps) {
  const s = sizes[size]
  const [state, setState] = useState<GlassSlideState>('idle')
  const [failed, setFailed] = useState(false)
  const [touched, setTouched] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controller = useRef<Controller | null>(null)
  const alive = useRef(true)
  const lastStatus = useRef('')

  const toIdle = (didFail: boolean) => {
    setState('idle')
    setFailed(didFail)
    controller.current?.unlock()
  }
  const run = async () => {
    setTouched(true)
    setFailed(false)
    setState('pending')
    try {
      await onConfirm()
      if (alive.current) setState('success')
    } catch (error) {
      if (alive.current) toIdle(true)
      onConfirmError?.(error)
    }
  }
  const text = failed ? (errorLabel ?? children) : children
  const shimmers = shimmer && !failed && !disabled
  const live = useRef({ run, threshold, hint, disabled, state, fill, mirror, shimmers })
  live.current = { run, threshold, hint, disabled, state, fill, mirror, shimmers }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useLayoutEffect(() => controller.current?.wake(), [state, shimmers, disabled])

  useEffect(() => {
    if (state !== 'success' || !resetAfter) return
    const id = setTimeout(() => toIdle(false), resetAfter)
    return () => clearTimeout(id)
  }, [state, resetAfter])

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!root || !canvas || !ctx) return
    const part = (name: string) => root.querySelector<HTMLElement>(`[data-glass-slide="${name}"]`)
    const track = part('track')
    const bed = part('bed')
    const label = part('label')
    const fill = part('fill')
    const copy = part('copy')
    const status = part('status')
    const thumb = part('thumb')
    const disc = part('disc')
    const done = part('done')
    const mark = part('mark')
    const glyph = part('glyph')
    const spinner = part('spinner')
    const check = part('check')
    if (!track || !bed || !label || !fill || !copy || !status || !thumb || !disc || !done || !mark || !spinner || !check) return
    const ink = mark.querySelector('[data-glass-slide="ink"]')
    const checkPath = check.querySelector('path')
    let engine = getGlassEngine()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

    let W = 0
    let h = 0
    let d = 0
    let pad = 0
    let travel = 1
    let color: Rgb = [1, 1, 1]
    let fillColor: Rgb = [0.2, 0.57, 1]
    let surface: Rgb = [1, 1, 1]
    let input: 'none' | 'drag' | 'hold' | 'keys' = 'none'
    let locked = live.current.state !== 'idle'
    let arrived = locked
    let reopening = false
    let dragGoal = 0
    let grab = 0
    let finger = -1
    let trail: { x: number; t: number }[] = []
    let hold = 0
    let keyValue = 0
    let nudged = false
    let lensOn = false
    let valueNow = ''
    const x: Spring = { x: 0, v: 0 }
    const tail: Spring = { x: 0, v: 0 }
    let stretchX = 1
    let stretchY = 1
    let shown = 0
    const swell: Spring = { x: 0, v: 0 }
    let margin = 8
    let rim = 8
    let shaped = false
    let fillVeil = ''
    let homing = false
    let bulged = false
    const press: Spring = { x: 0, v: 0 }
    const collapse: Spring = { x: locked ? 1 : 0, v: 0 }
    const spin: Spring = { x: 0, v: 0 }
    const dissolve: Spring = { x: 0, v: 0 }
    const morph: Spring = { x: 0, v: 0 }
    const swap: Spring = { x: 0, v: 0 }
    const popX: Spring = { x: 0, v: 0 }
    const popY: Spring = { x: 0, v: 0 }
    let greeted = live.current.state === 'success'
    let marks = ''
    let faded = false
    let shimmering = false
    let bands: Animation[] = []
    const syncShimmer = () => {
      const band = part('band')
      const lit = band?.firstElementChild
      const on = !!band && !!lit && live.current.shimmers && view.visible && !faded && !reduced.matches
      if (on === shimmering) return
      shimmering = on
      bands.forEach((one) => one.cancel())
      bands = []
      if (!on || !band || !lit) return
      const to = `translateX(${SHIMMER.reach}%)`
      const from = `translateX(${-SHIMMER.reach}%)`
      const timing = { duration: SHIMMER.seconds * 1000, iterations: Infinity }
      bands = [band.animate({ transform: [from, to] }, timing), lit.animate({ transform: [to, from] }, timing)]
    }
    let scratch: HTMLCanvasElement | null = null
    let litPicture: HTMLCanvasElement | null = null
    let litKey = ''
    const forgetLit = () => void (litKey = '')
    const paintBand = (back: CanvasRenderingContext2D, origin: DOMRect) => {
      const band = shimmering ? part('band') : null
      const lit = band?.firstElementChild
      if (!band || !lit) return
      const at = lit.getBoundingClientRect()
      const lane = band.getBoundingClientRect()
      const wide = Math.ceil(at.width)
      const tall = Math.ceil(at.height)
      const pen = (scratch ??= document.createElement('canvas')).getContext('2d')
      const ink = (litPicture ??= document.createElement('canvas')).getContext('2d')
      if (!pen || !ink || !wide || !tall) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      scratch.width = Math.ceil(wide * dpr)
      scratch.height = Math.ceil(tall * dpr)
      const look = getComputedStyle(lit)
      const key = `${wide}|${tall}|${dpr}|${lit.textContent}|${look.color}|${look.font}|${look.letterSpacing}|${look.textTransform}|${look.direction}|${document.documentElement.lang}`
      if (key !== litKey) {
        litKey = key
        litPicture.width = scratch.width
        litPicture.height = scratch.height
        ink.setTransform(dpr, 0, 0, dpr, 0, 0)
        drawDom(ink, lit, { origin: at })
      }
      pen.drawImage(litPicture, 0, 0)
      pen.setTransform(dpr, 0, 0, dpr, 0, 0)
      const mid = lane.left + lane.width / 2 - at.left
      const half = SHIMMER.spread * (lit.textContent ?? '').length
      const light = pen.createLinearGradient(mid - half, 0, mid + half, 0)
      light.addColorStop(0, 'rgba(0,0,0,0)')
      light.addColorStop(0.5, '#000')
      light.addColorStop(1, 'rgba(0,0,0,0)')
      pen.globalCompositeOperation = 'destination-in'
      pen.fillStyle = light
      pen.fillRect(0, 0, wide, tall)
      back.save()
      if (fillVeil !== 'hidden') {
        const ahead = fill.getBoundingClientRect().right - origin.left
        back.beginPath()
        back.rect(ahead, -1e4, 2e4, 2e4)
        back.clip()
      }
      back.globalAlpha = Number(label.style.opacity || 1)
      back.drawImage(scratch, at.left - origin.left, at.top - origin.top, wide, tall)
      back.restore()
    }

    const measure = () => {
      W = root.offsetWidth
      h = root.offsetHeight
      d = thumb.offsetWidth
      pad = (h - d) / 2
      travel = Math.max(1, W - h)
      margin = Math.max(0, -bed.offsetTop)
      rim = Math.max(0, pad - fill.offsetTop)
      root.style.setProperty('--glass-slide-ink', getComputedStyle(fill).color)
      copy.style.width = `${W - h}px`
      if (arrived && input === 'none') x.x = tail.x = travel
      if (engine) {
        const c = engine.resolveColor(getComputedStyle(disc).backgroundColor)
        color = [c[0], c[1], c[2]]
        const f = engine.resolveColor(getComputedStyle(done).backgroundColor)
        fillColor = [f[0], f[1], f[2]]
        const page = engine.resolveColor(surfaceColorOf(root.parentElement))
        surface = [page[0], page[1], page[2]]
      }
    }

    const write = () => {
      const p = clamp(x.x / travel)
      const c = clamp(collapse.x)
      const off = c * travel
      const r = d / 2
      const push = input === 'drag' ? 0 : Math.max(0, -x.x)
      const squash = Math.min(SQUASH, (SQUASH_RATE * push) / d)
      const at = Math.max(x.x, -(pad + r * squash))
      shown = at
      const back = Math.min(0, shown + r * squash)
      const tailAt = Math.max(0, tail.x - off - back)
      const headAt = Math.max(0, shown - off - back)
      const gap = headAt - tailAt
      const shift = 12 * p
      const speed = clamp(Math.abs(x.v) / (22 * d))
      const lead = Math.min(OVERFLOW, WALL_GIVE * Math.min(pad, Math.max(0, -at)))
      const stretch = Math.min(OVERFLOW, RUBBER_TRACK * Math.max(0, at - travel))
      stretchX = (1 + STRETCH_W * speed) * (1 - squash) * (1 + POP * popX.x)
      stretchY = (1 - STRETCH_H * speed) * (1 + SQUASH_TALL * squash) * (1 + POP * popY.x)
      disc.style.scale = Math.abs(stretchX - 1) > 0.004 || Math.abs(stretchY - 1) > 0.004 ? `${stretchX.toFixed(3)} ${stretchY.toFixed(3)}` : ''
      const fade = String(+((1 - 0.7 * p) * (1 - smooth(0, 1 / 3, c))).toFixed(3))
      const amp = Math.max(0, swell.x) * BULGE * h * (1 + BULGE_SPEED * speed)
      const reach = (BULGE_REACH * d) / 2
      thumb.style.translate = `${shown.toFixed(2)}px`
      track.style.left = `${(off - lead).toFixed(2)}px`
      track.style.right = `${(-stretch).toFixed(2)}px`
      fill.style.translate = `${(off + back).toFixed(2)}px`
      fill.style.width = `${(Math.max(tailAt, headAt) + d).toFixed(2)}px`
      const lift = amp * FILL_BULGE
      if (gap > 0.5 || lift > 0.02) {
        const a = tailAt + r
        const b = headAt + r
        const rise = (at: number) => lift * Math.exp(-(((at - b) / reach) ** 2))
        const steps = Math.max(1, Math.round((a - r) / 6))
        let upper = ''
        let lower = ''
        for (let i = 0; i <= steps; i++) {
          const at = r + ((a - r) * i) / steps
          const up = rise(at)
          upper += `L${at.toFixed(1)} ${(rim - up).toFixed(2)}`
          lower = `L${at.toFixed(1)} ${(rim + d + up).toFixed(2)}${lower}`
        }
        let end = a
        let over = ''
        let under = ''
        if (gap > 0.5) {
          const waist = Math.min(NECK_SLOPE * gap, NECK_PINCH * r)
          const mid = (a + gap / 2).toFixed(1)
          const top = (rim + waist).toFixed(2)
          const low = (rim + d - waist).toFixed(2)
          over = `C${mid} ${top} ${mid} ${top} ${b.toFixed(1)} ${(rim - rise(b)).toFixed(2)}`
          under = `C${mid} ${low} ${mid} ${low} ${a.toFixed(1)} ${(rim + d + rise(a)).toFixed(2)}`
          end = b
        }
        const first = rise(r)
        const last = rise(end)
        const cap = (by: number) => `A${r} ${(r + by).toFixed(2)} 0 0 1 `
        fill.style.clipPath = `path('M${r} ${(rim - first).toFixed(2)}${upper}${over}${cap(last)}${end.toFixed(1)} ${(rim + d + last).toFixed(2)}${under}${lower}${cap(first)}${r} ${(rim - first).toFixed(2)}Z')`
        shaped = true
      } else if (shaped) {
        fill.style.clipPath = REST
        shaped = false
      }
      const out = Math.max(tailAt, headAt) - 0.5
      const show = live.current.fill ? lerp(lensOn ? clamp(press.x) : 0, 1, clamp(out / FILL_SHOWN)) : 0
      const veil = show < 0.01 ? 'hidden' : show > 0.99 ? '' : String(+show.toFixed(3))
      if (veil !== fillVeil) {
        fillVeil = veil
        fill.style.visibility = veil === 'hidden' ? 'hidden' : ''
        fill.style.opacity = veil === 'hidden' ? '' : veil
      }
      const width = W - off + lead + stretch
      if (amp > 0.02 && width - h > 1) {
        const R = h / 2
        const centre = pad + shown + d / 2 - off + lead
        const rise = (at: number) => amp * Math.exp(-(((at - centre) / reach) ** 2))
        const steps = Math.max(2, Math.round((width - h) / 6))
        let upper = ''
        let lower = ''
        for (let i = 0; i <= steps; i++) {
          const at = R + ((width - h) * i) / steps
          const up = rise(at)
          upper += `L${at.toFixed(1)} ${(margin - up).toFixed(2)}`
          lower = `L${at.toFixed(1)} ${(margin + h + up).toFixed(2)}${lower}`
        }
        const start = rise(R)
        const end = rise(width - R)
        const cap = (by: number) => `A${R} ${(R + by).toFixed(2)} 0 0 1 `
        bed.style.clipPath = `path('M${R} ${(margin - start).toFixed(2)}${upper}${cap(end)}${(width - R).toFixed(1)} ${(margin + h + end).toFixed(2)}${lower}${cap(start)}${R} ${(margin - start).toFixed(2)}Z')`
        bulged = true
      } else if (bulged) {
        bed.style.clipPath = REST
        bulged = false
      }
      label.style.translate = `${shift.toFixed(2)}px`
      label.style.opacity = fade
      faded = +fade < 0.01
      copy.style.translate = `${(shift - off - back).toFixed(2)}px`
      copy.style.opacity = fade
      status.style.opacity = String(+smooth(0.5, 1, c).toFixed(3))
      const s = +clamp(spin.x).toFixed(3)
      const u = +clamp(dissolve.x).toFixed(3)
      const k = +clamp(morph.x).toFixed(3)
      const v = +clamp(swap.x).toFixed(3)
      const next = `${s} ${u} ${k} ${v} ${lensOn}`
      if (next !== marks) {
        marks = next
        done.style.opacity = lensOn ? '0' : String(+Math.sqrt(u).toFixed(3))
        bed.style.opacity = u > 0 ? String(+(1 - u).toFixed(3)) : ''
        disc.style.opacity = u > 0 && !lensOn ? String(+(1 - u).toFixed(3)) : ''
        mark.style.opacity = String(+((1 - s) * (1 - v)).toFixed(3))
        spinner.style.opacity = String(s)
        check.style.opacity = String(+((1 - s) * v).toFixed(3))
        if (ink && checkPath) {
          const d = markPath(k)
          ink.setAttribute('d', d)
          checkPath.setAttribute('d', d)
        } else if (glyph) {
          const leave = v > 0 && v < 1
          glyph.style.scale = leave ? String(+lerp(1, SWAP_SCALE, v).toFixed(3)) : ''
          glyph.style.filter = leave ? `blur(${+(SWAP_BLUR * v).toFixed(2)}px)` : ''
          check.style.scale = leave ? String(+lerp(SWAP_SCALE, 1, v).toFixed(3)) : ''
          check.style.filter = leave ? `blur(${+(SWAP_BLUR * (1 - v)).toFixed(2)}px)` : ''
        }
      }
      const now = String(Math.round(p * 100))
      if (now !== valueNow) root.setAttribute('aria-valuenow', (valueNow = now))
    }

    const stopLens = () => {
      if (!lensOn) return
      lensOn = false
      press.x = press.v = 0
      delete root.dataset.glassMoving
      delete root.dataset.glassTraveling
      view.dirty = true
    }
    const startLens = () => {
      if (lensOn || !engine || !view.visible || reduced.matches) return
      measure()
      lensOn = true
    }
    const commit = () => {
      locked = true
      input = 'none'
      root.style.cursor = ''
    }

    let early: DOMRect | null = null
    let active = false
    const tick = (dt: number, still: boolean) => {
      early = active && lensOn ? root.getBoundingClientRect() : null
      active = step(dt, still)
      return active
    }
    const step = (dt: number, still: boolean) => {
      let goal = locked ? travel : 0
      if (input === 'drag') {
        goal = dragGoal < 0 ? (pad * dragGoal) / (d / 2 - dragGoal) : Math.min(dragGoal, travel)
      }
      else if (input === 'keys') goal = keyValue * travel
      else if (input === 'hold') {
        hold = still ? 1 : Math.min(1, hold + dt / HOLD_SECONDS)
        goal = hold * travel
        if (hold >= 1) commit()
      }
      let moving = false
      if (still) {
        x.x = tail.x = goal
        x.v = tail.v = swell.x = swell.v = 0
        stopLens()
      } else {
        const following = input === 'drag' || input === 'hold'
        if (input !== 'none') homing = false
        const a = stepSpring(x, goal, following ? SPRINGS.drag : homing ? HOME : SPRINGS.slide, dt)
        if (!a) homing = false
        const open = lensOn && (following || Math.abs(x.x - goal) > d * 0.06)
        const b = lensOn && stepSpring(press, open ? 1 : 0, SPRINGS.press, dt)
        if (lensOn) {
          const landing = locked && input === 'none' && !live.current.fill && press.x > 0.5
          if (!open && !landing) delete root.dataset.glassTraveling
          else if ('glassMoving' in root.dataset) root.dataset.glassTraveling = ''
        }
        const c = stepSpring(tail, x.x, TAIL, dt)
        const e = stepSpring(swell, following ? 1 : 0, MEMBRANE, dt)
        moving = a || b || c || e
      }
      if (locked && !arrived && !reopening && Math.abs(x.x - travel) <= d * 0.06) {
        arrived = true
        nudged = true
        live.current.run()
      }
      const target = arrived ? 1 : 0
      let closing = false
      if (still) {
        collapse.x = target
        collapse.v = 0
      } else closing = stepSpring(collapse, target, DRAW, dt)
      let freed = false
      if (reopening && collapse.x <= REOPEN) {
        reopening = locked = false
        freed = homing = true
      }
      const now = live.current.state
      const confirmed = now === 'success' && input === 'none' && collapse.x > DRAWN
      if (confirmed && !greeted && !still) {
        popX.v += POP_KICK_X
        popY.v += POP_KICK_Y
        engine?.light(view, { on: disc, press: true, brief: true })
      }
      greeted = confirmed
      const spinGoal = now === 'pending' && collapse.x > SPIN_AT ? 1 : 0
      const dissolveGoal = confirmed || (now !== 'success' && dissolve.x > 0.5 && collapse.x > REFORM) ? 1 : 0
      const morphGoal = confirmed ? 1 : 0
      let marking = false
      if (still) {
        spin.x = spinGoal
        dissolve.x = swap.x = dissolveGoal
        morph.x = morphGoal
        popX.x = popY.x = 0
        spin.v = dissolve.v = morph.v = swap.v = popX.v = popY.v = 0
      } else {
        const a = stepSpring(spin, spinGoal, spinGoal ? SPIN : DISSOLVE, dt)
        const b = stepSpring(dissolve, dissolveGoal, DISSOLVE, dt)
        const c = stepSpring(morph, morphGoal, MORPH, dt)
        const e = stepSpring(swap, dissolveGoal, ink ? DISSOLVE : SWAP, dt)
        const f = stepSpring(popX, 0, SPRINGS.hoverX, dt)
        const g = stepSpring(popY, 0, SPRINGS.hoverY, dt)
        marking = a || b || c || e || f || g
      }
      write()
      syncShimmer()
      const glinting = shimmering && lensOn && press.x > 0.05
      return moving || closing || marking || freed || glinting || (input === 'hold' && !still)
    }

    let raf = 0
    let last = 0
    const loop = (now: number) => {
      raf = 0
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60
      last = now
      if (tick(dt, reduced.matches)) raf = requestAnimationFrame(loop)
      else last = 0
    }
    const wake = () => {
      if (engine) engine.wake()
      else if (!raf) raf = requestAnimationFrame(loop)
    }

    const view: GlassView = {
      canvas,
      ctx,
      dirty: false,
      visible: false,
      step: tick,
      lens: (refresh) => {
        if (!lensOn || !engine) return null
        if (refresh) {
          measure()
          forgetLit()
        }
        const p = clamp(press.x, -0.12, 1.15)
        const pc = clamp(press.x)
        const frost = 1 - pc
        const spill = live.current.state !== 'idle' ? 72 : 0
        const padX = Math.round(d * 0.75 + 12) + OVERFLOW + spill
        const padTop = Math.round(d * 0.3 + 6) + spill
        const padBottom = Math.round(d * 1.1 + 8) + spill
        const box = early ?? root.getBoundingClientRect()
        early = null
        const cx = pad + shown + d / 2
        const gl = engine
        return {
          left: -padX,
          top: -padTop,
          width: W + 2 * padX,
          height: h + padTop + padBottom,
          unit: d / OPTION_UNITS,
          cx: padX + cx,
          cy: padTop + h / 2,
          hx: (d / 2) * (1 + SWELL * p) * stretchX,
          hy: (d / 2) * (1 + SWELL * p) * stretchY,
          radius: 999,
          bodyX: 0,
          bevel: lerp(OPTION_UNITS * 0.42, 62 * OPTICS, pc),
          shadow: 0.12 * lerp(0.55, 1, pc),
          shadowSoftness: 34 * OPTICS * lerp(0.6, 1, pc),
          shadowOffset: 22 * OPTICS * lerp(0.5, 1, pc),
          strength: 1,
          color: mixRgb(color, fillColor, clamp(dissolve.x)),
          surface,
          edgeClear: 0,
          refraction: {
            paint: (back) => {
              back.translate(padX, padTop)
              drawDom(back, root, {
                origin: box,
                skip: (el) => el === canvas || el === thumb || (el as HTMLElement).dataset.glassSlide === 'band',
                onStale: () => {
                  view.dirty = true
                  gl.wake()
                },
              })
              paintBand(back, box)
            },
            refract: lerp(6, 37, pc) * OPTICS * lerp(0.06, 1, pc),
            magnify: 0.12 * pc,
            dispersion: 0.12 * pc,
            blurCenter: lerp(0.35, 4, frost),
            blurEdge: lerp(2.2, 4, frost),
            frost,
            part: true,
          },
          cursorLight: true,
          pointerLight: true,
          reflection: live.current.mirror
            ? {
                height: d,
                paint: (around, reach) => {
                  drawAround(around, document.body, { left: box.left - padX, top: box.top - padTop, width: W + 2 * padX, height: h + padTop + padBottom }, reach, {
                    skip: (el) => el === canvas || el === thumb || el.hasAttribute('data-glass-skip'),
                    onStale: () => {
                      view.dirty = true
                      gl.wake()
                    },
                  })
                },
              }
            : undefined,
          screenX: box.left + cx,
          screenY: box.top + h / 2,
        }
      },
      drawn: () => {
        if (!lensOn || 'glassMoving' in root.dataset) return
        root.dataset.glassMoving = ''
        if (input !== 'none' || press.x > 0.05) root.dataset.glassTraveling = ''
      },
      lost: () => {
        engine = null
        stopLens()
        wake()
      },
    }

    const usable = () => !locked && !live.current.disabled && live.current.state === 'idle'
    const localX = (e: PointerEvent) => e.clientX - root.getBoundingClientRect().left
    const onMove = (e: PointerEvent) => {
      if (input !== 'drag' || e.pointerId !== finger) return
      dragGoal = localX(e) - grab
      const t = e.timeStamp
      trail.push({ x: dragGoal, t })
      while (trail.length > 2 && t - trail[0].t > FLICK.window) trail.shift()
      if (dragGoal >= travel) commit()
      wake()
    }
    const onUp = (e: PointerEvent) => {
      if (input !== 'drag' || e.pointerId !== finger) return
      finger = -1
      root.style.cursor = ''
      const way = clamp(dragGoal, 0, travel) / travel
      const first = trail[0]
      const speed = first && e.timeStamp - first.t > 0 && e.timeStamp - first.t <= FLICK.window * 2 ? (dragGoal - first.x) / (e.timeStamp - first.t) : 0
      trail = []
      if (e.type === 'pointerup' && (way >= live.current.threshold || (way >= FLICK.from && speed >= FLICK.speed))) commit()
      else input = 'none'
      wake()
    }
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || input === 'drag' || !usable()) return
      const at = localX(e)
      const left = pad + x.x
      if (at < left - 10 || at > left + d + 10) return
      nudged = true
      input = 'drag'
      finger = e.pointerId
      grab = at - x.x
      dragGoal = x.x
      trail = [{ x: x.x, t: e.timeStamp }]
      try {
        root.setPointerCapture(e.pointerId)
      } catch {}
      root.style.cursor = 'grabbing'
      startLens()
      wake()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (!usable()) return
      const k = e.key
      const step = k === 'ArrowRight' || k === 'ArrowUp' ? 0.1 : k === 'ArrowLeft' || k === 'ArrowDown' ? -0.1 : k === 'PageUp' ? 0.25 : k === 'PageDown' ? -0.25 : 0
      const holds = k === ' ' || k === 'Enter'
      if (!step && !holds && k !== 'Home' && k !== 'End') return
      e.preventDefault()
      if (input === 'drag' || (holds && e.repeat)) return
      nudged = true
      if (holds) {
        input = 'hold'
        hold = clamp(x.x / travel)
      } else {
        keyValue = k === 'Home' ? 0 : k === 'End' ? 1 : clamp((input === 'keys' ? keyValue : 0) + step)
        input = 'keys'
        if (keyValue >= 0.999) commit()
        else if (keyValue <= 0.001) input = 'none'
      }
      startLens()
      wake()
    }
    const letGo = () => {
      if (input !== 'hold' && input !== 'keys') return
      input = 'none'
      wake()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (input === 'hold' && (e.key === ' ' || e.key === 'Enter')) letGo()
    }

    controller.current = {
      unlock: () => {
        if (!locked) return
        arrived = false
        reopening = true
        input = 'none'
        wake()
      },
      wake: () => {
        if (live.current.disabled && !arrived && !reopening) {
          if (finger !== -1 && root.hasPointerCapture(finger)) root.releasePointerCapture(finger)
          finger = -1
          trail = []
          root.style.cursor = ''
          input = 'none'
          locked = false
        }
        syncShimmer()
        wake()
      },
    }

    root.addEventListener('pointerdown', onDown)
    root.addEventListener('pointermove', onMove)
    root.addEventListener('pointerup', onUp)
    root.addEventListener('pointercancel', onUp)
    root.addEventListener('keydown', onKeyDown)
    root.addEventListener('keyup', onKeyUp)
    root.addEventListener('blur', letGo)
    const io = new IntersectionObserver(([entry]) => {
      view.visible = entry.isIntersecting
      if (view.visible) {
        startLens()
        view.dirty = true
        wake()
      }
      syncShimmer()
    })
    io.observe(root)
    const ro = new ResizeObserver(() => {
      measure()
      write()
      if (lensOn) view.dirty = true
      wake()
    })
    ro.observe(root)
    document.fonts?.addEventListener('loadingdone', forgetLit)
    const nudge = setInterval(() => {
      if (nudged || !live.current.hint || !usable() || input !== 'none' || !view.visible || reduced.matches || document.hidden) return
      x.v = 8 * d
      wake()
    }, HINT_EVERY)
    measure()
    write()
    engine?.add(view)

    return () => {
      engine?.remove(view)
      cancelAnimationFrame(raf)
      clearInterval(nudge)
      bands.forEach((one) => one.cancel())
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      io.disconnect()
      ro.disconnect()
      document.fonts?.removeEventListener('loadingdone', forgetLit)
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerup', onUp)
      root.removeEventListener('pointercancel', onUp)
      root.removeEventListener('keydown', onKeyDown)
      root.removeEventListener('keyup', onKeyUp)
      root.removeEventListener('blur', letGo)
      root.style.cursor = ''
      delete root.dataset.glassMoving
      delete root.dataset.glassTraveling
      root.style.removeProperty('--glass-slide-ink')
      controller.current = null
    }
  }, [])

  const swap = touched ? { 'data-glass-in': '' } : {}
  const statusText = state === 'pending' ? (pendingLabel ?? '') : state === 'success' ? (successLabel ?? '') : ''
  if (statusText) lastStatus.current = statusText
  const centered = 'absolute flex items-center justify-center overflow-hidden px-2'
  const stacked = 'absolute inset-0 flex items-center justify-center opacity-0'

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={children}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={state === 'idle' ? 0 : 100}
      aria-valuetext={statusText || undefined}
      aria-busy={state === 'pending'}
      aria-disabled={disabled || state !== 'idle' || undefined}
      data-glass-host=""
      data-state={state}
      data-disabled={disabled ? '' : undefined}
      className={`relative isolate block w-full cursor-grab touch-pan-y [-webkit-tap-highlight-color:transparent] rounded-full font-medium whitespace-nowrap text-neutral-600 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 aria-disabled:cursor-default data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 dark:text-neutral-300 ${s.host} ${className}`}
    >
      <GlassStyles />
      <canvas ref={canvasRef} aria-hidden style={{ position: 'absolute', zIndex: 30, maxWidth: 'none', pointerEvents: 'none', width: 0, height: 0 }} />
      <span aria-hidden data-glass-slide="track" className="absolute inset-y-0 right-0 left-0">
        <span data-glass-slide="bed" className="absolute inset-x-0 -inset-y-2 rounded-full bg-black/[0.06] dark:bg-white/[0.1]" style={{ clipPath: REST }} />
        <span data-glass-slide="done" className={`absolute inset-0 rounded-full opacity-0 ${fillClassName}`} />
        <span data-glass-slide="status" className="absolute top-0 right-full flex h-full items-center pr-3 text-neutral-900 opacity-0 dark:text-white">
          <span key={lastStatus.current} {...swap}>
            {lastStatus.current}
          </span>
        </span>
      </span>
      <span aria-hidden data-glass-slide="label" className={`${centered} inset-y-0 right-0 ${s.label} ${failed ? 'text-red-600 dark:text-red-400' : ''}`}>
        {shimmers ? (
          <span className="relative">
            <span className="motion-safe:text-neutral-400 dark:motion-safe:text-neutral-500">{text}</span>
            <span data-glass-slide="band" className="absolute inset-0 [transform:translateX(-75%)] text-black motion-reduce:hidden dark:text-white" style={bandOf(text.length)}>
              <span className="absolute inset-0 [transform:translateX(75%)]">{text}</span>
            </span>
          </span>
        ) : (
          text
        )}
      </span>
      <span aria-hidden data-glass-slide="fill" className={`absolute -top-1 left-1 overflow-hidden rounded-full ${s.fill} ${fillClassName}`} style={{ clipPath: REST }}>
        <span data-glass-slide="copy" className={`${centered} top-1 ${s.copy}`}>
          {text}
        </span>
      </span>
      <span
        aria-hidden
        data-glass-slide="thumb"
        className={`absolute top-1 left-1 z-40 flex items-center justify-center text-neutral-900 transition-colors duration-150 ${fill ? '[[data-glass-traveling]_&]:text-[color:var(--glass-slide-ink)]' : 'dark:[[data-glass-traveling]_&]:text-white'} [&_svg]:shrink-0 ${s.thumb}`}
      >
        <span
          data-glass-slide="disc"
          className={`absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.14),0_3px_8px_rgb(0_0_0/0.12)] [[data-glass-moving]_&]:opacity-0`}
        />
        <span data-glass-slide="mark" className={`relative flex ${mirror ? MARK_GLOW : ''}`}>
          <span data-glass-slide="glyph" className="flex">
            {icon ?? (
              <svg {...svg} strokeWidth="2.25">
                <path data-glass-slide="ink" d={markPath(0)} />
              </svg>
            )}
          </span>
        </span>
        <span data-glass-slide="spinner" className={stacked}>
          <Spinner />
        </span>
        <span data-glass-slide="check" className={`${stacked} text-[color:var(--glass-slide-ink)]`}>
          <svg {...svg} strokeWidth={icon ? 2.5 : 2.25}>
            <path d={markPath(1)} />
          </svg>
        </span>
      </span>
      <span role="status" className="sr-only">
        {statusText || (failed ? (errorLabel ?? '') : '')}
      </span>
    </div>
  )
}

export default GlassSlideToConfirm
