'use client'

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, createCommandController } from '@ui-sdk/react/command'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

import { getGlassEngine, stepSpring, type GlassTempo, type Spring } from './engine'
import { GlassLayer, useGlassTempo, type GlassMaterial, type GlassOptics } from './glass-layer'

export type GlassSearchItem = {
  value: string
  label: string
  description?: string
  icon?: ReactNode
  keywords?: string[]
  disabled?: boolean
}

export type GlassSearchLayer = {
  value: string
  label: string
  icon: ReactNode
  items?: GlassSearchItem[]
  search?: (query: string, signal: AbortSignal) => Promise<GlassSearchItem[]>
}

export type GlassSearchProps = {
  layers: GlassSearchLayer[]
  label: string
  placeholder?: string
  onAction?: (item: GlassSearchItem, layer: GlassSearchLayer) => unknown
  onQueryChange?: (query: string) => void
  defaultLayer?: string | null
  onLayerChange?: (layer: string | null) => void
  layersAfter?: number
  arrive?: boolean
  empty?: ReactNode
  limit?: number
  material?: GlassMaterial
  tint?: number
  blur?: number
  optics?: GlassOptics
  tempo?: GlassTempo
  className?: string
}

const HEIGHT = 48
const DROPLETS = 4

export const SEARCH_QUICK = {
  opening: { mass: 1, stiffness: 545, damping: 47 },
  closing: { mass: 1, stiffness: 841, damping: 58 },
  rowMs: 250,
  rowBackMs: 200,
}

export const SEARCH = {
  gap: 8,
  bodyMin: 120,
  opening: { mass: 7, stiffness: 586, damping: 132 },
  closing: { mass: 4, stiffness: 307, damping: 132 },
  meltMs: 91,
  rowMs: 500,
  rowBackMs: 248,
  iconFrom: 0.7,
  iconTo: 0.99,
  iconScale: 0.4,
  iconBlur: 7,
  flowSpeed: 44,
  flowGap: 40,
  arriveMs: 149,
  arriveScale: 1.1,
}

const FLOW_FADE = 'linear-gradient(to right,transparent,#000 14px,#000 calc(100% - 14px),transparent)'
const FLOW_MASK: CSSProperties = { maskImage: FLOW_FADE, WebkitMaskImage: FLOW_FADE }

const ARRIVE_CSS = `
@keyframes glass-search-in{from{opacity:0;scale:var(--glass-search-from,1.1);filter:blur(4px)}}
[data-glass-arrive]{animation:glass-search-in var(--glass-search-ms,149ms) cubic-bezier(.2,.9,.3,1.12)}
@keyframes glass-search-fade{from{opacity:0}}
@media (prefers-reduced-motion:reduce){[data-glass-arrive]{animation:glass-search-fade .15s ease-out}}
`

const OPTICS: GlassOptics = {
  outlineColor: '#000000',
  outlineAlpha: 0.13,
  outlineWidth: 0.85,
  inner: 0.25,
  reflection: 0.25,
  caustic: 0.25,
  rim: 0.75,
  mirror: 0.25,
  saturation: 2,
  shadow: 1.74,
  shadowSoftness: 4.17,
  shadowOffset: 1.82,
  shadowFlush: true,
}

const fallback: Record<GlassMaterial, string> = {
  clear:
    'border border-black/10 bg-white/70 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/70 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
const Lens = () => (
  <svg {...svg} className="size-[18px] shrink-0 opacity-60">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()

function rank(item: GlassSearchItem, typed: string) {
  if (!typed) return 1
  const text = fold(item.label)
  if (text.startsWith(typed)) return 5
  if (text.split(/[\s\-_./]+/).some((word) => word.startsWith(typed))) return 4
  if (text.includes(typed)) return 3
  if (item.keywords?.some((word) => fold(word).includes(typed))) return 2
  return 0
}

type Row = { key: string; item: GlassSearchItem; layer: GlassSearchLayer; score: number }

export function GlassSearch({
  layers,
  label,
  placeholder,
  onAction,
  onQueryChange,
  defaultLayer = null,
  onLayerChange,
  layersAfter = 2000,
  arrive = false,
  empty = 'No results',
  limit = 50,
  material = 'clear',
  tint = 0.74,
  blur = 3.5,
  optics,
  tempo,
  className = '',
}: GlassSearchProps) {
  const { gap: GAP, bodyMin: BODY_MIN, meltMs: MELT_MS } = SEARCH
  const quick = useGlassTempo(tempo) === 'quick'
  const time = quick ? SEARCH_QUICK : SEARCH
  const glass = useMemo<GlassOptics>(() => ({ ...OPTICS, ...optics, dark: { ...OPTICS.dark, ...optics?.dark } }), [optics])
  const [controller] = useState(createCommandController)
  const [query, setQuery] = useState('')
  const revision = useRef(0)
  const [layer, setLayer] = useState<string | null>(defaultLayer)
  const chosen = layers.find((l) => l.value === layer) ?? null
  const active = query !== '' || chosen !== null

  const pick = (next: string | null) => {
    revision.current++
    setLayer(next)
    onLayerChange?.(next)
    controller.focus()
  }
  const type = (next: string) => {
    revision.current++
    setQuery(next)
    onQueryChange?.(next)
  }

  const [remote, setRemote] = useState<Record<string, GlassSearchItem[]>>({})
  const [waiting, setWaiting] = useState(0)
  const layersRef = useRef(layers)
  layersRef.current = layers
  useEffect(() => {
    if (!active) {
      setRemote({})
      return
    }
    const asked = layersRef.current.filter((l) => l.search && (!layer || l.value === layer))
    if (!asked.length) return
    const abort = new AbortController()
    let live = true
    setWaiting(asked.length)
    for (const l of asked) {
      Promise.resolve()
        .then(() => l.search!(query, abort.signal))
        .then(
          (items) => live && setRemote((before) => ({ ...before, [l.value]: items })),
          () => {},
        )
        .finally(() => live && setWaiting((n) => n - 1))
    }
    return () => {
      live = false
      abort.abort()
      setWaiting(0)
    }
  }, [query, layer, active])

  const { rows, answered } = useMemo<{ rows: Row[]; answered: Set<GlassSearchLayer> }>(() => {
    if (!active) return { rows: [], answered: new Set() }
    const typed = fold(query.trim())
    const seen = new Set<string>()
    const found: Row[] = []
    for (const l of layers) {
      if (chosen && l !== chosen) continue
      const own = (l.items ?? []).map((item) => ({ item, score: rank(item, typed) }))
      const sent = (remote[l.value] ?? []).map((item) => ({ item, score: Math.max(1, rank(item, typed)) }))
      for (const { item, score } of [...own, ...sent]) {
        const key = `${l.value}:${item.value}`
        if (score <= 0 || seen.has(key)) continue
        seen.add(key)
        found.push({ key, item, layer: l, score })
      }
    }
    return { rows: found.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit)), answered: new Set(found.map((row) => row.layer)) }
  }, [active, query, layers, chosen, remote, limit])

  const chips = useMemo(() => (chosen ? [] : layers.filter((l) => answered.has(l))), [chosen, layers, answered])
  const top = rows[0]
  const completion = top && query && query.length < 32 && top.item.label.length > query.length && fold(top.item.label.slice(0, query.length)) === fold(query) ? top.item.label.slice(query.length) : ''

  const loading = waiting > 0
  const open = active && (rows.length > 0 || !loading)
  const [was, setWas] = useState(open)
  const [leaving, setLeaving] = useState(false)
  if (was !== open) {
    setWas(open)
    setLeaving(!open)
  }
  const last = useRef({ rows, chips, root: !chosen })
  if (open) last.current = { rows, chips, root: !chosen }
  const shown = open ? { rows, chips, root: !chosen } : last.current

  const body = useRef<HTMLDivElement>(null)
  const [bodyHeight, setBodyHeight] = useState(0)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = body.current
    const host = el?.closest<HTMLElement>('[data-glass-host]')
    if (!el || !host) return
    const ro = new ResizeObserver(() => {
      setBodyHeight(el.offsetHeight)
      setWidth(host.offsetWidth)
    })
    ro.observe(el)
    ro.observe(host)
    return () => ro.disconnect()
  }, [])

  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [rested, setRested] = useState(false)
  const fit = Math.min(DROPLETS, Math.floor((width - BODY_MIN) / (HEIGHT + GAP)))
  const droplets = layers.length > 1 && fit > 1 ? layers.slice(0, fit) : []
  const waitable = (focused || hovered) && !active && droplets.length > 0
  useEffect(() => {
    if (!waitable) {
      setRested(false)
      return
    }
    const id = setTimeout(() => setRested(true), Math.max(0, layersAfter))
    return () => clearTimeout(id)
  }, [waitable, layersAfter])
  const apart = waitable && rested
  const room = droplets.length * (HEIGHT + GAP)
  const focus = `(var(--glass-drop-out, 1) - ${SEARCH.iconFrom}) / ${Math.max(0.01, SEARCH.iconTo - SEARCH.iconFrom)}`
  const [wasApart, setWasApart] = useState(apart)
  const [melting, setMelting] = useState(false)
  if (wasApart !== apart) {
    setWasApart(apart)
    setMelting(!apart)
  }
  useEffect(() => {
    if (!melting) return
    const id = setTimeout(() => setMelting(false), MELT_MS)
    return () => clearTimeout(id)
  }, [melting, MELT_MS])

  const host = useRef<HTMLDivElement>(null)
  const clip = useRef<HTMLDivElement>(null)
  const tall = useRef<Spring>({ x: HEIGHT, v: 0 })
  const goal = HEIGHT + (open && !melting ? bodyHeight : 0)
  useEffect(() => {
    const el = host.current
    const inside = clip.current
    if (!el || !inside) return
    const spring = tall.current
    const land = () => {
      spring.x = goal
      spring.v = 0
      el.style.height = inside.style.height = `${goal}px`
      el.dispatchEvent(new Event('glass-measure'))
      if (!open) setLeaving(false)
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return land()
    const growing = Math.abs(spring.v) > 0.5
    if (open && !growing && spring.x > HEIGHT + 0.5) return land()
    const advance = (dt: number) => {
      const { mass, stiffness, damping } = open ? time.opening : time.closing
      const m = Math.max(0.05, mass)
      const k = Math.max(1, stiffness)
      const moving = stepSpring(spring, goal, { omega: Math.sqrt(k / m), zeta: Math.max(0.05, damping) / (2 * Math.sqrt(k * m)) }, Math.min(dt, 1 / 30))
      inside.style.height = el.style.height
      el.style.height = `${Math.max(HEIGHT * 0.85, spring.x).toFixed(2)}px`
      el.dispatchEvent(new Event('glass-measure'))
      if (!moving) land()
      return moving
    }
    let done = false
    const engine = getGlassEngine()
    if (engine) {
      const release = engine.drive((dt) => !done && advance(dt))
      return () => {
        done = true
        release()
      }
    }
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60
      last = now
      if (advance(dt)) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [goal, open, time])

  const room2 = useRef<HTMLDivElement>(null)
  const sizer = useRef<HTMLSpanElement>(null)
  const [flow, setFlow] = useState(0)
  useEffect(() => {
    const box = room2.current
    const text = sizer.current
    if (!box || !text) return
    const measure = () => setFlow(text.offsetWidth > box.clientWidth + 0.5 ? text.offsetWidth : 0)
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    ro.observe(text)
    return () => ro.disconnect()
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const atEnd = input.selectionStart === query.length && input.selectionEnd === query.length
    if (completion && top && ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'ArrowRight' && atEnd))) {
      e.preventDefault()
      type(top.item.label)
    } else if (e.key === 'Backspace' && !query && chosen) {
      e.preventDefault()
      pick(null)
    } else if (e.key === 'Escape' && (query || chosen)) {
      e.preventDefault()
      if (query) type('')
      else pick(null)
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('button, input, [role="option"]')) return
    e.preventDefault()
    controller.focus()
  }

  const line = (row: Row, rootList: boolean) => (
    <>
      <span aria-hidden className="grid size-7 shrink-0 place-items-center [&_svg]:size-5">
        {row.item.icon ?? row.layer.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] leading-5 font-medium">{row.item.label}</span>
        {row.item.description && <span className="block truncate text-xs leading-4 opacity-60">{row.item.description}</span>}
      </span>
      {rootList && <span className="shrink-0 pr-1 text-xs opacity-50">{row.layer.label}</span>}
    </>
  )
  const rowClass =
    'flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-1.5 outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-current/10 data-[pending]:opacity-60'

  return (
    <Command
      controller={controller}
      query={query}
      onQueryChange={type}
      filter={false}
      status={loading ? 'loading' : 'idle'}
      onAction={(value: string) => {
        const row = rows.find((r) => r.key === value)
        if (!row) return
        const selected = ++revision.current
        const result = onAction?.(row.item, row.layer)
        Promise.resolve(result).then(
          () => {
            if (selected === revision.current) type('')
          },
          () => {},
        )
        return result
      }}
      onFocus={() => setFocused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      data-glass-arrive={arrive ? '' : undefined}
      style={arrive ? ({ '--glass-search-from': SEARCH.arriveScale, '--glass-search-ms': `${SEARCH.arriveMs}ms` } as CSSProperties) : undefined}
      className={`relative h-12 w-80 max-w-full ${open || leaving ? 'z-20' : ''} ${className}`}
    >
      {arrive && (
        <style href="liquid-glass-search" precedence="default">
          {ARRIVE_CSS}
        </style>
      )}
      <div
        ref={host}
        data-glass-host=""
        data-state={open ? 'open' : 'closed'}
        onPointerDown={onPointerDown}
        className={`group/glass absolute inset-x-0 top-0 h-12 cursor-text rounded-[24px] text-[16px] ${fallback[material]}`}
      >
        <GlassLayer material={material} tint={tint} blur={blur} swell={false} droplet={apart ? 'apart' : 'merged'} restHeight={HEIGHT} optics={glass} />
        <div ref={clip} className="absolute inset-x-0 top-0 h-12 overflow-hidden rounded-[inherit]">
          <div className="flex h-12 items-center gap-2.5 pl-4 transition-[padding] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none" style={{ paddingRight: apart ? room + 8 : 14, transitionDuration: `${apart ? time.rowMs : time.rowBackMs}ms` }}>
            <Lens />
            {chosen && (
              <button
                type="button"
                aria-label={chosen.label}
                aria-pressed="true"
                onClick={() => pick(null)}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-current/10 pr-2.5 pl-2 text-[13px] font-medium outline-none select-none hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] [&_svg]:size-3.5 [&_svg]:shrink-0"
              >
                {chosen.icon}
                {chosen.label}
              </button>
            )}
            <div ref={room2} className="relative h-full min-w-0 flex-1">
              <CommandInput
                aria-label={label}
                render={<input aria-expanded={open} />}
                placeholder={placeholder}
                onKeyDown={onKeyDown}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                className="relative h-full w-full bg-transparent font-medium outline-none placeholder:text-transparent"
              />
              {placeholder && (
                <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-current/50" style={flow && !query ? FLOW_MASK : undefined}>
                  <span ref={sizer} className="invisible absolute">
                    {placeholder}
                  </span>
                  {query ? null : flow ? (
                    <span data-glass-marquee="" className="flex w-max" style={{ '--glass-marquee-duration': `${((flow + SEARCH.flowGap) / Math.max(1, SEARCH.flowSpeed)).toFixed(2)}s` } as CSSProperties}>
                      {[0, 1].map((half) => (
                        <span key={half} style={{ paddingRight: SEARCH.flowGap }}>
                          {placeholder}
                        </span>
                      ))}
                    </span>
                  ) : (
                    placeholder
                  )}
                </span>
              )}
              {completion && (
                <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden font-medium whitespace-pre">
                  <span className="invisible">{query}</span>
                  <span className="rounded-[5px] bg-current/15">{completion}</span>
                  <span className="truncate font-normal opacity-50"> — {top.layer.label}</span>
                </span>
              )}
            </div>
            {open && top && !melting && (
              <span key={top.key} aria-hidden className="grid size-6 shrink-0 place-items-center [&_svg]:size-5">
                {top.item.icon ?? top.layer.icon}
              </span>
            )}
          </div>
          <div ref={body}>
            {(open || leaving) && <div aria-hidden className={`mx-4 h-px bg-current/10 transition-opacity duration-200 ease-out ${open ? 'opacity-100' : 'opacity-0'}`} />}
            {(open || leaving) && shown.chips.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto px-3 pt-2.5 [scrollbar-width:none]">
                {shown.chips.map((l) => (
                  <button
                    key={l.value}
                    type="button"
                    data-glass-pick=""
                    aria-pressed="false"
                    tabIndex={open ? 0 : -1}
                    onClick={() => pick(l.value)}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-current/10 pr-2.5 pl-2 text-[13px] font-medium whitespace-nowrap outline-none select-none hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] [&_svg]:size-3.5 [&_svg]:shrink-0"
                  >
                    {l.icon}
                    {l.label}
                  </button>
                ))}
              </div>
            )}
            <CommandList className={`max-h-[min(20rem,60vh)] overflow-y-auto overscroll-contain outline-none ${open && rows.length ? 'p-1.5' : ''}`}>
              {open &&
                rows.map((row) => (
                  <CommandItem key={row.key} value={row.key} label={row.item.label} disabled={row.item.disabled} data-glass-item="" className={rowClass}>
                    {line(row, shown.root)}
                  </CommandItem>
                ))}
            </CommandList>
            {leaving && shown.rows.length > 0 && (
              <div aria-hidden className="max-h-[min(20rem,60vh)] overflow-hidden p-1.5">
                {shown.rows.map((row, i) => (
                  <div key={row.key} data-highlighted={i === 0 ? '' : undefined} className={rowClass}>
                    {line(row, shown.root)}
                  </div>
                ))}
              </div>
            )}
            {open && !loading && rows.length === 0 && (
              <CommandEmpty className="px-4 py-6 text-center text-sm opacity-60">{empty}</CommandEmpty>
            )}
          </div>
        </div>
        {droplets.map((l, i) => (
          <button
            key={l.value}
            type="button"
            data-glass-drop=""
            aria-label={l.label}
            title={l.label}
            aria-pressed="false"
            aria-hidden={!apart || undefined}
            tabIndex={apart ? 0 : -1}
            onClick={() => pick(l.value)}
            style={{ right: (droplets.length - 1 - i) * (HEIGHT + GAP), translate: 'var(--glass-drop-x, 0px) 0', scale: 'var(--glass-drop-size, 1)' }}
            className={`absolute top-0 grid size-12 cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] [&_svg]:size-5 ${apart ? '' : 'pointer-events-none [[data-glass-host]:not([data-glass-ready])_&]:opacity-0'}`}
          >
            <span aria-hidden data-glass-fallback="" className="absolute inset-0 -z-10 rounded-full border border-black/10 bg-white/70 backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/70" />
            <span aria-hidden className="grid place-items-center" style={{ opacity: `clamp(0, ${focus}, 1)`, scale: `calc(${SEARCH.iconScale} + ${1 - SEARCH.iconScale} * clamp(0, ${focus}, 1))`, filter: `blur(calc((1 - clamp(0, ${focus}, 1)) * ${SEARCH.iconBlur}px))` }}>
              {l.icon}
            </span>
          </button>
        ))}
      </div>
    </Command>
  )
}

export default GlassSearch
