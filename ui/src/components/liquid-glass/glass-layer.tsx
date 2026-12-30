'use client'

import { isValidElement, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'

import { drawAround, drawDom } from './dom-snapshot'
import {
  BUD,
  DESIGN_HEIGHT,
  PULL,
  SPRINGS,
  TEMPO_CSS,
  clamp,
  cohesionSoftness,
  getGlassEngine,
  lerp,
  mixRgb,
  rgbCss,
  smooth,
  stepSpring,
  surfaceColorOf,
  onGlassTempo,
  tempoOf,
  type GlassTempo,
  type GlassView,
  type Rgb,
  type Spring,
} from './engine'

export type GlassMaterial = 'clear' | 'tinted'
export type GlassDroplet = 'none' | 'apart' | 'merged'

export type GlassOptics = {
  tintColor?: string
  borderColor?: string
  borderAlpha?: number
  borderWidth?: number
  outlineColor?: string
  outlineAlpha?: number
  outlineWidth?: number
  frostMix?: number
  frostEdge?: number
  saturation?: number
  clearBlur?: number
  clearBlurEdge?: number
  refraction?: number
  bendMode?: 'edge' | 'radial' | 'bezel'
  bendDepth?: number
  bendCurve?: number
  dispersion?: number
  magnify?: number
  zoom?: number
  rimShine?: number
  light?: number
  rim?: number
  rimWidth?: number
  bevel?: number
  fresnel?: number
  inner?: number
  reflection?: number
  caustic?: number
  mirror?: number
  cursorLight?: boolean
  shadow?: number
  shadowSoftness?: number
  shadowOffset?: number
  shadowFlush?: boolean
  dark?: { tint?: number; tintColor?: string; borderColor?: string; borderAlpha?: number; outlineColor?: string; outlineAlpha?: number }
}

export type GlassLayerProps = {
  material?: GlassMaterial
  droplet?: GlassDroplet
  tint?: number
  blur?: number
  backdrop?: string
  live?: boolean
  slack?: number | { x?: number; y?: number; fixedWidth?: boolean }
  except?: string
  trigger?: string
  disabled?: boolean
  swell?: boolean
  pulse?: unknown
  pulseHold?: number
  pull?: boolean
  restHeight?: number
  optics?: GlassOptics
}

const PRESS_SCALE = 1.08
const HOVER_SCALE = 1.04
const HOVER_GROW = 0.08
const MAX_GROW_PX = 6
const DROPLET_GAP = 0.25
const lightOf = new WeakMap<Element, () => void>()
export const lightGlass = (host: Element) => lightOf.get(host)?.()

const PULSE = 0.16
const NOD_AT = 0.15
const PULSE_KICK = { x: 24, y: 20 }
const PULSE_BEND = { amount: 0.5, in: 30, out: 5, even: 4, back: 12 }

const SETTLE = { after: 120, apart: 50 }
let settleFrom = 0
let movedAt = 0
export function whenSettled(hold: (timer: number) => void, take: () => void) {
  const settle = () => {
    const wait = Math.max(settleFrom, movedAt + SETTLE.after) - performance.now()
    if (wait > 0) return hold(window.setTimeout(settle, wait))
    settleFrom = performance.now() + SETTLE.apart
    hold(0)
    take()
  }
  hold(window.setTimeout(settle, SETTLE.after))
}
const GROW = 24
const GROW_WIDE = 128

export const GLASS_CSS = `
${TEMPO_CSS}
@layer components{:where([data-glass-host]){position:relative;isolation:isolate}}
[data-glass-host],[data-glass-anchor]{-webkit-tap-highlight-color:transparent}
[data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes glass-marquee{to{transform:translateX(-50%)}}
[data-glass-marquee]{animation:glass-marquee var(--glass-marquee-duration,5s) linear infinite}
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
[data-glass-in]{animation:glass-in var(--glass-swap-time,.38s) var(--glass-swap-ease,cubic-bezier(.2,.8,.2,1)) both}
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-draw{from{stroke-dashoffset:25}}
[data-glass-draw]{stroke-dasharray:25;animation:glass-draw .42s cubic-bezier(.65,0,.35,1) .12s both}
@keyframes glass-spin{to{transform:rotate(1turn)}}
[data-glass-spin]{animation:glass-spin .8s linear infinite}
[data-glass-ready] [data-glass-fallback]{visibility:hidden}
[data-glass-ready] [data-glass-fallback] [data-glass-marquee]{animation:none}
@keyframes glass-fade{from{opacity:0}}
@keyframes glass-breathe{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){[data-glass-marquee],[data-glass-draw]{animation:none}[data-glass-in],[data-glass-letter]{animation:glass-fade .15s ease-out both}[data-glass-spin]{animation:glass-breathe 1.6s ease-in-out infinite}}
`

function sameLook(a: ReactNode, b: ReactNode): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameLook(item, b[i]))
  if (!isValidElement(a) || !isValidElement(b)) return false
  if (a.type !== b.type || a.key !== b.key) return false
  const pa = a.props as Record<string, unknown>
  const pb = b.props as Record<string, unknown>
  for (const key of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const x = pa[key]
    const y = pb[key]
    if (key === 'children') {
      if (!sameLook(x as ReactNode, y as ReactNode)) return false
    } else if (key === 'icon' || ((x === null || typeof x !== 'object') && typeof x !== 'function') || ((y === null || typeof y !== 'object') && typeof y !== 'function')) {
      if (!Object.is(x, y) && !(typeof x === 'function' && typeof y === 'function')) return false
    }
  }
  return true
}

export function useGlassTempo(own?: GlassTempo): GlassTempo {
  return useSyncExternalStore(onGlassTempo, () => tempoOf(own), () => own ?? 'default')
}

export function GlassSwap({ children }: { children?: ReactNode }) {
  const [shown, setShown] = useState({ look: children, turn: 0 })
  const many = Array.isArray(children)
  if (!many && !sameLook(shown.look, children)) setShown({ look: children, turn: shown.turn + 1 })
  if (many) return <>{children.map((child, i) => <GlassSwap key={i}>{child}</GlassSwap>)}</>
  if (shown.turn === 0 || children === null || children === undefined || typeof children === 'boolean') return <>{children}</>
  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children)
    return (
      <>
        <span key={shown.turn} aria-hidden>
          {Array.from(text, (char, i) => (
            <span key={i} data-glass-letter="" style={{ '--glass-c': i } as CSSProperties}>
              {char}
            </span>
          ))}
        </span>
        <span className="sr-only">{text}</span>
      </>
    )
  }
  return (
    <span key={shown.turn} data-glass-in="" style={{ display: 'inline-flex' }}>
      {children}
    </span>
  )
}

export const GLASS_REVEAL = 'duration-[320ms] ease-[cubic-bezier(0.4,0,0.6,1)] motion-reduce:transition-none'

export function GlassReveal({ word, shown, keep = false, children }: { word: ReactNode; shown: boolean; keep?: boolean; children?: ReactNode }) {
  const text = useRef<HTMLSpanElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const [wide, setWide] = useState<{ word: number; icon: number }>()
  useLayoutEffect(() => {
    const a = text.current
    const b = mark.current
    if (!a) return
    const measure = () => {
      const word = parseFloat(getComputedStyle(a).width)
      const icon = b ? parseFloat(getComputedStyle(b).width) : 0
      if (word > 0 && (icon > 0 || !b)) setWide((was) => (was && was.word === word && was.icon === icon ? was : { word, icon }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(a)
    if (b) watch.observe(b)
    return () => watch.disconnect()
  }, [keep])
  if (keep) {
    const open = `max(var(--glass-open, 0), ${shown ? 1 : 0})`
    return (
      <span className="inline-flex items-center">
        {children}
        <span
          aria-hidden={!shown}
          className={`block overflow-hidden [interpolate-size:numeric-only] transition-[width,opacity] ${GLASS_REVEAL}`}
          style={wide ? { width: `calc(${wide.word}px * ${open})`, opacity: open } : { maxWidth: `calc(999px * ${open})`, opacity: open }}
        >
          <span ref={text} className="block w-max ps-[var(--glass-gap,0.5em)] whitespace-nowrap">
            {word}
          </span>
        </span>
      </span>
    )
  }
  const unseen = wide || shown ? '' : 'w-0'
  const fade = `col-start-1 row-start-1 transition-opacity ${GLASS_REVEAL}`
  return (
    <span className={`relative grid items-center overflow-hidden [interpolate-size:numeric-only] transition-[width] ${GLASS_REVEAL}`} style={{ width: wide && (shown ? wide.word : wide.icon) }}>
      <span aria-hidden={!shown} className={`block ${fade} ${unseen}`} style={{ opacity: shown ? 1 : 0 }}>
        <span ref={text} className="block w-max whitespace-nowrap">
          {word}
        </span>
      </span>
      <span ref={mark} aria-hidden={shown} className={`flex w-max items-center justify-self-start ${fade}`} style={{ opacity: shown ? 0 : 1 }}>
        {children}
      </span>
    </span>
  )
}

const followed = new WeakSet<Element>()
export function followGlass(root: Element) {
  const engine = getGlassEngine()
  if (!engine || followed.has(root)) return
  followed.add(root)
  const placed = new Map<Element, string>()
  let still = 0
  engine.drive((dt) => {
    let moved = false
    const hosts = root.querySelectorAll('[data-glass-host]')
    for (const el of root.matches('[data-glass-host]') ? [root, ...hosts] : hosts) {
      const box = el.getBoundingClientRect()
      const at = `${box.left.toFixed(2)}|${box.top.toFixed(2)}|${box.width.toFixed(2)}|${box.height.toFixed(2)}`
      if (at === placed.get(el)) continue
      placed.set(el, at)
      el.dispatchEvent(new Event('glass-measure'))
      moved = true
    }
    still = moved ? 0 : still + dt
    if (still < 0.25 && root.isConnected) return true
    followed.delete(root)
    return false
  })
}

export function GlassStyles() {
  return (
    <style href="liquid-glass" precedence="default">
      {GLASS_CSS}
    </style>
  )
}

export function GlassLayer({
  material = 'clear',
  droplet = 'none',
  tint = 0.6,
  blur = 0,
  backdrop,
  live = false,
  slack = 0,
  except,
  trigger,
  disabled = false,
  swell = true,
  pulse,
  pulseHold,
  pull = true,
  restHeight,
  optics,
}: GlassLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dropletRef = useRef(droplet)
  dropletRef.current = droplet
  const roomX = Math.max(0, typeof slack === 'number' ? slack : (slack.x ?? 0))
  const roomY = Math.max(0, typeof slack === 'number' ? slack : (slack.y ?? 0))
  const fixedWidth = typeof slack === 'object' && !!slack.fixedWidth
  const tuneRef = useRef({ tint, blur, optics, restHeight })
  tuneRef.current = { tint, blur, optics, restHeight }
  const pokeRef = useRef<(() => void) | null>(null)
  useEffect(() => pokeRef.current?.(), [droplet, tint, blur, optics, restHeight])
  const pulseRef = useRef<(() => void) | null>(null)
  const pulseHoldRef = useRef(pulseHold)
  pulseHoldRef.current = pulseHold
  const nodRef = useRef<(() => void) | null>(null)
  const lastDroplet = useRef(droplet)
  useEffect(() => {
    const from = lastDroplet.current
    lastDroplet.current = droplet
    if (from !== droplet && from !== 'none' && droplet !== 'none') nodRef.current?.()
  }, [droplet])
  const lastPulse = useRef(pulse)
  useEffect(() => {
    if (Object.is(lastPulse.current, pulse)) return
    lastPulse.current = pulse
    pulseRef.current?.()
  }, [pulse])

  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    const engine = disabled ? null : getGlassEngine()
    if (!canvas || !host || !ctx || !engine) return

    const clear = material === 'clear'
    let w = 0
    let h = 0
    let hasDroplet = false
    let corner: number | null = null
    let corners: [number, number, number, number] | null = null
    let surface: Rgb = [1, 1, 1]
    let color: [Rgb, Rgb] = [
      [1, 1, 1],
      [1, 1, 1],
    ]
    let border: [Rgb, Rgb] | null = null
    let borderAlpha = 1
    let outline: { color: Rgb; alpha: number } | null = null
    let darkGlass = false
    let colorT = 1
    let unpaintable = false
    let sampled = false
    let pressed = false
    let hovered = false
    let ready = false
    const page = {
      canvas: document.createElement('canvas'),
      ctx: null as CanvasRenderingContext2D | null,
      key: '',
      at: 0,
      stale: true,
      fill: '',
      size: '',
      lx: 0,
      ly: 0,
      sx: 0,
      sy: 0,
      pinned: [] as Element[],
      painted: [] as Element[],
      pins: [] as { left: number; top: number; right: number; bottom: number }[],
      rigid: false,
      ex: 0,
      ey: 0,
      a: 1,
      d: 1,
      e: 0,
      f: 0,
      box: { left: 0, top: 0, right: 0, bottom: 0 },
      read: '',
      scrolled: false,
      timer: 0,
      near: undefined as Element[] | undefined,
    }
    const press: Spring = { x: 0, v: 0 }
    const growX: Spring = { x: 0, v: 0 }
    const growY: Spring = { x: 0, v: 0 }
    const scale: Spring = { x: 1, v: 0 }
    const drop: Spring = { x: 0, v: 0 }
    let buds: { x: number; y: number; r: number; el: HTMLElement }[] = []
    const rode: string[] = []
    const ride = (i: number, dx: number, size: number, out: number) => {
      const key = `${dx.toFixed(1)}|${size.toFixed(3)}|${out.toFixed(3)}`
      if (rode[i] === key) return
      rode[i] = key
      const style = buds[i].el.style
      style.setProperty('--glass-drop-x', `${dx.toFixed(1)}px`)
      style.setProperty('--glass-drop-size', size.toFixed(3))
      style.setProperty('--glass-drop-out', out.toFixed(3))
    }
    let budPull = 0
    let budRise = 0
    let budSide = 0
    let budClock = 0
    const budSprings: Spring[] = []
    let closing = 0
    let settle = 0
    let nod = 0
    let nodDue = false
    const playNod = () => {
      nodDue = false
      if (hovered) {
        growX.v += PULSE_KICK.x
        growY.v += PULSE_KICK.y
      } else nod = PULSE
    }
    let bend = 0
    let bendFrom = 0
    let bent = ''
    let unstretched = ''
    let unstretchedAt = ''
    const setBend = (next: string) => {
      if (bent === next) return
      bent = next
      if (next) host.style.setProperty('--glass-bend', next)
      else host.style.removeProperty('--glass-bend')
    }
    const maxScale = () => 1 + (2 * MAX_GROW_PX) / Math.max(w, 1)
    const view: GlassView = {
      canvas,
      ctx,
      dirty: true,
      visible: false,
      button: swell,
      pull: pull && swell,
      grow: 1,
      step: (dt, still) => {
        if (still) {
          press.x = growX.x = growY.x = press.v = growX.v = growY.v = 0
          drop.x = hasDroplet && dropletRef.current === 'apart' ? 1 : 0
          drop.v = 0
          for (const b of budSprings) {
            b.x = drop.x
            b.v = 0
          }
          closing = drop.x ? 0 : 1
          bendFrom = hovered ? 1 : 0
          settle = nod = bend = 0
          nodDue = false
          setBend('')
          scale.x = 1
          view.grow = 1
          if (colorT !== 1) view.dirty = true
          colorT = 1
          return false
        }
        const greeting = settle > 0
        settle = Math.max(0, settle - dt)
        const nodding = nod > 0
        nod = Math.max(0, nod - dt)
        const hov = hovered || greeting || nodding ? 1 : 0
        const down = pressed || (swell && view.held === true) || greeting
        const target = down ? Math.min(PRESS_SCALE, maxScale()) : hov ? Math.min(HOVER_SCALE, maxScale()) : 1
        const a = stepSpring(press, down ? 1 : 0, SPRINGS.press, dt)
        const b = stepSpring(growX, hov, SPRINGS.hoverX, dt)
        const c = stepSpring(growY, hov, SPRINGS.hoverY, dt)
        const d = stepSpring(scale, target, SPRINGS.press, dt)
        const apart = dropletRef.current === 'apart' && view.visible && !pressed
        const row = buds.length > 0
        let e = hasDroplet ? stepSpring(drop, apart ? 1 : 0, row ? (apart ? SPRINGS.budBody : SPRINGS.budIn) : apart ? SPRINGS.dropletOut : SPRINGS.dropletIn, dt) : false
        budClock = row && apart ? budClock + dt : 0
        for (let i = 0; i < buds.length; i++) {
          const out = apart && budClock >= BUD.wait + (i ? BUD.lead + (i - 1) * BUD.stagger : 0)
          if (stepSpring((budSprings[i] ??= { x: 0, v: 0 }), out ? 1 : 0, out ? SPRINGS.budOut : SPRINGS.budIn, dt) || (apart && !out)) e = true
        }
        closing = clamp(closing + (apart ? -1 : 1) * dt * 12)
        if (nodDue && (apart || drop.x < NOD_AT)) playNod()
        bend = clamp(bend + ((greeting ? 1 : 0) - bend) * Math.min(1, dt * (greeting ? PULSE_BEND.in : PULSE_BEND.out)))
        if (!greeting && bend < 0.004) bend = 0
        bendFrom = clamp(bendFrom + (hov - bendFrom) * Math.min(1, dt * (hov > bendFrom ? PULSE_BEND.even : PULSE_BEND.back)))
        const by = bend * PULSE_BEND.amount * 2 * HOVER_GROW
        setBend(bend ? `${(1 + (by * (growX.x - bendFrom) * h) / Math.max(w, 1)).toFixed(4)} ${(1 + by * (growY.x - bendFrom)).toFixed(4)}` : '')
        view.grow = scale.x
        const fading = 1 - colorT > 0.004
        colorT = fading ? colorT + (1 - colorT) * Math.min(1, dt * 14) : 1
        return a || b || c || d || e || greeting || nodding || nodDue || bend > 0 || fading || (clear && live && view.visible)
      },
      lens: (refresh) => {
        if (refresh) {
          w = host.offsetWidth
          h = host.offsetHeight
          const style = getComputedStyle(host)
          const pxOf = (rounding: string) => (rounding.endsWith('%') ? (Math.min(w, h) * parseFloat(rounding)) / 100 : parseFloat(rounding) || 0)
          const px = pxOf(style.borderTopLeftRadius)
          corner = px >= Math.min(w, h) / 2 - 0.5 ? null : px
          const four: [number, number, number, number] = [px, pxOf(style.borderTopRightRadius), pxOf(style.borderBottomRightRadius), pxOf(style.borderBottomLeftRadius)]
          corners = corner !== null && four.some((r) => Math.abs(r - px) > 0.01) ? four : null
          const had = hasDroplet
          const marked = dropletRef.current === 'none' ? [] : ([...host.children].filter((c) => c.hasAttribute('data-glass-drop')) as HTMLElement[])
          hasDroplet = marked.length > 0
          const lone = marked.length === 1 ? marked[0].dataset.glassDrop : ''
          const over = lone === 'above' || lone === 'beside'
          buds =
            marked.length > 1 || over
              ? marked
                  .map((el) => ({ x: el.offsetLeft + host.clientLeft + el.offsetWidth / 2 - w / 2, y: el.offsetTop + host.clientTop + el.offsetHeight / 2 - h / 2, r: el.offsetWidth / 2, el }))
                  .sort((a, b) => a.x - b.x)
                  .slice(0, 4)
              : []
          rode.length = 0
          budPull = buds.length > 1 ? Math.max(0, w / 2 - (buds[0].x - buds[0].r - Math.max(0, buds[1].x - buds[1].r - buds[0].x - buds[0].r))) : 0
          budRise = lone === 'above' ? Math.max(0, -h / 2 - (buds[0].y - buds[0].r)) : 0
          budSide = lone !== 'beside' ? 0 : buds[0].x < 0 ? -Math.max(0, -w / 2 - (buds[0].x - buds[0].r)) : Math.max(0, buds[0].x + buds[0].r - w / 2)
          if (hasDroplet !== had) engine.wake()
          const s = engine.resolveColor(surfaceColorOf(host.parentElement))
          surface = [s[0], s[1], s[2]]
          if (clear) {
            const o = tuneRef.current.optics
            const luminance = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2]
            const custom = o?.tintColor || getComputedStyle(host).getPropertyValue('--glass-tint').trim() || (luminance > 0.5 ? '' : (o?.dark?.tintColor ?? ''))
            const t = custom ? engine.resolveColor(custom) : null
            const tc: Rgb = t ? [t[0], t[1], t[2]] : luminance > 0.5 ? [1, 1, 1] : [0, 0, 0]
            const tone = 0.2126 * tc[0] + 0.7152 * tc[1] + 0.0722 * tc[2] > 0.5 ? 'light' : 'dark'
            if (host.dataset.glassTone !== tone) host.dataset.glassTone = tone
            darkGlass = tone === 'dark'
            color = [tc, tc]
            const line = darkGlass ? { ...o, ...o?.dark } : o
            const bc = line?.borderColor && (line.borderAlpha ?? 0) > 0 ? engine.resolveColor(line.borderColor) : null
            border = bc ? [[bc[0], bc[1], bc[2]], [bc[0], bc[1], bc[2]]] : null
            borderAlpha = bc ? clamp((line?.borderAlpha ?? 0) * bc[3]) : 1
            const oc = (line?.outlineAlpha ?? 0) > 0 ? engine.resolveColor(line?.outlineColor || '#000000') : null
            outline = oc ? { color: [oc[0], oc[1], oc[2]], alpha: clamp((line?.outlineAlpha ?? 0) * oc[3]) } : null
            colorT = 1
            sampled = true
          } else {
            const had = 'glassReady' in host.dataset
            const transition = host.style.transition
            host.style.transition = 'none'
            if (had) delete host.dataset.glassReady
            const st = getComputedStyle(host)
            const fill = engine.resolveColor(st.backgroundColor)
            const bw = st.borderTopStyle === 'solid' ? parseFloat(st.borderTopWidth) || 0 : 0
            const bc = engine.resolveColor(st.borderTopColor)
            const cannot = st.backgroundImage !== 'none' || (st.borderTopStyle !== 'solid' && st.borderTopStyle !== 'none')
            if (had) {
              host.dataset.glassReady = ''
              void getComputedStyle(host).backgroundColor
            }
            host.style.transition = transition
            const next = mixRgb(surface, [fill[0], fill[1], fill[2]], fill[3])
            const nextBorder: Rgb | null = bw > 0 && bc[3] > 0.02 ? mixRgb(next, [bc[0], bc[1], bc[2]], bc[3]) : null
            unpaintable = cannot || (fill[3] < 0.02 && !nextBorder)
            const now = sampled ? mixRgb(color[0], color[1], colorT) : next
            const nowBorder = sampled && border ? mixRgb(border[0], border[1], colorT) : (nextBorder ?? next)
            const changed = sampled && (now.some((v, i) => Math.abs(v - next[i]) > 0.004) || !!border !== !!nextBorder)
            color = [now, next]
            border = nextBorder ? [nowBorder, nextBorder] : null
            colorT = changed ? 0 : 1
            sampled = true
            if (changed) engine.wake()
          }
        }
        if (w < 2 || h < 2) return null
        if (unpaintable) {
          if (ready) {
            ready = false
            delete host.dataset.glassReady
          }
          return null
        }
        const p = clamp(press.x, -0.12, 1.15)
        const s = Math.max(0.5, scale.x)
        const k = lerp(1, Math.min(PRESS_SCALE, maxScale()), p) / s
        const grow = (h * HOVER_GROW) / s
        const row = buds.length > 0
        const t = hasDroplet ? clamp(drop.x, 0, row ? 1.2 : 1.06) : 0
        const pull = row ? budPull * t : h * (1 + DROPLET_GAP) * t
        const rise = budRise * (1 - t)
        const aside = Math.abs(budSide) * (1 - t)
        const sideways = Math.sign(budSide)
        const sh = Math.max(1, tuneRef.current.restHeight ?? h)
        const hy = (h / 2) * k + grow * growY.x
        const dropX = (w / 2 - h / 2) * k + grow * lerp(growX.x - growY.x, growX.x * 0.5, smooth(0, 0.15, t))
        const swing = row ? Math.ceil((buds[buds.length - 1].x - (w / 2 - budPull)) * BUD.overshoot) + 2 : 0
        const reach = Math.max((w / 2) * k + grow * growX.x, !row && t > 0.001 ? dropX + hy : 0)
        const px = view.pulled?.sx ?? 1
        const py = view.pulled?.sy ?? 1
        const most = px === 1 && py === 1 ? 0 : Math.max(w, h) <= PULL.smallUntil ? PULL.smallStretchMax : PULL.stretchMax
        const melt = swell ? Math.ceil(cohesionSoftness(h) / 4) + 3 : 0
        const tuned = tuneRef.current.optics
        const cast = (tuned?.shadow ?? 1) > 0
        const softly = (swell ? 34 : 34 * 0.6) * Math.max(0.05, tuned?.shadowSoftness ?? 1) * 1.5
        const below = ((swell ? 22 : 22 * 0.5) * Math.max(0, tuned?.shadowOffset ?? 1) * 1.6 + softly) / DESIGN_HEIGHT
        const beside = cast && (tuned?.shadowSoftness ?? 1) > 1 ? Math.ceil((sh * softly) / DESIGN_HEIGHT) + 8 : 0
        const bevelWidth = tuned?.bendMode !== 'bezel' ? 0 : tuned.bendDepth === undefined ? Math.min(0.3 * Math.min(w, h), 36) : (clamp(tuned.bendDepth) * Math.min(w, h)) / 2
        const bezel = bevelWidth > 0 ? { depth: bevelWidth, bend: (tuned?.refraction ?? 2) * 0.5 * bevelWidth, zoom: tuned?.zoom, split: 0.2 * Math.max(0, tuned?.dispersion ?? 0.6), shine: tuned?.rimShine } : undefined
        const outward = bezel && bezel.bend < 0 ? Math.ceil(-bezel.bend) + 2 : 0
        const besideFor = (stretch: number) => Math.max(8, Math.ceil(reach * (1 + stretch) - w / 2 + 2), melt, swing, beside, outward, budSide ? Math.ceil(Math.abs(budSide)) + 10 : 0)
        const aboveFor = (stretch: number) => Math.max(10, Math.ceil(hy * (1 + stretch) - h / 2 + 2), melt, Math.ceil(beside / 3), outward, budRise ? Math.ceil(budRise) + 10 : 0)
        const padX = besideFor(most)
        const above = aboveFor(most)
        const padBottom = Math.max(!cast ? above : Math.round(sh * Math.max(0.8, below + 0.08) + 4) + (beside ? 8 : 0), outward)
        const padTop = above + (roomX > 0 || roomY > 0 ? (GROW - ((Math.ceil(h) + above + padBottom) % GROW)) % GROW : 0)
        const pullRoom = most ? { x: padX - besideFor(0), top: above - aboveFor(0) } : undefined
        const spare = roomX > 0 && !fixedWidth ? (GROW_WIDE - ((Math.ceil(w) + 2 * padX) % GROW_WIDE)) % GROW_WIDE : 0
        const origin = `${padX + w / 2}px ${padTop + h / 2}px`
        const undo = px === 1 && py === 1 ? '' : `${(1 / px).toFixed(6)} ${(1 / py).toFixed(6)}`
        if (undo !== unstretched || (undo && origin !== unstretchedAt)) {
          canvas.style.transformOrigin = unstretchedAt = origin
          canvas.style.scale = unstretched = undo
        }
        const rect = host.getBoundingClientRect()
        const pc = clamp(press.x)
        const unit = sh / DESIGN_HEIGHT
        const bevel = lerp(DESIGN_HEIGHT * 0.42, 62, pc)
        const radius = corner === null ? 999 : corner * (hy / (h / 2))
        const each = corners ? (corners.map((r) => r * (hy / (h / 2))) as [number, number, number, number]) : undefined
        const { tint, blur, optics: o } = tuneRef.current
        const strength = Math.max(clamp(o?.light ?? 1, 0, 3), 1e-4)
        const bridge = h * 0.34 * py * smooth(0, 0.15, t) * (1 - smooth(0.8, 1, t))
        const dip = Math.hypot(hy * py, (pull * k * px) / 2) - hy * py
        const droplets = !row
          ? undefined
          : buds.flatMap((b, i) => {
              const d = Math.min(budSprings[i]?.x ?? 0, 1 + BUD.overshoot)
              const size = lerp(BUD.seed, 1, smooth(0, Math.min(1, BUD.grown + i * BUD.grownStep), d))
              const x = lerp(lerp(buds[0].x, b.x, clamp(BUD.from)), b.x, d)
              ride(i, x - b.x, size, clamp(d))
              if (d <= 0.001) return []
              const soft = sh * BUD.softness * smooth(0, 0.15, d) * (1 - smooth(0.8, 1, d))
              return [{ x, y: b.y + rise / 2, r: b.r * size, k: soft * (1 - 0.6 * closing) }]
            })
        return {
          left: -padX - host.clientLeft,
          top: -padTop - host.clientTop,
          width: w + 2 * padX + spare,
          height: h + padTop + padBottom,
          room: pullRoom,
          unit,
          cx: padX + w / 2,
          cy: padTop + h / 2 - rise / 2,
          hx: ((w / 2 - pull / 2) * k + grow * growX.x) * px + aside / 2,
          hy: hy * py + rise / 2,
          radius,
          corners: each,
          bodyX: (-pull / 2) * k * px + (sideways * aside) / 2,
          droplets,
          droplet:
            !row && t > 0.001
              ? {
                  x: dropX * px,
                  r: hy * py,
                  k: lerp(bridge, Math.min(bridge, 4 * dip), closing),
                }
              : undefined,
          bevel: (corner === null ? bevel : Math.min(bevel, (radius / unit) * 1.2)) * Math.max(0.05, o?.bevel ?? 1),
          band: corner === null || hasDroplet ? undefined : bevel * 0.35 * Math.max(0.05, o?.bendDepth ?? 1),
          shadow: (0.12 * lerp(0.55, 1, pc) * Math.max(0, o?.shadow ?? 1)) / strength,
          shadowSoftness: 34 * lerp(0.6, 1, pc) * Math.max(0.05, o?.shadowSoftness ?? 1),
          shadowOffset: 22 * lerp(0.5, 1, pc) * Math.max(0, o?.shadowOffset ?? 1),
          shadowFlush: o?.shadowFlush,
          strength,
          tune: o && {
            rim: o?.rim ?? 0,
            rimWidth: o.rimWidth,
            fresnel: o.fresnel,
            inner: o.inner,
            reflection: o.reflection,
            caustic: o.caustic,
            mirror: o.mirror,
            bendCurve: o.bendCurve,
            bendDepth: o.bendDepth,
            saturation: o.saturation,
            frostEdge: o.frostEdge,
          },
          color: mixRgb(color[0], color[1], colorT),
          border: border ? mixRgb(border[0], border[1], colorT) : undefined,
          borderAlpha: clear ? borderAlpha : undefined,
          borderWidth: clear ? o?.borderWidth : undefined,
          outline: clear && outline ? { ...outline, width: Math.max(0, o?.outlineWidth ?? 1) } : undefined,
          surface,
          edgeClear: 0.2,
          cursorLight: o?.cursorLight ?? false,
          pointerLight: true,
          reflection: !clear ? undefined : {
            height: sh,
            live,
            paint: (around, reach) => {
              const r = host.getBoundingClientRect()
              const box = { left: r.left + (r.width - w) / 2 - padX, top: r.top + (r.height - h) / 2 - padTop, width: w + 2 * padX + spare, height: h + padTop + padBottom }
              drawAround(around, (backdrop ? host.closest(backdrop) : null) ?? document.body, box, reach, {
                skip: (el) => el === host || el.hasAttribute('data-glass-skip') || (!!except && el.matches(except)),
                onStale: dirty,
              })
            },
          },
          refraction: clear
            ? {
                paint: (back) => {
                  back.translate(padX, padTop)
                  const fill = rgbCss(surface)
                  const recoloured = fill !== page.fill
                  page.fill = fill
                  back.fillStyle = fill
                  back.fillRect(-padX, -padTop, w + 2 * padX + spare, h + padTop + padBottom)
                  const root = (backdrop ? host.closest(backdrop) : null) ?? document.body
                  const r = host.getBoundingClientRect()
                  const lx = r.left + (r.width - w) / 2
                  const ly = r.top + (r.height - h) / 2
                  const target = back.canvas
                  const key = `${target.width}:${target.height}:${Math.round(lx * 2)}:${Math.round(ly * 2)}:${Math.round(scrollX)}:${Math.round(scrollY)}`
                  const now = performance.now()
                  if (!page.ctx) page.ctx = page.canvas.getContext('2d')
                  const region = { left: lx - padX, top: ly - padTop, right: lx + w + padX, bottom: ly + h + padBottom }
                  const dx = lx - page.lx + scrollX - page.sx
                  const dy = ly - page.ly + scrollY - page.sy
                  const touching = page.pinned.filter((el) => {
                    const b = el.getBoundingClientRect()
                    return b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom
                  })
                  const still =
                    scrollX === page.sx && scrollY === page.sy
                      ? touching.every((el) => page.painted.includes(el))
                      : page.rigid && !touching.length && !page.pins.some((b) => b.right > dx - padX && b.left < dx + w + padX && b.bottom > dy - padTop && b.top < dy + h + padBottom)
                  const rides = !live && still && page.size === `${target.width}:${target.height}` && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05
                  const at = back.getTransform()
                  const moved = key !== page.key
                  const holds =
                    !live &&
                    page.ex + page.ey > 0 &&
                    still &&
                    at.a === page.a &&
                    at.d === page.d &&
                    dx - padX > page.box.left - 0.05 &&
                    dy - padTop > page.box.top - 0.05 &&
                    dx + w + padX < page.box.right + 0.05 &&
                    dy + h + padBottom < page.box.bottom + 0.05
                  const byScroll = page.scrolled
                  page.scrolled = false
                  if (page.near !== view.near) {
                    page.near = view.near
                    page.stale = true
                  }
                  const aged = now - page.at > (live ? 12 : 120)
                  const carried = rides && byScroll
                  const again = !!page.ctx && (page.stale || (holds ? recoloured : (moved && !rides) || (aged && !carried)))
                  clearTimeout(page.timer)
                  page.timer = 0
                  if (page.ctx && again) {
                    page.stale = false
                    page.key = key
                    page.at = now
                    page.size = `${target.width}:${target.height}`
                    page.lx = lx
                    page.ly = ly
                    page.sx = scrollX
                    page.sy = scrollY
                    const rx = live ? 0 : roomX
                    const ry = live ? 0 : roomY
                    const ex = Math.round(rx * at.a)
                    const ey = Math.round(ry * at.d)
                    page.ex = ex
                    page.ey = ey
                    page.a = at.a
                    page.d = at.d
                    page.e = at.e
                    page.f = at.f
                    page.box = { left: -padX - rx, top: -padTop - ry, right: w + padX + rx, bottom: h + padBottom + ry }
                    const reach = { left: region.left - rx, top: region.top - ry, right: region.right + rx, bottom: region.bottom + ry }
                    if (page.canvas.width !== target.width + 2 * ex || page.canvas.height !== target.height + 2 * ey) {
                      page.canvas.width = target.width + 2 * ex
                      page.canvas.height = target.height + 2 * ey
                    }
                    const pc2 = page.ctx
                    pc2.setTransform(1, 0, 0, 1, 0, 0)
                    pc2.clearRect(0, 0, page.canvas.width, page.canvas.height)
                    pc2.setTransform(at.a, at.b, at.c, at.d, at.e + ex, at.f + ey)
                    const found = { pinned: [] as Element[], touched: false, loose: false }
                    drawDom(pc2, root, {
                      origin: { left: lx, top: ly },
                      region: reach,
                      pinnedIn: region,
                      skip: (el) => el === host || el.hasAttribute('data-glass-skip') || !!view.near?.includes(el) || (!!except && el.matches(except)),
                      onStale: () => {
                        page.stale = true
                        view.dirty = true
                        engine.wake()
                      },
                      found,
                    })
                    page.pinned = found.pinned
                    page.rigid = !found.loose
                    page.painted = []
                    page.pins = []
                    for (const el of found.touched ? found.pinned : []) {
                      const b = el.getBoundingClientRect()
                      if (!(b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom)) continue
                      page.painted.push(el)
                      page.pins.push({ left: b.left - lx, top: b.top - ly, right: b.right - lx, bottom: b.bottom - ly })
                    }
                  }
                  back.save()
                  back.setTransform(1, 0, 0, 1, 0, 0)
                  const kept = holds && !again
                  const ox = kept ? -Math.round(page.ex + page.a * dx + page.e - at.e) : -page.ex
                  const oy = kept ? -Math.round(page.ey + page.d * dy + page.f - at.f) : -page.ey
                  back.drawImage(page.canvas, ox, oy)
                  back.restore()
                  if (kept ? !rides || (!byScroll && now - page.at > SETTLE.after) : carried && aged && !again) {
                    whenSettled(
                      (timer) => (page.timer = timer),
                      () => {
                        page.stale = true
                        view.repaint = true
                        engine.wake()
                      },
                    )
                  }
                  const read = `${target.width}:${target.height}:${ox}:${oy}`
                  const shifted = read !== page.read
                  page.read = read
                  if (kept && shifted) movedAt = now
                  return again || recoloured || shifted
                },
                refract: lerp(44, 37, pc) * Math.max(0, o?.refraction ?? 1),
                magnify: Math.max(0, o?.magnify ?? 0),
                dispersion: Math.max(0, o?.dispersion ?? 0.12),
                blurCenter: Math.max(0, o?.clearBlur ?? 0.35),
                blurEdge: Math.max(0, o?.clearBlurEdge ?? 2.2),
                frost: clamp(darkGlass ? (o?.dark?.tint ?? tint) : tint),
                blur,
                blurMix: o?.frostMix,
                radial: o?.bendMode === 'radial' ? 0.065 * Math.max(0, o?.refraction ?? 1) : undefined,
                bezel,
              }
            : undefined,
          screenX: rect.left + rect.width / 2,
          screenY: rect.top + rect.height / 2,
          scale: rect.width / Math.max(w * px, 1e-3),
        }
      },
      drawn: () => {
        if (ready) return
        ready = true
        host.dataset.glassReady = ''
      },
      lost: () => {
        delete host.dataset.glassReady
        view.grow = 1
      },
    }

    const isDisabled = () => host.matches(":disabled, [aria-disabled='true']")
    const dirty = () => {
      view.dirty = true
      engine.wake()
    }
    pokeRef.current = dirty
    nodRef.current = () => {
      if (!swell || host.matches(':disabled')) return
      if (hasDroplet && dropletRef.current === 'merged' && drop.x >= NOD_AT) nodDue = true
      else playNod()
      dirty()
    }
    pulseRef.current = () => {
      if (!swell || host.matches(':disabled')) return
      if (hovered) {
        growX.v += PULSE_KICK.x
        growY.v += PULSE_KICK.y
      }
      settle = Math.max(0, pulseHoldRef.current ?? PULSE)
      engine.light(view)
      dirty()
    }
    lightOf.set(host, () => {
      engine.light(view)
      dirty()
    })
    const unlit = () => lightOf.delete(host)
    const onDown = () => {
      if (!swell || isDisabled()) return
      pressed = true
      engine.wake()
    }
    const onUp = () => {
      pressed = false
      engine.wake()
    }
    const onEnter = (e: PointerEvent) => {
      if (!swell || e.pointerType !== 'mouse' || isDisabled()) return
      hovered = true
      dirty()
    }
    const onLeave = () => {
      pressed = false
      hovered = false
      dirty()
    }
    const target: HTMLElement = (trigger ? host.closest<HTMLElement>(trigger) : null) ?? host
    if (target !== host) view.pressArea = target
    target.addEventListener('pointerdown', onDown)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
    target.addEventListener('pointerenter', onEnter)
    target.addEventListener('pointerleave', onLeave)
    const io = new IntersectionObserver(([entry]) => {
      view.visible = entry.isIntersecting
      dirty()
    })
    io.observe(host)
    const ro = new ResizeObserver(dirty)
    ro.observe(host)
    const onMeasure = () => {
      page.stale = true
      dirty()
    }
    host.addEventListener('glass-measure', onMeasure)
    const mo = new MutationObserver(dirty)
    mo.observe(host, {
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'disabled', 'aria-pressed', 'aria-checked', 'aria-selected', 'aria-expanded', 'data-state'],
    })
    const onScroll = (e: Event) => {
      const box = e.target instanceof Element ? e.target : null
      if (box && box.closest('[data-glass-popup]')) return
      if (!box) page.scrolled = true
      else if (box.contains(host)) page.stale = true
      else {
        const a = box.getBoundingClientRect()
        const b = canvas.getBoundingClientRect()
        if (!(a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)) return
      }
      view.repaint = true
      engine.wake()
    }
    if (clear) addEventListener('scroll', onScroll, { passive: true, capture: true })
    engine.add(view)

    return () => {
      engine.remove(view)
      clearTimeout(page.timer)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      canvas.width = 0
      canvas.height = 0
      page.canvas.width = 0
      page.canvas.height = 0
      page.ctx = null
      io.disconnect()
      ro.disconnect()
      host.removeEventListener('glass-measure', onMeasure)
      mo.disconnect()
      removeEventListener('scroll', onScroll, { capture: true })
      target.removeEventListener('pointerdown', onDown)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
      target.removeEventListener('pointerenter', onEnter)
      target.removeEventListener('pointerleave', onLeave)
      delete host.dataset.glassReady
      delete host.dataset.glassTone
      host.style.removeProperty('--glass-bend')
      for (const b of buds) for (const name of ['--glass-drop-x', '--glass-drop-size', '--glass-drop-out']) b.el.style.removeProperty(name)
      canvas.style.scale = ''
      pokeRef.current = null
      pulseRef.current = null
      nodRef.current = null
      unlit()
    }
  }, [material, backdrop, live, roomX, roomY, fixedWidth, except, trigger, disabled, swell, pull])

  return (
    <>
      <GlassStyles />
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{ position: 'absolute', zIndex: -1, maxWidth: 'none', pointerEvents: 'none', width: 0, height: 0 }}
      />
    </>
  )
}

export default GlassLayer
