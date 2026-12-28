'use client'

import { FieldError } from '@ui-sdk/react/field'
import { Input, InputGroup, createInputController } from '@ui-sdk/react/input'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'

import { GlassLayer, type GlassMaterial, type GlassOptics } from './glass-layer'

export type GlassInputSize = 'sm' | 'md' | 'lg'

export type GlassInputProps = {
  size?: GlassInputSize
  start?: ReactNode
  end?: ReactNode
  clearable?: boolean
  clearLabel?: string
  shake?: boolean
  material?: GlassMaterial
  tint?: number
  blur?: number
  optics?: GlassOptics
  className?: string
  inputClassName?: string
} & Omit<ComponentProps<typeof Input>, 'className' | 'size' | 'render'>

const sizes: Record<GlassInputSize, { h: number; pad: number; text: string; icon: string }> = {
  sm: { h: 32, pad: 12, text: 'text-[16px] sm:text-[13px]', icon: '[&_svg]:size-3.5' },
  md: { h: 40, pad: 16, text: 'text-[16px] sm:text-sm', icon: '[&_svg]:size-4' },
  lg: { h: 48, pad: 18, text: 'text-[16px]', icon: '[&_svg]:size-[18px]' },
}

const APART = 1.25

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

const ease = 'ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none'

export const INPUT_SHAKE = { x: [0, -2, 2, -2, 2, 0], ms: 200, ease: 'cubic-bezier(.42,0,1,1)' }

export const INPUT_ERROR = {
  from: { y: 20, scale: 0.9, blur: 4 },
  spring: { bounce: 0.2, visualDuration: 0.2 },
  hideAfter: 2000,
  leave: { y: -20, scale: 1.4, blur: 12, ms: 300, ease: 'cubic-bezier(0,0,.58,1)' },
}

function springCurve({ bounce, visualDuration }: { bounce: number; visualDuration: number }) {
  const omega = (2 * Math.PI) / (visualDuration * 1.2)
  const zeta = Math.min(1, Math.max(0.05, 1 - bounce))
  const damped = omega * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta))
  const left = (t: number) => Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t))
  const seconds = Math.log(1000 * Math.hypot(1, (zeta * omega) / damped)) / (zeta * omega)
  const steps = 48
  const points = Array.from({ length: steps + 1 }, (_, i) => (i === steps ? 1 : 1 - left((seconds * i) / steps)).toFixed(4))
  return { ms: Math.round(seconds * 1000), easing: `linear(${points.join(', ')})` }
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

function now(animation: Animation) {
  const time = document.timeline.currentTime
  if (time !== null) animation.startTime = time
  return animation
}

const Cross = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" aria-hidden>
    <path d="M7 7l10 10M17 7 7 17" />
  </svg>
)

export function GlassInput({
  size = 'md',
  start,
  end,
  clearable = true,
  clearLabel = 'Clear',
  shake = true,
  material = 'clear',
  tint = 0.74,
  blur = 3.5,
  optics,
  className = '',
  inputClassName = '',
  controller,
  value,
  defaultValue,
  onValueChange,
  disabled,
  readOnly,
  ...rest
}: GlassInputProps) {
  const s = sizes[size]
  const glass = useMemo<GlassOptics>(() => ({ ...OPTICS, ...optics, dark: { ...OPTICS.dark, ...optics?.dark } }), [optics])
  const [own] = useState(createInputController)
  const field = controller ?? own
  const [typed, setTyped] = useState(() => (defaultValue ?? '') !== '')
  const filled = value !== undefined ? value !== '' : typed
  const out = clearable && filled && !disabled && !readOnly

  const clear = (event: MouseEvent<HTMLButtonElement>) => {
    field.clear({ reason: 'clear-press', event: event.nativeEvent })
    field.focus()
  }

  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const glass = host.current
    const input = glass?.querySelector('input')
    const el = glass?.closest<HTMLElement>('[data-slot="field"]') ?? glass
    if (!el || !input || !shake) return
    let running: Animation | undefined
    const play = () => {
      if (reduced()) return
      if (running?.playState === 'running' && Number(running.currentTime ?? 0) < 60) return
      running?.cancel()
      running = now(
        el.animate(
          INPUT_SHAKE.x.map((x) => ({ transform: `translateX(${x}px)`, easing: INPUT_SHAKE.ease })),
          { duration: INPUT_SHAKE.ms },
        ),
      )
    }
    let was = input.getAttribute('aria-invalid') === 'true'
    const watch = new MutationObserver(() => {
      const now = input.getAttribute('aria-invalid') === 'true'
      if (now && !was) play()
      was = now
    })
    watch.observe(input, { attributes: true, attributeFilter: ['aria-invalid'] })
    input.addEventListener('invalid', play)
    return () => {
      watch.disconnect()
      input.removeEventListener('invalid', play)
      running?.cancel()
    }
  }, [shake])

  const width = /(^|\s)!?(w-|max-w-full)/.test(className) ? '' : 'w-72 max-w-full'
  return (
    <InputGroup
      ref={host}
      data-glass-host=""
      style={{ height: s.h, paddingLeft: s.pad, paddingRight: s.pad }}
      className={`group/glass relative inline-flex shrink-0 cursor-text items-center gap-2 rounded-full has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-40 ${s.text} ${s.icon} ${width} ${fallback[material]} ${className}`}
    >
      <GlassLayer material={material} tint={tint} blur={blur} swell={false} droplet={clearable ? (out ? 'apart' : 'merged') : 'none'} optics={glass} />
      {start && <span className="flex shrink-0 items-center whitespace-nowrap opacity-60 select-none">{start}</span>}
      <Input
        controller={field}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        readOnly={readOnly}
        onValueChange={(next, details) => {
          onValueChange?.(next, details)
          queueMicrotask(() => setTyped(field.getValue() !== ''))
        }}
        className={`h-full min-w-0 flex-1 bg-transparent font-medium outline-none placeholder:font-normal placeholder:text-current/50 disabled:cursor-not-allowed ${inputClassName}`}
        {...rest}
      />
      {end && <span className="flex shrink-0 items-center whitespace-nowrap opacity-60 select-none">{end}</span>}
      {clearable && (
        <>
          <span aria-hidden className={`-ml-2 shrink-0 transition-[width] duration-300 ${ease}`} style={{ width: out ? s.h * APART - s.pad / 2 : 0 }} />
          <button
            type="button"
            data-glass-drop=""
            aria-label={clearLabel}
            aria-hidden={!out || undefined}
            tabIndex={out ? 0 : -1}
            onClick={clear}
            style={{ width: s.h, height: s.h }}
            className={`absolute top-1/2 -translate-y-1/2 ${material === 'clear' ? '-right-px' : 'right-0'} grid cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${out ? '' : 'pointer-events-none'}`}
          >
            <span
              aria-hidden
              className={`grid place-items-center transition-[opacity,scale,filter] ${ease} ${out ? 'scale-100 opacity-70 blur-none delay-150 duration-300' : 'scale-[.4] opacity-0 blur-[6px] duration-150 motion-reduce:scale-100 motion-reduce:blur-none'}`}
            >
              <Cross />
            </span>
          </button>
        </>
      )}
    </InputGroup>
  )
}

export type GlassInputErrorProps = {
  children: ReactNode
  match?: ComponentProps<typeof FieldError>['match']
  hideAfter?: number
  onShownChange?: (shown: boolean) => void
  className?: string
}

type Pill = { key: number; content: ReactNode; leaving: boolean }

export function GlassInputError({ children, match, hideAfter = INPUT_ERROR.hideAfter, onShownChange, className = '' }: GlassInputErrorProps) {
  const [carrier, setCarrier] = useState<HTMLElement | null>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const [pills, setPills] = useState<Pill[]>([])
  const count = useRef(0)

  const born = useRef(-Infinity)
  const content = useRef(children)
  content.current = children
  const replace = (next?: ReactNode) => {
    if (next !== undefined) born.current = performance.now()
    setPills((before) => [...before.map((p) => (p.leaving ? p : { ...p, leaving: true })), ...(next !== undefined ? [{ key: ++count.current, content: next, leaving: false }] : [])])
  }
  const replaceRef = useRef(replace)
  replaceRef.current = replace

  const matchRef = useRef(match)
  matchRef.current = match
  useEffect(() => {
    const control = anchor.current?.closest('[data-slot="field"]')?.querySelector<HTMLInputElement>('input, textarea, select')
    if (!control) return
    const failed = () => {
      const m = matchRef.current
      const mine = m === undefined ? !control.validity.valid : typeof m === 'string' ? control.validity[m] : false
      if (mine && performance.now() - born.current > 100) replaceRef.current(content.current)
    }
    control.addEventListener('invalid', failed)
    return () => control.removeEventListener('invalid', failed)
  }, [])

  useLayoutEffect(() => {
    if (!carrier) return replaceRef.current()
    if (performance.now() - born.current > 150) replaceRef.current(content.current)
  }, [carrier])

  const newest = [...pills].reverse().find((p) => !p.leaving)
  useEffect(() => {
    if (!newest || !hideAfter) return
    const id = setTimeout(() => setPills((before) => before.map((p) => (p.key === newest.key ? { ...p, leaving: true } : p))), hideAfter)
    return () => clearTimeout(id)
  }, [newest, hideAfter])

  const shown = pills.some((p) => !p.leaving)
  const tell = useRef(onShownChange)
  tell.current = onShownChange
  const told = useRef(false)
  useLayoutEffect(() => {
    if (shown === told.current) return
    told.current = shown
    tell.current?.(shown)
  }, [shown])

  return (
    <div ref={anchor} className="relative h-0">
      <FieldError match={match} render={<div ref={setCarrier} className="sr-only" />}>
        {children}
      </FieldError>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1 z-10 grid justify-items-center">
        {pills.map((p) => (
          <ErrorPill key={p.key} content={p.content} leaving={p.leaving} className={className} onGone={() => setPills((before) => before.filter((q) => q.key !== p.key))} />
        ))}
      </div>
    </div>
  )
}

function ErrorPill({ content, leaving, className, onGone }: { content: ReactNode; leaving: boolean; className: string; onGone: () => void }) {
  const el = useRef<HTMLSpanElement>(null)
  const arrival = useRef<Animation | null>(null)
  const gone = useRef(onGone)
  gone.current = onGone

  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const { from, spring } = INPUT_ERROR
    const curve = springCurve(spring)
    arrival.current = reduced()
      ? node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
      : now(node.animate(
          [
            { opacity: 0, transform: `translateY(${from.y}px) scale(${from.scale})`, filter: `blur(${from.blur}px)` },
            { opacity: 1, transform: 'translateY(0px) scale(1)', filter: 'blur(0px)' },
          ],
          { duration: curve.ms, easing: curve.easing },
        ))
  }, [])

  useLayoutEffect(() => {
    const node = el.current
    if (!leaving || !node) return
    const { leave } = INPUT_ERROR
    const coming = arrival.current
    if (coming && coming.playState !== 'finished') coming.commitStyles()
    coming?.cancel()
    const out = reduced()
      ? node.animate([{ opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' })
      : now(node.animate([{ opacity: 0, transform: `translateY(${leave.y}px) scale(${leave.scale})`, filter: `blur(${leave.blur}px)` }], { duration: leave.ms, easing: leave.ease, fill: 'forwards' }))
    out.onfinish = () => gone.current()
    return () => out.cancel()
  }, [leaving])

  return (
    <span
      ref={el}
      className={`[grid-area:1/1] rounded-full bg-[#CE2C3C1F] px-3.5 py-1.5 text-sm leading-5 tracking-[0.02em] whitespace-nowrap text-[#A12D39] backdrop-blur-[3px] dark:bg-[#FF5C6C29] dark:text-[#FFA3AC] ${className}`}
    >
      {content}
    </span>
  )
}

export default GlassInput
