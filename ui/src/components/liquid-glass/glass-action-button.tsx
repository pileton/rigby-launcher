'use client'

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { GlassLayer, type GlassMaterial } from './glass-layer'
import { sweepFrom, sweepPage, type SWEEP, type SweepFrom } from './glass-sweep'

export type GlassActionState = 'idle' | 'pending' | 'success'

export type GlassActionSweep = {
  change?: () => unknown
  from?: SweepFrom
  colors?: readonly string[] | null
  tune?: Partial<typeof SWEEP>
}

export type GlassActionButtonProps = {
  children: ReactNode
  onAction: () => unknown
  onActionError?: (error: unknown) => void
  pendingLabel?: ReactNode
  successLabel?: ReactNode
  errorLabel?: ReactNode
  resetAfter?: number
  resetKey?: unknown
  icon?: ReactNode
  sweep?: boolean | GlassActionSweep
  material?: GlassMaterial
  size?: 'sm' | 'md' | 'lg'
  tint?: number
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className' | 'onClick'>

const sizes = {
  sm: { host: 'h-8 pl-4 text-[13px]', drop: 'size-8 [&_svg]:size-3.5', apart: 52, merged: 30, cap: 32 },
  md: { host: 'h-10 pl-5 text-sm', drop: 'size-10 [&_svg]:size-4', apart: 65, merged: 36, cap: 40 },
  lg: { host: 'h-12 pl-6 text-[15px]', drop: 'size-12 [&_svg]:size-[18px]', apart: 78, merged: 42, cap: 48 },
}
const MERGED_SHIFT = 3

const fallback: Record<GlassMaterial, string> = {
  clear:
    'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}

const LETTER = { duration: 0.25, gap: 0.01 }
const RISE = 0.25
const CHECK = 0.54
const SUCCESS_WAIT = 0.6
const LETTERS_CSS = `
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-fade{from{opacity:0}}
@media (prefers-reduced-motion:reduce){[data-glass-letter]{animation:glass-fade .15s ease-out both}}
`

const fade = (to: string) => `linear-gradient(${to},transparent,#000 8px,#000 calc(100% - 8px),transparent)`
const LABEL_MASK: CSSProperties = {
  maskImage: `${fade('to right')},${fade('to bottom')}`,
  maskComposite: 'intersect',
  WebkitMaskImage: `${fade('to right')},${fade('to bottom')}`,
  WebkitMaskComposite: 'source-in',
}

const BEND: CSSProperties = { scale: 'var(--glass-bend, 1)' }

const ease = 'duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none'

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
const Arrow = () => (
  <svg {...svg} strokeWidth="2">
    <path d="M4 12h14" />
    <path d="m11 5 7 7-7 7" />
  </svg>
)
const Spinner = () => (
  <svg {...svg} strokeWidth="2.5" data-glass-spin="">
    <path d="M21 12a9 9 0 1 1-6.22-8.56" />
  </svg>
)
const Check = () => (
  <svg {...svg} strokeWidth="2.5">
    <path data-glass-draw="" d="M4.5 12.75l6 6 9-13.5" />
  </svg>
)

export function GlassActionButton({
  children,
  onAction,
  onActionError,
  pendingLabel,
  successLabel,
  errorLabel,
  resetAfter = 0,
  resetKey,
  icon,
  sweep = false,
  material = 'clear',
  size = 'md',
  tint,
  disabled = false,
  className = '',
  type = 'button',
  ...rest
}: GlassActionButtonProps) {
  const s = sizes[size]
  const [state, setState] = useState<GlassActionState>('idle')
  const [failed, setFailed] = useState(false)
  const [touched, setTouched] = useState(false)
  const [labelWidth, setLabelWidth] = useState<number>()
  const [landed, setLanded] = useState(0)
  const sizer = useRef<HTMLSpanElement>(null)
  const alive = useRef(true)

  const label = state === 'pending' ? (pendingLabel ?? children) : state === 'success' ? (successLabel ?? children) : failed ? (errorLabel ?? children) : children

  useEffect(() => {
    const el = sizer.current
    if (!el) return
    const ro = new ResizeObserver(() => setLabelWidth(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (state !== 'success' || !resetAfter) return
    const id = setTimeout(() => setState('idle'), resetAfter)
    return () => clearTimeout(id)
  }, [state, resetAfter])

  const runId = useRef(0)
  const lastKey = useRef(resetKey)
  useEffect(() => {
    if (Object.is(lastKey.current, resetKey)) return
    lastKey.current = resetKey
    runId.current++
    setState('idle')
    setFailed(false)
  }, [resetKey])

  const run = (host: HTMLButtonElement) => {
    if (state !== 'idle' || disabled) return
    const id = ++runId.current
    const current = () => alive.current && id === runId.current
    setTouched(true)
    setFailed(false)
    setState('pending')
    const work = new Promise<unknown>((done) => done(onAction()))
    const land = () => {
      if (!current()) return
      setState('success')
      setLanded((n) => n + 1)
    }
    const fail = (error: unknown) => {
      if (current()) {
        setState('idle')
        setFailed(true)
      }
      onActionError?.(error)
    }
    const turn = sweep === true ? {} : sweep || null
    if (!turn) return void work.then(land, fail)
    const change = () => {
      if (!current()) return
      let turned: unknown
      flushSync(() => {
        land()
        turned = turn.change?.()
      })
      return turned
    }
    const from = sweepFrom(host, turn.from)
    if (material === 'clear') from.under = null
    if (sweepPage({ ...from, colors: turn.colors, tune: turn.tune, work, change })) work.catch(fail)
    else work.then(change, fail)
  }

  const swap = touched ? { 'data-glass-in': '' } : {}
  const spelled = typeof label === 'string'
  const entrance = !touched ? 0 : spelled ? LETTER.duration + LETTER.gap * Math.max(0, Array.from(label).length - 1) : RISE
  const swollen = Math.max(entrance, touched ? CHECK : 0) + SUCCESS_WAIT
  return (
    <button
      type={type}
      data-glass-host=""
      data-glass-tempo="quick"
      data-state={state}
      aria-busy={state === 'pending'}
      aria-disabled={state !== 'idle' || undefined}
      disabled={disabled}
      onClick={(event) => run(event.currentTarget)}
      style={{ paddingRight: s.merged }}
      className={`inline-flex shrink-0 cursor-pointer items-center rounded-full font-semibold whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-default ${s.host} ${fallback[material]} ${className}`}
      {...rest}
    >
      <GlassLayer material={material} tint={tint} droplet={state === 'idle' ? 'apart' : 'merged'} pulse={landed} pulseHold={swollen} />
      <style href="liquid-glass-letters" precedence="default">
        {LETTERS_CSS}
      </style>
      <span aria-hidden className={`relative -m-4 box-content inline-flex overflow-hidden p-4 transition-[width] ${ease}`} style={{ width: labelWidth, ...LABEL_MASK, ...BEND }}>
        <span ref={sizer} className="invisible absolute">
          {label}
        </span>
        {spelled ? (
          <span key={state}>
            {Array.from(label, (char, i) => (
              <span key={i} {...(touched ? { 'data-glass-letter': '' } : {})} style={{ '--glass-c': i } as CSSProperties}>
                {char}
              </span>
            ))}
          </span>
        ) : (
          <span key={state} {...swap}>
            {label}
          </span>
        )}
      </span>
      <span aria-hidden className={`shrink-0 transition-[width] ${ease}`} style={{ width: state === 'idle' ? s.apart - s.merged : 0 }} />
      {state === 'idle' && (
        <span aria-hidden data-glass-fallback="" className="pointer-events-none absolute inset-y-2 w-px bg-current opacity-20" style={{ right: s.cap }} />
      )}
      <span aria-hidden data-glass-drop="" className={`pointer-events-none absolute top-0 right-0 flex items-center justify-center transition-[translate] [&_svg]:shrink-0 ${ease} ${s.drop}`} style={{ ...BEND, translate: state === 'idle' ? undefined : `${-MERGED_SHIFT}px` }}>
        <span key={state} className="flex" {...swap}>
          {state === 'pending' ? <Spinner /> : state === 'success' ? <Check /> : (icon ?? <Arrow />)}
        </span>
      </span>
      <span className="sr-only">{children}</span>
      <span role="status" className="sr-only">
        {state === 'pending' ? (pendingLabel ?? '') : state === 'success' ? (successLabel ?? '') : failed ? (errorLabel ?? '') : ''}
      </span>
    </button>
  )
}

export default GlassActionButton
