'use client'

import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger, createAccordionController } from '@ui-sdk/react/accordion'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

import { getGlassEngine, type GlassTempo } from './engine'
import { GlassButton, type GlassButtonProps } from './glass-button'
import { GlassLayer, lightGlass, useGlassTempo, type GlassOptics } from './glass-layer'

export { createAccordionController }

export type GlassAccordionVariant = 'pills' | 'tiles'

export type GlassAccordionProps = {
  children?: ReactNode
  className?: string
  variant?: GlassAccordionVariant
  bounce?: boolean
  tempo?: GlassTempo
  tint?: number
  blur?: number
  optics?: GlassOptics
} & Omit<ComponentProps<typeof Accordion>, 'children' | 'className' | 'render'>

export type GlassAccordionListProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<'div'>, 'children' | 'className'>

export type GlassAccordionItemProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof AccordionItem>, 'children' | 'className' | 'render'>

export type GlassAccordionTriggerProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof AccordionTrigger>, 'children' | 'className' | 'render'>

export type GlassAccordionContentProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof AccordionPanel>, 'children' | 'className' | 'render'>

export type GlassAccordionControlProps = { children?: ReactNode; className?: string } & Omit<GlassButtonProps, 'children' | 'className' | 'disabled' | 'focusableWhenDisabled' | 'asChild'>

const MORPH = { seconds: 0.45, closeSeconds: 0.45, ease: [0.645, 0.045, 0.355, 1] as const }
const MORPH_QUICK = { seconds: 0.3, closeSeconds: 0.25 }

const STIFFNESS = 300
const DAMPING = { bounce: 20, flat: 35 }
const TILES_QUICK = { stiffness: 545, bounce: 35, flat: 47 }
const GAP = 10
const CORNER = 18

const TINT = 0.6
const BLUR = 10.25
const OPTICS: GlassOptics = {
  bendMode: 'radial',
  borderColor: '#000000',
  borderAlpha: 0.08,
  borderWidth: 0.3,
  frostMix: 0.89,
  frostEdge: 1.15,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  cursorLight: false,
  shadow: 0,
}
const DARK = { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: 0.79 }
const SLACK = { y: 256 }
const TILES = '[data-glass-accordion-item]'
const ROOM = { x: 320, y: 256 }
const PILLS = '[data-glass-accordion-item],[data-glass-accordion-control]'

const TILE =
  'px-6 rounded-none first:rounded-t-[18px] last:rounded-b-[18px] data-[open]:my-[10px] data-[open]:rounded-[18px] [[data-open]+&]:rounded-t-[18px] has-[+[data-open]]:rounded-b-[18px] [[data-closed]+&]:data-[closed]:-mt-px'
const FALLBACK =
  'border border-black/8 bg-white/(--glass-accordion-tint) text-neutral-900 backdrop-blur-(--glass-accordion-blur) backdrop-saturate-150 dark:border-white/8 dark:bg-black/(--glass-accordion-tint) dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
const ANSWER =
  'transition-[opacity,filter] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[closed]/panel:opacity-0 group-data-[closed]/panel:blur-[2px] group-data-[starting-style]/panel:opacity-0 group-data-[starting-style]/panel:blur-[2px] motion-reduce:blur-none! motion-reduce:transition-none'

const PILL = 'group/item w-fit rounded-[28px]'
const FROST =
  'bg-white/(--glass-accordion-tint) text-neutral-900 ring-1 ring-black/8 backdrop-blur-(--glass-accordion-blur) backdrop-saturate-150 dark:bg-black/(--glass-accordion-tint) dark:text-white dark:ring-white/8 data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
const HEADING = 'flex rounded-[inherit] group-data-[open]/item:absolute group-data-[open]/item:start-0 group-data-[open]/item:top-0'
const LABEL =
  'flex h-14 w-max origin-left cursor-pointer items-center gap-3 rounded-[inherit] ps-3.5 pe-8 text-left text-base font-medium whitespace-nowrap outline-none transition-[opacity,scale,visibility] delay-[200ms,200ms,0s] duration-[300ms,300ms,0s] ease-out focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#3291FF] group-data-[open]/item:invisible group-data-[open]/item:scale-90 group-data-[open]/item:opacity-0 group-data-[open]/item:delay-[0s,0s,150ms] group-data-[open]/item:duration-[150ms,150ms,0s] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 motion-reduce:group-data-[open]/item:scale-100 rtl:origin-right'
const LABEL_QUICK =
  'flex h-14 w-max origin-left cursor-pointer items-center gap-3 rounded-[inherit] ps-3.5 pe-8 text-left text-base font-medium whitespace-nowrap outline-none transition-[opacity,scale,visibility] delay-[150ms,150ms,0s] duration-[150ms,150ms,0s] ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#3291FF] group-data-[open]/item:invisible group-data-[open]/item:scale-90 group-data-[open]/item:opacity-0 group-data-[open]/item:delay-[0s,0s,150ms] group-data-[open]/item:duration-[150ms,150ms,0s] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 motion-reduce:group-data-[open]/item:scale-100 rtl:origin-right'
const CARD =
  'group/panel absolute start-0 top-0 w-max max-w-[min(25rem,100cqw-5rem)] rounded-[inherit] outline-none transition-[visibility] duration-[450ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#3291FF] data-[open]:relative data-[closed]:not-[[hidden=until-found]]:invisible motion-reduce:transition-none'
const CARD_QUICK =
  'group/panel absolute start-0 top-0 w-max max-w-[min(25rem,100cqw-5rem)] rounded-[inherit] outline-none transition-[visibility] duration-[250ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#3291FF] data-[open]:relative data-[closed]:not-[[hidden=until-found]]:invisible motion-reduce:transition-none'
const CONTENT =
  'flex flex-col gap-3 p-7 text-base text-pretty transition-[opacity,translate] delay-150 duration-[400ms] ease-out group-data-[closed]/panel:translate-y-4 group-data-[closed]/panel:opacity-0 group-data-[closed]/panel:delay-0 group-data-[closed]/panel:duration-150 group-data-[starting-style]/panel:translate-y-4 group-data-[starting-style]/panel:opacity-0 motion-reduce:group-data-[closed]/panel:translate-y-0 motion-reduce:group-data-[starting-style]/panel:translate-y-0'
const CONTENT_QUICK =
  'flex flex-col gap-3 p-7 text-base text-pretty transition-[opacity,translate] delay-100 duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[closed]/panel:translate-y-4 group-data-[closed]/panel:opacity-0 group-data-[closed]/panel:delay-0 group-data-[closed]/panel:duration-[120ms] group-data-[starting-style]/panel:translate-y-4 group-data-[starting-style]/panel:opacity-0 motion-reduce:group-data-[closed]/panel:translate-y-0 motion-reduce:group-data-[starting-style]/panel:translate-y-0'
const CONTROL =
  'inline-flex shrink-0 scale-90 opacity-0 transition-[opacity,scale] duration-150 ease-out data-[shown]:scale-100 data-[shown]:opacity-100 data-[shown]:duration-[250ms,150ms] motion-reduce:scale-100'

type Glass = { variant: GlassAccordionVariant; quick: boolean; tint: number; blur: number; optics: GlassOptics; look: CSSProperties }
type Entry = { value: string; disabled: boolean }
type Steps = { open: boolean; next: (offset: -1 | 1) => Entry | undefined; step: (offset: -1 | 1) => void; close: () => void }

const GlassContext = createContext<Glass | null>(null)
const StepsContext = createContext<Steps | null>(null)

const px = (value: number) => `${value.toFixed(2)}px`

function onFrames(advance: (dt: number) => boolean) {
  let running = false
  let release: (() => void) | null = null
  let frame = 0
  let last = 0
  const tick = (now: number) => {
    const dt = Math.min(0.064, Math.max(0, (now - last) / 1000))
    last = now
    running = advance(dt)
    frame = running ? requestAnimationFrame(tick) : 0
  }
  return {
    run() {
      if (running) return
      running = true
      const engine = getGlassEngine()
      if (engine) release = engine.drive((dt) => (running = advance(dt)))
      else {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      }
    },
    stop() {
      release?.()
      cancelAnimationFrame(frame)
    },
  }
}

function follow(hosts: HTMLElement[], own: Set<HTMLElement>, placed: WeakMap<HTMLElement, string>) {
  for (const host of hosts) {
    const box = host.getBoundingClientRect()
    const at = `${box.left.toFixed(2)}|${box.top.toFixed(2)}|${box.width.toFixed(2)}|${box.height.toFixed(2)}`
    if (!own.has(host) && at === placed.get(host)) continue
    placed.set(host, at)
    host.dispatchEvent(new Event('glass-measure'))
  }
}

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
  const slope = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 8; i++) {
      const d = slope(x1, x2, t)
      if (Math.abs(d) < 1e-6) break
      t = Math.min(1, Math.max(0, t - (at(x1, x2, t) - x) / d))
    }
    return at(y1, y2, t)
  }
}

const EASE = bezier(...MORPH.ease)

type Tween = { from: number; to: number; x: number; t: number; d: number; k: number }
type Pill = {
  open: boolean
  width: Tween
  height: Tween
  moving: boolean
}

const tween = (): Tween => ({ from: 0, to: 0, x: 0, t: 0, d: 0, k: 1 })

function head(side: Tween, from: number, to: number, time: { seconds: number; closeSeconds: number }) {
  const back = side.t < side.d && Math.abs(to - side.from) < 0.5
  const come = side.d > 0 ? EASE(Math.min(1, side.t / side.d)) : 1
  side.k = back ? Math.min(1, Math.max(0, come * side.k + (1 - side.k))) : 1
  side.from = side.x = from
  side.to = to
  side.t = 0
  side.d = (to >= from ? time.seconds : time.closeSeconds) * side.k
}

function walk(side: Tween, dt: number) {
  side.t += dt
  if (side.t >= side.d) {
    side.x = side.to
    return false
  }
  side.x = side.from + (side.to - side.from) * EASE(side.t / side.d)
  return true
}

function bindPills(root: HTMLElement, report: (entries: Entry[]) => void, quick: () => boolean) {
  const pills = new WeakMap<HTMLElement, Pill>()
  const placed = new WeakMap<HTMLElement, string>()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let reported = ''

  const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => el.closest('[data-glass-accordion]') === root)
  const part = (host: HTMLElement, name: string) => host.querySelector<HTMLElement>(`:scope > [data-glass-accordion-clip] > [data-glass-accordion-${name}]`)

  const write = (host: HTMLElement, pill: Pill) => {
    host.style.width = pill.moving ? px(pill.width.x) : ''
    host.style.height = pill.moving ? px(pill.height.x) : ''
  }

  const frames = onFrames((dt) => {
    const hosts = all(PILLS)
    const own = new Set<HTMLElement>()
    let moving = false
    for (const host of hosts) {
      const pill = pills.get(host)
      if (!pill?.moving) continue
      const wide = walk(pill.width, dt)
      const tall = walk(pill.height, dt)
      pill.moving = wide || tall
      write(host, pill)
      own.add(host)
      moving ||= pill.moving
    }
    follow(hosts, own, placed)
    return moving
  })

  const aim = (still: boolean) => {
    const hosts = all(TILES)
    const entries = hosts.map((host) => ({ value: host.getAttribute('data-glass-accordion-item') ?? '', disabled: host.hasAttribute('data-disabled') })).filter((entry) => entry.value)
    const key = JSON.stringify(entries)
    if (key !== reported) {
      reported = key
      report(entries)
    }
    const own = new Set<HTMLElement>()
    let opened: HTMLElement | null = null
    let closed: HTMLElement | null = null
    let moving = false
    for (const host of hosts) {
      const open = host.hasAttribute('data-open')
      const pill = pills.get(host)
      if (!pill) {
        pills.set(host, { open, width: tween(), height: tween(), moving: false })
        continue
      }
      if (open === pill.open) continue
      pill.open = open
      if (open) opened = host
      else closed = host
      if (open) lightGlass(host)
      const heading = part(host, 'heading')
      const card = part(host, 'panel')
      const leaving = open ? heading : card
      const arriving = open ? card : heading
      const grows = !!arriving && !still && !reduced.matches
      if (arriving && grows) {
        const was = leaving ?? arriving
        const from = pill.moving ? { width: pill.width.x, height: pill.height.x } : { width: was.offsetWidth, height: was.offsetHeight }
        const time = quick() ? MORPH_QUICK : MORPH
        head(pill.width, from.width, arriving.offsetWidth, time)
        head(pill.height, from.height, arriving.offsetHeight, time)
      }
      pill.moving = grows
      write(host, pill)
      own.add(host)
      moving ||= pill.moving
    }
    follow(all(PILLS), own, placed)
    if (moving) frames.run()
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !root.contains(active)) return
    const onLabel = !!active.closest('[data-glass-accordion-heading]')
    if (opened && onLabel) part(opened, 'panel')?.focus({ preventScroll: true })
    else if (closed && !onLabel && !hosts.some((host) => host.hasAttribute('data-open'))) part(closed, 'heading')?.querySelector('button')?.focus({ preventScroll: true })
  }

  aim(true)
  const marked = (node: Node) => node instanceof HTMLElement && (node.matches('[data-glass-accordion-item],[data-glass-accordion-panel]') || !!node.querySelector(TILES))
  const observer = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'attributes' || [...record.addedNodes, ...record.removedNodes].some(marked))) aim(false)
  })
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-open', 'data-disabled'] })
  return () => {
    observer.disconnect()
    frames.stop()
  }
}

type Spring = { x: number; v: number; to: number }
type Tile = {
  height: Spring
  settled: boolean
  open: boolean
  marginTop: Spring
  marginBottom: Spring
  top: Spring
  bottom: Spring
}

const spring = (x: number): Spring => ({ x, v: 0, to: x })

function step(s: Spring, stiffness: number, damping: number, dt: number) {
  if (s.x === s.to && s.v === 0) return false
  const slices = Math.max(1, Math.ceil(dt / 0.00025))
  const h = dt / slices
  for (let i = 0; i < slices; i++) {
    s.v += (-stiffness * (s.x - s.to) - damping * s.v) * h
    s.x += s.v * h
  }
  if (Math.abs(s.x - s.to) < 0.05 && Math.abs(s.v) < 0.5) {
    s.x = s.to
    s.v = 0
    return false
  }
  return true
}

function bindTiles(root: HTMLElement, feel: () => { k: number; c: number }) {
  const tiles = new WeakMap<HTMLElement, Tile>()
  const placed = new WeakMap<HTMLElement, string>()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

  const hostsOf = () => ([...root.children] as HTMLElement[]).filter((el) => el.hasAttribute('data-glass-accordion-item'))
  const panelOf = (host: HTMLElement) => ([...host.children] as HTMLElement[]).find((el) => el.hasAttribute('data-glass-accordion-panel'))

  const write = (host: HTMLElement, tile: Tile) => {
    const style = host.style
    const edges = tile.marginTop.x !== tile.marginTop.to || tile.marginBottom.x !== tile.marginBottom.to || tile.top.x !== tile.top.to || tile.bottom.x !== tile.bottom.to
    if (edges) {
      const top = px(Math.max(0, tile.top.x))
      const bottom = px(Math.max(0, tile.bottom.x))
      style.marginTop = px(tile.marginTop.x)
      style.marginBottom = px(tile.marginBottom.x)
      style.borderTopLeftRadius = style.borderTopRightRadius = top
      style.borderBottomLeftRadius = style.borderBottomRightRadius = bottom
    } else {
      style.marginTop = style.marginBottom = style.borderTopLeftRadius = style.borderTopRightRadius = style.borderBottomLeftRadius = style.borderBottomRightRadius = ''
    }
    const panel = panelOf(host)
    if (panel) {
      panel.style.height = tile.settled ? '' : px(Math.max(0, tile.height.x))
      panel.style.marginBottom = tile.settled || tile.height.x >= 0 ? '' : px(tile.height.x)
    }
  }

  const frames = onFrames((dt) => {
    const { k, c } = feel()
    const hosts = hostsOf()
    const own = new Set<HTMLElement>()
    let moving = false
    for (const host of hosts) {
      const tile = tiles.get(host)
      if (!tile) continue
      const springs = [tile.height, tile.marginTop, tile.marginBottom, tile.top, tile.bottom]
      const was = springs.map((s) => s.x)
      const height = step(tile.height, k, c, dt)
      const edges = [tile.marginTop, tile.marginBottom, tile.top, tile.bottom].map((s) => step(s, k, c, dt)).some(Boolean)
      const settles = !height && tile.height.to > 0 && !tile.settled
      if (settles) tile.settled = true
      write(host, tile)
      if (settles || springs.some((s, i) => s.x !== was[i])) own.add(host)
      moving ||= height || edges
    }
    follow(hosts, own, placed)
    return moving
  })

  const aim = (still: boolean) => {
    const hosts = hostsOf()
    const open = hosts.map((host) => host.hasAttribute('data-open'))
    const own = new Set<HTMLElement>()
    let moving = false
    hosts.forEach((host, i) => {
      const above = i > 0 && open[i - 1]
      const below = i < hosts.length - 1 && open[i + 1]
      const rest = {
        marginTop: open[i] ? GAP : i === 0 || above ? 0 : -1,
        marginBottom: open[i] ? GAP : 0,
        top: open[i] || i === 0 || above ? CORNER : 0,
        bottom: open[i] || i === hosts.length - 1 || below ? CORNER : 0,
      }
      const panel = panelOf(host)
      let tile = tiles.get(host)
      if (!tile) {
        tile = { height: spring(0), settled: open[i], open: open[i], marginTop: spring(rest.marginTop), marginBottom: spring(rest.marginBottom), top: spring(rest.top), bottom: spring(rest.bottom) }
        tiles.set(host, tile)
        return
      }
      if (open[i] && !tile.open && !still && !reduced.matches) lightGlass(host)
      tile.open = open[i]
      tile.marginTop.to = rest.marginTop
      tile.marginBottom.to = rest.marginBottom
      tile.top.to = rest.top
      tile.bottom.to = rest.bottom
      if (open[i]) {
        if (!tile.settled) tile.height.to = (panel?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
      } else {
        if (tile.settled) {
          tile.height.x = panel?.offsetHeight ?? 0
          tile.height.v = 0
          tile.settled = false
        }
        tile.height.to = 0
      }
      const springs = [tile.height, tile.marginTop, tile.marginBottom, tile.top, tile.bottom]
      const jumps = still || reduced.matches
      if (jumps) {
        for (const s of springs) {
          s.x = s.to
          s.v = 0
        }
        if (open[i]) tile.settled = true
      }
      const turned = springs.some((s) => s.x !== s.to || s.v !== 0)
      write(host, tile)
      if (turned || jumps) own.add(host)
      moving ||= turned
    })
    follow(hosts, own, placed)
    if (moving) frames.run()
  }

  aim(true)
  const observer = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'attributes' || [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof HTMLElement && (node.hasAttribute('data-glass-accordion-item') || node.hasAttribute('data-glass-accordion-panel'))))) aim(false)
  })
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-open'] })
  return () => {
    observer.disconnect()
    frames.stop()
  }
}

export function GlassAccordion({ children, className = '', variant = 'pills', bounce = true, tint = TINT, blur = BLUR, optics, tempo, controller: given, onKeyDown, ...options }: GlassAccordionProps) {
  const root = useRef<HTMLDivElement>(null)
  const quick = useGlassTempo(tempo) === 'quick'
  const feel = useRef({ k: STIFFNESS, c: DAMPING.bounce })
  feel.current = quick ? { k: TILES_QUICK.stiffness, c: bounce ? TILES_QUICK.bounce : TILES_QUICK.flat } : { k: STIFFNESS, c: bounce ? DAMPING.bounce : DAMPING.flat }
  const quickNow = useRef(quick)
  quickNow.current = quick
  const [entries, setEntries] = useState<Entry[]>([])
  useEffect(() => {
    if (!root.current) return
    return variant === 'tiles' ? bindTiles(root.current, () => feel.current) : bindPills(root.current, setEntries, () => quickNow.current)
  }, [variant])
  const own = useMemo(() => createAccordionController(), [])
  const controller = given ?? own
  const glass = useMemo<Glass>(
    () => ({
      variant,
      quick,
      tint,
      blur,
      optics: {
        ...OPTICS,
        ...optics,
        dark: { ...DARK, tint, ...(optics?.borderColor ? { borderColor: optics.borderColor } : null), ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null), ...optics?.dark },
      },
      look: { '--glass-accordion-tint': `${Math.min(1, Math.max(0, tint)) * 100}%`, '--glass-accordion-blur': `${Math.max(0, blur)}px` } as CSSProperties,
    }),
    [variant, quick, tint, blur, optics],
  )
  if (variant === 'tiles')
    return (
      <GlassContext.Provider value={glass}>
        <Accordion ref={root} className={`flex w-full flex-col ${className}`} controller={given} onKeyDown={onKeyDown} {...options}>
          {children}
        </Accordion>
      </GlassContext.Provider>
    )
  const next = (open: string[], offset: -1 | 1) => {
    let i = entries.findIndex((entry) => open.includes(entry.value))
    if (i === -1) return undefined
    do {
      i += offset
    } while (entries[i]?.disabled)
    return entries[i]
  }
  return (
    <GlassContext.Provider value={glass}>
      <Accordion
        ref={root}
        data-glass-accordion=""
        className={`@container relative isolate w-full ${className}`}
        controller={controller}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          onKeyDown?.(event)
          if (event.key !== 'Escape' || event.defaultPrevented || !controller.getValue().length) return
          if (controller.closeAll()) event.preventDefault()
        }}
        {...options}
      >
        {(state: { value: string[] }) => (
          <StepsContext.Provider value={{ open: state.value.length > 0, next: (offset) => next(state.value, offset),
            step: (offset) => {
              const to = next(controller.getValue(), offset)
              if (to) controller.setValue([to.value])
            },
            close: () => void controller.closeAll() }}>
            {children}
          </StepsContext.Provider>
        )}
      </Accordion>
    </GlassContext.Provider>
  )
}

export function GlassAccordionList({ children, className = '', ...rest }: GlassAccordionListProps) {
  return (
    <div role="list" className={`flex flex-col items-start gap-3 ${className}`} {...rest}>
      {children}
    </div>
  )
}

export function GlassAccordionItem({ children, className = '', style, value, ...rest }: GlassAccordionItemProps) {
  const glass = useContext(GlassContext)
  if (glass?.variant === 'tiles')
    return (
      <AccordionItem data-glass-host="" data-glass-accordion-item="" className={`${TILE} ${FALLBACK} ${className}`} style={{ ...glass?.look, ...(style as CSSProperties) }} value={value} {...rest}>
        <GlassLayer material="clear" tint={glass?.tint ?? TINT} blur={glass?.blur ?? BLUR} swell={false} slack={SLACK} except={TILES} optics={glass?.optics ?? OPTICS} />
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[0_1px_2px_rgb(0_0_0/0.05)]" style={{ zIndex: -2 }} />
        {children}
      </AccordionItem>
    )
  return (
    <AccordionItem role="listitem" data-glass-host="" data-glass-accordion-item={value ?? ''} className={`${PILL} ${FROST} ${className}`} style={{ ...glass?.look, ...(style as CSSProperties) }} value={value} {...rest}>
      <GlassLayer material="clear" tint={glass?.tint ?? TINT} blur={glass?.blur ?? BLUR} swell={false} slack={ROOM} except={PILLS} optics={glass?.optics ?? OPTICS} />
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[0_1px_2px_rgb(0_0_0/0.05)]" style={{ zIndex: -2 }} />
      <div data-glass-accordion-clip="" className="relative size-full overflow-hidden rounded-[inherit]">
        {children}
      </div>
    </AccordionItem>
  )
}

export function GlassAccordionTrigger({ children, className = '', ...rest }: GlassAccordionTriggerProps) {
  const glass = useContext(GlassContext)
  if (glass?.variant === 'tiles')
    return (
      <AccordionHeader className="flex">
        <AccordionTrigger
          className={`group/trigger flex flex-1 cursor-pointer items-start justify-between gap-4 rounded-lg py-2.5 text-left text-base font-semibold outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] data-[disabled]:cursor-not-allowed data-[disabled]:no-underline data-[disabled]:opacity-40 ${className}`}
          {...rest}
        >
          {children}
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none mt-1 size-4 shrink-0 opacity-60 transition-transform duration-200 group-aria-expanded/trigger:rotate-180 motion-reduce:transition-none"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </AccordionTrigger>
      </AccordionHeader>
    )
  return (
    <AccordionHeader data-glass-accordion-heading="" className={HEADING}>
      <AccordionTrigger className={`${glass?.quick ? LABEL_QUICK : LABEL} ${className}`} {...rest}>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none size-7 shrink-0">
          <circle cx="12" cy="12" r="10" />
          <path d="M8 12h8M12 8v8" />
        </svg>
        {children}
      </AccordionTrigger>
    </AccordionHeader>
  )
}

export function GlassAccordionContent({ children, className = '', ...rest }: GlassAccordionContentProps) {
  const glass = useContext(GlassContext)
  if (glass?.variant === 'tiles')
    return (
      <AccordionPanel data-glass-accordion-panel="" className={`group/panel overflow-hidden transition-[visibility] ${glass.quick ? 'duration-400' : 'duration-700'} data-[closed]:not-[[hidden=until-found]]:invisible motion-reduce:transition-none`} {...rest}>
        <div className={`pb-2.5 text-base leading-relaxed text-current/70 ${ANSWER} ${className}`}>{children}</div>
      </AccordionPanel>
    )
  return (
    <AccordionPanel data-glass-accordion-panel="" tabIndex={-1} className={glass?.quick ? CARD_QUICK : CARD} {...rest}>
      <div className={`${glass?.quick ? CONTENT_QUICK : CONTENT} ${className}`}>{children}</div>
    </AccordionPanel>
  )
}

function Control({ children, className = '', shown, disabled, ...rest }: GlassAccordionControlProps & { shown: boolean; disabled?: boolean }) {
  return (
    <span data-shown={shown ? '' : undefined} className={`${CONTROL} ${className}`}>
      <GlassButton
        data-glass-accordion-control=""
        inert={!shown}
        disabled={disabled}
        focusableWhenDisabled
        pull={false}
        className="size-9! px-0! after:absolute after:-inset-1 [&_svg]:size-5!"
        {...rest}
      >
        {children}
      </GlassButton>
    </span>
  )
}

const icon = (path: string) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none">
    <path d={path} />
  </svg>
)

export function GlassAccordionPrevious({ children, onClick, ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext)
  const to = steps?.next(-1)
  return (
    <Control aria-label="Previous" shown={!!steps?.open} disabled={!to} onClick={(event, details) => (steps?.step(-1), onClick?.(event, details))} {...rest}>
      {children ?? icon('m18 15-6-6-6 6')}
    </Control>
  )
}

export function GlassAccordionNext({ children, onClick, ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext)
  const to = steps?.next(1)
  return (
    <Control aria-label="Next" shown={!!steps?.open} disabled={!to} onClick={(event, details) => (steps?.step(1), onClick?.(event, details))} {...rest}>
      {children ?? icon('m6 9 6 6 6-6')}
    </Control>
  )
}

export function GlassAccordionClose({ children, onClick, ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext)
  return (
    <Control
      aria-label="Close"
      shown={!!steps?.open}
      onClick={(event, details) => {
        event.currentTarget.focus({ preventScroll: true })
        steps?.close()
        onClick?.(event, details)
      }}
      {...rest}
    >
      {children ?? icon('M18 6 6 18M6 6l12 12')}
    </Control>
  )
}

export default GlassAccordion
