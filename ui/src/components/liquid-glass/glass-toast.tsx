'use client'

import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast as pageToaster, type ToastData, type ToastItem, type ToastRegionProps } from '@ui-sdk/react/toast'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type FocusEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { getGlassEngine } from './engine'
import { GlassButton } from './glass-button'
import { GATHER, canGather, gatherPage } from './glass-gather'
import { GLASS_REVEAL, GlassLayer, GlassReveal, type GlassOptics } from './glass-layer'

export { createToaster, toast } from '@ui-sdk/react/toast'
export type { ToastData as GlassToastData } from '@ui-sdk/react/toast'

export type GlassToasterProps = {
  children?: (toast: ToastData<ReactNode>, item: ToastItem<ReactNode>) => ReactNode
  gather?: boolean
  offset?: number
  title?: ReactNode
  labels?: { less?: string; clear?: string }
  tint?: number
  blur?: number
  optics?: GlassOptics
  className?: string
} & Pick<ToastRegionProps, 'toaster' | 'side' | 'align' | 'maxVisible' | 'expanded' | 'shortcut' | 'pendingAnnouncement' | 'container' | 'aria-label'>

export type GlassToastProps = {
  children?: ReactNode
  icon?: ReactNode
  className?: string
} & Omit<ComponentProps<typeof Toast>, 'children' | 'className' | 'render' | 'style'>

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
const SLACK = { x: 96, y: 240, fixedWidth: true }
const GAP = 10
const ROW = 44
const HEAD = ROW + 10
export const HAZE = { x: 40, top: 50, bottom: 40, rampX: 143, rampTop: 120, rampBottom: 0, layers: 4, peak: 2 }
function hazeLayers(blur: number, cut: { left: number; right: number }) {
  const n = Math.max(1, Math.round(HAZE.layers))
  const squares = (n * (n + 1) * (2 * n + 1)) / 6
  const most = Math.max(0, blur * HAZE.peak)
  return Array.from({ length: n }, (_, i) => {
    const at = (length: number, step: number, less = 0) => `${((Math.max(0, length) * step) / n - less).toFixed(1)}px`
    const across = `linear-gradient(to right, transparent ${at(HAZE.rampX, i, cut.left)}, #000 ${at(HAZE.rampX, i + 1, cut.left)}, #000 calc(100% - ${at(HAZE.rampX, i + 1, cut.right)}), transparent calc(100% - ${at(HAZE.rampX, i, cut.right)}))`
    const down = `linear-gradient(to bottom, transparent ${at(HAZE.rampTop, i)}, #000 ${at(HAZE.rampTop, i + 1)}, #000 calc(100% - ${at(HAZE.rampBottom, i + 1)}), transparent calc(100% - ${at(HAZE.rampBottom, i)}))`
    return { blur: `blur(${((most * (i + 1)) / Math.sqrt(squares)).toFixed(2)}px)`, mask: `${across}, ${down}` }
  })
}
export const ARRIVE = { wait: 0.5, from: 0.8, mass: 1, stiffness: 256, damping: 19.2, haze: 40 }
export const LEAVE = { time: 0.15, blur: 10, scale: 1.03 }
const LEAD = 48

function springEasing({ mass, stiffness, damping }: { mass: number; stiffness: number; damping: number }) {
  const omega = Math.sqrt(Math.max(1, stiffness) / Math.max(0.05, mass))
  const zeta = Math.max(0.05, damping / (2 * Math.sqrt(Math.max(1, stiffness) * Math.max(0.05, mass))))
  const time = Math.min(3, Math.max(0.15, Math.log(500) / (Math.min(zeta, 1) * omega)))
  const at = (t: number) => {
    if (zeta < 1) {
      const wd = omega * Math.sqrt(1 - zeta * zeta)
      return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t))
    }
    return 1 - Math.exp(-omega * t) * (1 + omega * t)
  }
  const steps = 24
  const points = Array.from({ length: steps + 1 }, (_, i) => (i === steps ? 1 : Number(at((time * i) / steps).toFixed(3))))
  return { time, easing: `linear(${points.join(',')})` }
}

const FALLBACK =
  'border border-black/8 bg-white/(--glass-toast-tint) text-neutral-900 backdrop-blur-(--glass-toast-blur) backdrop-saturate-150 dark:border-white/8 dark:bg-black/(--glass-toast-tint) dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
const PLACE =
  'absolute inset-x-0 origin-bottom z-[calc(100-var(--glass-toast-index,var(--toast-index)))] h-[calc(var(--glass-toast-open)*var(--toast-height)+(1-var(--glass-toast-open))*var(--toast-front-height))] data-[front]:h-(--toast-height) [translate:var(--toast-swipe-x,0px)_calc(var(--y)+var(--toast-swipe-y,0px))] [scale:calc(1-(1-var(--glass-toast-open))*var(--glass-toast-index,var(--toast-index))*0.05)]'
const FROM_TOP =
  'top-0 [--y:calc(var(--glass-toast-open)*(var(--glass-toast-offset,var(--toast-offset))+var(--glass-toast-index,var(--toast-index))*var(--glass-toast-gap)+var(--glass-toast-head))+(1-var(--glass-toast-open))*var(--glass-toast-index,var(--toast-index))*10px)]'
const FROM_BOTTOM =
  'bottom-0 [--glass-toast-after:max(0,var(--glass-toast-count,var(--toast-count))-1-var(--glass-toast-index,var(--toast-index)))] [--y:calc(-1*(var(--glass-toast-open)*(var(--glass-toast-stack,var(--toast-stack-height))-var(--glass-toast-offset,var(--toast-offset))-var(--toast-height,0px)+var(--glass-toast-after)*var(--glass-toast-gap))+(1-var(--glass-toast-open))*var(--glass-toast-after)*10px))]'
const MOTION =
  '[transition:translate_.45s_cubic-bezier(.22,1,.36,1),scale_.45s_cubic-bezier(.22,1,.36,1),height_.45s_cubic-bezier(.22,1,.36,1),opacity_.25s_ease-out] data-[arriving]:[transition:opacity_.2s_ease-out_var(--glass-toast-wait),scale_var(--glass-toast-time,.6s)_var(--glass-toast-spring,linear(0,0.094,0.303,0.54,0.752,0.914,1.02,1.076,1.094,1.089,1.07,1.048,1.027,1.011,1,0.993,0.991,0.991,0.993,0.995,1))_var(--glass-toast-wait),translate_.45s_cubic-bezier(.22,1,.36,1),height_.45s_cubic-bezier(.22,1,.36,1)] data-[starting-style]:opacity-0 data-[starting-style]:[transition:none] data-[starting-style]:data-[front]:[scale:var(--glass-toast-from,0.8)] data-[ending-style]:opacity-0 motion-safe:data-[ending-style]:[scale:calc((1-(1-var(--glass-toast-open))*var(--glass-toast-index,var(--toast-index))*0.05)*var(--glass-toast-leave-scale,1.03))] data-[ending-style]:[transition:opacity_var(--glass-toast-leave,.15s)_ease-out,scale_var(--glass-toast-leave,.15s)_ease-out,translate_.3s_cubic-bezier(.32,.72,0,1)] data-[ending-style]:data-[swipe-direction=left]:[translate:-110%_var(--y)] data-[ending-style]:data-[swipe-direction=right]:[translate:110%_var(--y)] data-[ending-style]:data-[swipe-direction=up]:[translate:0_calc(var(--y)-100%)] data-[ending-style]:data-[swipe-direction=down]:[translate:0_calc(var(--y)+100%)] data-[swiping]:[transition:none] motion-reduce:[transition-property:opacity]! motion-reduce:[transition-delay:0s]!'
const BUTTON =
  'inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap outline-none transition-[background-color,scale,opacity] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.97] motion-reduce:active:scale-100 data-[pending]:opacity-60'

type Glass = { tint: number; blur: number; optics: GlassOptics; side: 'top' | 'bottom'; gather: boolean; moved: (host: HTMLElement | null) => void; seen: (region: HTMLElement) => void }
const GlassContext = createContext<Glass | null>(null)

function useFollow() {
  const hosts = useRef(new Set<HTMLElement>())
  const placed = useRef(new WeakMap<HTMLElement, string>())
  const state = useRef({ running: false, still: 0, release: null as (() => void) | null })
  useEffect(() => () => state.current.release?.(), [])
  return (host: HTMLElement | null) => {
    if (host) hosts.current.add(host)
    const s = state.current
    s.still = 0
    if (s.running) return
    const engine = getGlassEngine()
    if (!engine) return
    s.running = true
    s.release = engine.drive((dt) => {
      let moved = false
      for (const el of hosts.current) {
        if (!el.isConnected) {
          hosts.current.delete(el)
          continue
        }
        const box = el.getBoundingClientRect()
        const at = `${box.left.toFixed(2)}|${box.top.toFixed(2)}|${box.width.toFixed(2)}|${box.height.toFixed(2)}`
        if (at === placed.current.get(el)) continue
        placed.current.set(el, at)
        el.dispatchEvent(new Event('glass-measure'))
        moved = true
      }
      s.still = moved ? 0 : s.still + dt
      s.running = s.still < 0.25
      return s.running
    })
  }
}

type Stand = { toaster: typeof pageToaster; place: string }
const stands = new Set<Stand>()
function useOneStand(toaster: typeof pageToaster, place: string) {
  useEffect(() => {
    const stand: Stand = { toaster, place }
    stands.add(stand)
    let seen = new Set(toaster.toasts().map((item) => item.id))
    const stop = toaster.subscribe(() => {
      const ids = toaster.toasts().map((item) => item.id)
      const arrived = ids.some((id) => !seen.has(id))
      seen = new Set(ids)
      if (!arrived) return
      for (const other of stands) {
        if (other.place !== place && other.toaster !== toaster && other.toaster.toasts().length) other.toaster.dismiss()
      }
    })
    return () => {
      stop()
      stands.delete(stand)
    }
  }, [toaster, place])
}

export function GlassToaster({ children, gather = true, offset = 16, title, labels, tint = TINT, blur = BLUR, optics, className = '', side = 'top', align = 'end', expanded = false, toaster, ...rest }: GlassToasterProps) {
  const moved = useFollow()
  useOneStand(toaster ?? pageToaster, `${side} ${align}`)
  const [listed, setListed] = useState(false)
  const [region, setRegion] = useState<HTMLElement | null>(null)
  const [count, setCount] = useState(0)
  const [staying, setStaying] = useState(0)
  const open = expanded || (listed && count > 1)
  const held = useRef({ stack: 0, count: 1 })
  useEffect(() => {
    const list = region?.querySelector('[data-slot="toast-list"]')
    if (!region || !list) return
    const read = () => {
      const stay = list.querySelectorAll(':scope > :not([data-ending-style])').length
      setCount(list.children.length)
      setStaying(stay)
      const stack = parseFloat(region.style.getPropertyValue('--toast-stack-height'))
      if (stay > 1 && stack > 0 && Number(region.style.getPropertyValue('--toast-count')) === stay) held.current = { stack, count: stay }
    }
    read()
    const watch = new MutationObserver(read)
    watch.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ending-style'] })
    watch.observe(region, { attributes: true, attributeFilter: ['style'] })
    return () => watch.disconnect()
  }, [region])
  useEffect(() => {
    if (count < 2) setListed(false)
  }, [count])
  const [kept, setKept] = useState(false)
  useEffect(() => {
    if (count > 1) return setKept(true)
    const timer = window.setTimeout(() => setKept(false), 320)
    return () => clearTimeout(timer)
  }, [count])
  const glass = useMemo<Glass>(
    () => ({
      tint,
      blur,
      side,
      gather,
      moved,
      seen: setRegion,
      optics: { ...OPTICS, ...optics, dark: { ...DARK, ...(optics?.borderColor ? { borderColor: optics.borderColor } : null), ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null), ...optics?.dark } },
    }),
    [tint, blur, side, gather, optics],
  )
  const down = useRef({ x: 0, y: 0 })
  const press = (event: MouseEvent<HTMLElement>) => {
    if (open || count < 2) return
    if ((event.target as Element).closest('button, a, input, textarea, select')) return
    if (Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) > 6) return
    setListed(true)
  }
  const focus = (event: FocusEvent<HTMLElement>) => {
    if (!open && count > 1 && event.target.matches(':focus-visible')) setListed(true)
  }
  const head = open && count > 1
  const headed = head && staying > 1
  const lift =
    side === 'bottom'
      ? headed
        ? `calc(-1 * (var(--toast-stack-height, 0px) + (var(--toast-count, 1) - 1) * ${GAP}px + ${HEAD - ROW}px))`
        : `${-(held.current.stack + (held.current.count - 1) * GAP + HEAD - ROW)}px`
      : undefined
  const edge = `${Math.max(0, offset)}px`
  const place: Record<string, string | number> = {
    inset: 'auto',
    [side]: side === 'top' ? `calc(env(safe-area-inset-top, 0px) + ${edge})` : `calc(var(--keyboard-inset, 0px) + env(safe-area-inset-bottom, 0px) + ${edge})`,
    ...(align === 'center' ? { left: '50%', translate: '-50% 0' } : align === 'start' ? { insetInlineStart: `calc(env(safe-area-inset-left, 0px) + ${edge})` } : { insetInlineEnd: `calc(env(safe-area-inset-right, 0px) + ${edge})` }),
    '--glass-toast-gap': `${GAP}px`,
    '--glass-toast-open': open ? 1 : 0,
    '--glass-toast-head': head ? `${HEAD}px` : '0px',
    '--glass-toast-behind': open ? 'visible' : 'hidden',
    '--glass-toast-tint': `${Math.min(1, Math.max(0, tint)) * 100}%`,
    '--glass-toast-blur': `${Math.max(0, blur)}px`,
  }
  return (
    <GlassContext.Provider value={glass}>
      <ToastRegion
        data-glass-skip=""
        data-listed={open ? '' : undefined}
        toaster={toaster}
        side={side}
        align={align}
        expanded={open}
        style={place as CSSProperties}
        onPointerDown={(event: ReactPointerEvent<HTMLElement>) => (down.current = { x: event.clientX, y: event.clientY })}
        onClick={press}
        onFocus={focus}
        className={`group/toaster m-0 h-(--toast-front-height) [contain:layout] [-webkit-tap-highlight-color:transparent] [interpolate-size:numeric-only] w-[min(22.5rem,calc(100vw-2rem))] overflow-visible border-0 bg-transparent p-0 text-inherit data-[listed]:h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*var(--glass-toast-gap)+var(--glass-toast-head))] ${className}`}
        {...rest}
      >
        {children ??
          ((item) => (
            <GlassToast>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
                <GlassToastTitle />
                <GlassToastDescription />
              </div>
              {item.cancel && <GlassToastClose action={item.cancel.onCancel}>{item.cancel.label}</GlassToastClose>}
              <GlassToastAction />
            </GlassToast>
          ))}
      </ToastRegion>
      {region &&
        (count > 1 || kept) &&
        createPortal(
          <ToastHead
            shown={headed}
            side={side}
            lift={lift}
            title={title}
            less={expanded ? undefined : (labels?.less ?? 'Show less')}
            clear={labels?.clear ?? 'Clear'}
            moved={moved}
            onLess={() => setListed(false)}
            onClear={() => (toaster ?? pageToaster).dismiss()}
          />,
          region,
        )}
    </GlassContext.Provider>
  )
}

const Reaching = createContext(false)
function Face({ word, at, children }: { word: string; at: 'rest' | 'reach'; children: ReactNode }) {
  return (
    <GlassReveal word={word} shown={useContext(Reaching) === (at === 'reach')}>
      {children}
    </GlassReveal>
  )
}

function ToastHead({ shown, side, lift, title, less, clear, moved, onLess, onClear }: { shown: boolean; side: 'top' | 'bottom'; lift?: string; title: ReactNode; less?: string; clear: string; moved: (host: HTMLElement | null) => void; onLess: () => void; onClear: () => void }) {
  const row = useRef<HTMLDivElement>(null)
  const glass = useContext(GlassContext)
  const blur = glass?.blur ?? BLUR
  const reach = Math.max(0, HAZE.x)
  const [cut, setCut] = useState({ left: 0, right: 0 })
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const measure = () => {
      const box = el.getBoundingClientRect()
      const left = Math.max(0, Math.ceil(reach - box.left))
      const right = Math.max(0, Math.ceil(reach - (document.documentElement.clientWidth - box.right)))
      setCut((was) => (was.left === left && was.right === right ? was : { left, right }))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [reach])
  const haze = hazeLayers(blur, cut)
  const [clearing, setClearing] = useState(false)
  useEffect(() => {
    const el = row.current
    if (!el) return
    const follow = () => el.querySelectorAll<HTMLElement>('[data-glass-host]').forEach(moved)
    follow()
    el.addEventListener('transitionrun', follow)
    return () => el.removeEventListener('transitionrun', follow)
  }, [moved])
  useEffect(() => {
    if (!shown) setClearing(false)
  }, [shown])
  const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, className: 'pointer-events-none size-3' } as const
  const pill = `gap-0! transition-[padding] ${GLASS_REVEAL}`
  const fade = `transition-opacity duration-300 ease-out ${shown ? 'opacity-100' : 'opacity-0'}`
  return (
    <div
      ref={row}
      inert={!shown}
      className={`absolute inset-x-0 h-11 transition-[translate] duration-300 ease-out motion-reduce:transition-none ${side === 'top' ? 'top-0' : 'bottom-0'} ${shown ? '' : `pointer-events-none ${lift ? '' : 'translate-y-2'}`}`}
      style={lift ? { translate: `0 calc(${lift} + ${shown ? 0 : 8}px)` } : undefined}
    >
      <span aria-hidden className="pointer-events-none absolute" style={{ top: -HAZE.top, bottom: -HAZE.bottom, left: cut.left - reach, right: cut.right - reach }}>
        {haze.map((layer, i) => (
          <span key={i} className={`absolute inset-0 ${fade}`} style={{ backdropFilter: layer.blur, WebkitBackdropFilter: layer.blur, maskImage: layer.mask, WebkitMaskImage: layer.mask, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }} />
        ))}
      </span>
      <div className={`relative flex h-full items-center gap-2 pr-1.5 pl-4 group-has-[[data-glass-toast][data-glass-tone=dark]]/toaster:text-white group-has-[[data-glass-toast][data-glass-tone=light]]/toaster:text-neutral-900 ${fade}`}>
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</span>
        <Reaching.Provider value={clearing}>
          {less !== undefined && (
            <GlassButton size="sm" tint={1} pull={false} aria-label={less} onClick={onLess} className={`${pill} ${clearing ? 'px-2.5!' : 'px-3.5!'}`}>
              <Face word={less} at="rest">
                <svg {...icon}>
                  <path d={side === 'top' ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
                </svg>
              </Face>
            </GlassButton>
          )}
          <GlassButton
            size="sm"
            tint={1}
            pull={false}
            aria-label={clear}
            onClick={onClear}
            onPointerEnter={() => setClearing(true)}
            onPointerLeave={() => setClearing(false)}
            onFocus={(event: FocusEvent<HTMLElement>) => event.target.matches(':focus-visible') && setClearing(true)}
            onBlur={() => setClearing(false)}
            className={`${pill} ${clearing ? 'px-3.5!' : 'px-2.5!'}`}
          >
            <Face word={clear} at="reach">
              <svg {...icon}>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Face>
          </GlassButton>
        </Reaching.Provider>
      </div>
    </div>
  )
}

export function GlassToast({ children, icon, className = '', ...rest }: GlassToastProps) {
  const glass = useContext(GlassContext)
  if (!glass) throw new Error('GlassToast must be used inside <GlassToaster>.')
  const inner = useRef<HTMLDivElement>(null)
  const [arriving, setArriving] = useState(true)
  const { side, gather, moved, seen } = glass

  useEffect(() => {
    const host = inner.current?.parentElement
    if (!host) return
    moved(host)
    const follow = () => moved(host)
    const drag = (event: PointerEvent) => event.buttons && moved(host)
    host.addEventListener('transitionrun', follow)
    host.addEventListener('pointerdown', follow)
    host.addEventListener('pointermove', drag)
    const region = host.closest<HTMLElement>('[data-slot="toast-region"]')
    let stood = { index: '', offset: '', count: '', stack: '' }
    let frame = 0
    const remember = () => {
      frame = 0
      if (host.hasAttribute('data-ending-style')) return
      stood = { index: host.style.getPropertyValue('--toast-index'), offset: host.style.getPropertyValue('--toast-offset'), count: region?.style.getPropertyValue('--toast-count') ?? '', stack: region?.style.getPropertyValue('--toast-stack-height') ?? '' }
    }
    const watch = new MutationObserver(() => {
      if (!host.hasAttribute('data-ending-style')) return void (frame ||= requestAnimationFrame(remember))
      if (!stood.index || host.style.getPropertyValue('--glass-toast-index')) return
      host.style.setProperty('--glass-toast-index', stood.index)
      host.style.setProperty('--glass-toast-offset', stood.offset || '0px')
      if (stood.count) host.style.setProperty('--glass-toast-count', stood.count)
      if (stood.stack) host.style.setProperty('--glass-toast-stack', stood.stack)
    })
    watch.observe(host, { attributes: true, attributeFilter: ['style', 'data-ending-style'] })
    if (region) watch.observe(region, { attributes: true, attributeFilter: ['style'] })
    remember()
    if (region) seen(region)
    const met = gather && !!region && host.hasAttribute('data-front') && !host.hasAttribute('data-ending-style') && canGather()
    const begin = window.setTimeout(() => {
      if (!met || !region || !host.isConnected || host.hasAttribute('data-ending-style')) return
      const box = region.getBoundingClientRect()
      const height = host.offsetHeight
      const behind = Math.max(0, (Number(region.style.getPropertyValue('--toast-count')) || 1) - 1)
      const y = side === 'top' ? box.top + height / 2 : region.hasAttribute('data-listed') ? box.top + HEAD + height / 2 : box.bottom - behind * 10 - height / 2
      gatherPage({ x: box.left + box.width / 2, y }, { skip: (el) => el === region, haze: ARRIVE.haze })
    }, LEAD)
    const wait = met ? LEAD + Math.round(GATHER.in * ARRIVE.wait) : 0
    const spring = springEasing(ARRIVE)
    host.style.setProperty('--glass-toast-wait', `${wait}ms`)
    host.style.setProperty('--glass-toast-from', String(ARRIVE.from))
    host.style.setProperty('--glass-toast-time', `${spring.time.toFixed(3)}s`)
    host.style.setProperty('--glass-toast-spring', spring.easing)
    host.style.setProperty('--glass-toast-leave', `${LEAVE.time}s`)
    host.style.setProperty('--glass-toast-leave-blur', `${LEAVE.blur}px`)
    host.style.setProperty('--glass-toast-leave-scale', String(LEAVE.scale))
    const timer = window.setTimeout(() => setArriving(false), wait + spring.time * 1000 + 50)
    return () => {
      clearTimeout(timer)
      clearTimeout(begin)
      cancelAnimationFrame(frame)
      watch.disconnect()
      host.removeEventListener('transitionrun', follow)
      host.removeEventListener('pointerdown', follow)
      host.removeEventListener('pointermove', drag)
    }
  }, [])

  const corners = /(^|\s)!?rounded-/.test(className) ? '' : 'rounded-[22px]'
  return (
    <Toast
      data-glass-host=""
      data-glass-toast=""
      data-arriving={arriving ? '' : undefined}
      className={`group/toast ${side === 'top' ? FROM_TOP : FROM_BOTTOM} ${PLACE} ${MOTION} ${corners} ${FALLBACK} text-sm outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${className}`}
      {...rest}
    >
      <GlassLayer material="clear" tint={glass.tint} blur={glass.blur} swell={false} slack={SLACK} optics={glass.optics} />
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[0_10px_30px_rgb(0_0_0/0.1)]" style={{ zIndex: -2 }} />
      <div
        ref={inner}
        className="flex h-full items-center gap-3 overflow-hidden rounded-[inherit] py-3 pr-3 pl-4 transition-opacity duration-200 group-[:not([data-front])]/toast:opacity-(--glass-toast-open) group-[:not([data-front])]/toast:[transition-delay:calc((1-var(--glass-toast-open))*300ms)] motion-safe:group-data-[ending-style]/toast:[filter:blur(var(--glass-toast-leave-blur,10px))] motion-safe:group-data-[ending-style]/toast:[transition:filter_var(--glass-toast-leave,.15s)_linear(0.2,0.55,0.8,0.93,1)]"
      >
        <ToastContent icon={icon}>{children}</ToastContent>
      </div>
      <ToastCorner />
    </Toast>
  )
}

function ToastContent({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <>
      {icon === undefined ? <TypeIcon /> : icon}
      {children ?? (
        <>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
            <GlassToastTitle />
            <GlassToastDescription />
          </div>
          <GlassToastAction />
        </>
      )}
    </>
  )
}

export function GlassToastTitle({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof ToastTitle>, 'className' | 'render'>) {
  return <ToastTitle className={`leading-snug font-semibold ${className}`} {...rest} />
}

export function GlassToastDescription({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof ToastDescription>, 'className' | 'render'>) {
  return <ToastDescription className={`leading-snug opacity-70 ${className}`} {...rest} />
}

export function GlassToastAction({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof ToastAction>, 'className' | 'render'>) {
  return <ToastAction data-glass-pick="" className={`${BUTTON} bg-current/10 hover:bg-current/15 ${className}`} {...rest} />
}

export function GlassToastClose({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof ToastClose>, 'className' | 'render'>) {
  return <ToastClose data-glass-pick="" className={`${BUTTON} -mx-1.5 px-2.5 opacity-70 hover:opacity-100 ${className}`} {...rest} />
}

function ToastCorner() {
  return (
    <ToastClose
      aria-label="Close"
      className="absolute -top-1.5 -left-1.5 z-[1] grid size-5.5 cursor-pointer place-items-center rounded-full bg-white text-neutral-600 opacity-0 shadow-[0_0_0_0.5px_rgb(0_0_0/0.12),0_2px_6px_rgb(0_0_0/0.12)] outline-none transition-[opacity,scale] duration-150 group-hover/toast:opacity-100 group-focus-visible/toast:opacity-100 group-has-[:focus-visible]/toast:opacity-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.92] motion-reduce:active:scale-100 group-[:not([data-front])]/toast:[visibility:var(--glass-toast-behind)] group-data-[ending-style]/toast:invisible! group-data-[glass-tone=dark]/toast:bg-neutral-800 group-data-[glass-tone=dark]/toast:text-neutral-300 group-data-[glass-tone=dark]/toast:shadow-[0_0_0_0.5px_rgb(255_255_255/0.2),0_2px_6px_rgb(0_0_0/0.3)] group-data-[glass-tone=dark]/toast:hover:text-white [@media(hover:none)]:opacity-100"
    >
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.75} strokeLinecap="round" className="pointer-events-none size-2.5">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </ToastClose>
  )
}

function TypeIcon() {
  const show = 'hidden size-5 shrink-0'
  const stroke = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
  return (
    <>
      <svg {...stroke} className={`${show} group-data-[type=success]/toast:block`}>
        <circle cx="12" cy="12" r="9" opacity="0.35" />
        <path data-glass-draw="" d="M8 12.5l2.75 2.75L16 9.5" />
      </svg>
      <svg {...stroke} className={`${show} group-data-[type=info]/toast:block`}>
        <circle cx="12" cy="12" r="9" opacity="0.35" />
        <path d="M12 11v5.5M12 7.75v.01" />
      </svg>
      <svg {...stroke} className={`${show} group-data-[type=warning]/toast:block`}>
        <path d="M12 4.5l8.5 14.5h-17z" opacity="0.35" />
        <path d="M12 10.5v3.75M12 16.9v.01" />
      </svg>
      <svg {...stroke} className={`${show} group-data-[type=error]/toast:block`}>
        <circle cx="12" cy="12" r="9" opacity="0.35" />
        <path d="M9 9l6 6M15 9l-6 6" />
      </svg>
      <svg {...stroke} data-glass-spin="" className={`${show} group-data-[type=loading]/toast:block`}>
        <circle cx="12" cy="12" r="9" opacity="0.2" />
        <path d="M21 12a9 9 0 0 0-9-9" />
      </svg>
    </>
  )
}

export default GlassToaster
