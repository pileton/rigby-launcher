'use client'

import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from '@ui-sdk/react/toolbar'
import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FocusEvent,
  type PointerEvent,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react'

import type { GlassTempo } from './engine'
import { GLASS_REVEAL, GlassLayer, GlassReveal, GlassSwap, followGlass, type GlassMaterial } from './glass-layer'
import { GlassPopupAnchor, GlassPopupContext } from './glass-popup'

export type GlassButtonGroupSize = 'sm' | 'md' | 'lg'
export type GlassButtonGroupOrientation = 'horizontal' | 'vertical'

export type GlassButtonGroupProps = {
  children?: ReactNode
  orientation?: GlassButtonGroupOrientation
  size?: GlassButtonGroupSize
  material?: GlassMaterial
  tint?: number
  disabled?: boolean
  loop?: boolean
  tempo?: GlassTempo
  className?: string
} & Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'>

export type GlassButtonGroupItemProps = {
  children?: ReactNode
  asChild?: boolean
  reveal?: string
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'>

type Group = { size: GlassButtonGroupSize; vertical: boolean }

const GroupContext = createContext<Group>({ size: 'md', vertical: false })
const Bar = createContext(false)

type FrameProps = Pick<GlassButtonGroupProps, 'children' | 'orientation' | 'disabled' | 'loop' | 'className'> & Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'>

function Frame({ children, orientation, disabled, loop, ...rest }: FrameProps) {
  const nested = useContext(Bar)
  if (nested) {
    return (
      <ToolbarGroup disabled={disabled} {...rest}>
        {children}
      </ToolbarGroup>
    )
  }
  return (
    <Toolbar orientation={orientation} disabled={disabled} loop={loop} {...rest}>
      <Bar.Provider value>{children}</Bar.Provider>
    </Toolbar>
  )
}

const bodies: Record<GlassButtonGroupSize, { pad: string; stacked: string }> = {
  sm: { pad: 'p-0.5', stacked: 'rounded-[16px]' },
  md: { pad: 'p-1', stacked: 'rounded-[20px]' },
  lg: { pad: 'p-1', stacked: 'rounded-[24px]' },
}

const rules: Record<GlassButtonGroupSize, string> = { sm: 'h-3.5', md: 'h-4', lg: 'h-5' }

const items: Record<GlassButtonGroupSize, string> = {
  sm: 'h-7 min-w-7 gap-1.5 px-3 text-[13px] [&_svg]:size-3.5',
  md: 'h-8 min-w-8 gap-2 px-3.5 text-sm [&_svg]:size-4',
  lg: 'h-10 min-w-10 gap-2 px-4.5 text-[15px] [&_svg]:size-[18px]',
}

const pads: Record<GlassButtonGroupSize, number> = { sm: 12, md: 14, lg: 18 }
const gaps: Record<GlassButtonGroupSize, number> = { sm: 6, md: 8, lg: 8 }
const TOUCH_HOLD = 1200

const STACKED = { shadowOffset: 0.35, shadowSoftness: 0.35 }

const WHITE = 'bg-white text-neutral-900'

const fallback: Record<GlassMaterial, string> = {
  clear:
    'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}

export function GlassButtonGroup({
  children,
  orientation = 'horizontal',
  size = 'md',
  material = 'tinted',
  tint,
  disabled,
  loop,
  tempo,
  className = '',
  ...rest
}: GlassButtonGroupProps) {
  const vertical = orientation === 'vertical'
  const popup = useContext(GlassPopupContext)
  if (Children.toArray(children).some((child) => isValidElement(child) && child.type === GlassButtonGroup)) {
    return (
      <Frame orientation={orientation} disabled={disabled} loop={loop} data-glass-tempo={tempo} className={`inline-flex shrink-0 gap-2 ${vertical ? 'flex-col items-stretch' : 'items-center'} ${className}`} {...rest}>
        {children}
      </Frame>
    )
  }
  const white = material === 'tinted' && !/(^|\s)!?bg-/.test(className) ? WHITE : ''
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : vertical ? bodies[size].stacked : 'rounded-full'
  return (
    <Frame
      orientation={orientation}
      disabled={disabled}
      loop={loop}
      data-glass-host=""
      data-glass-tempo={tempo}
      data-glass-fill={popup && material === 'tinted' ? '' : undefined}
      className={`inline-flex shrink-0 ${vertical ? 'flex-col items-stretch' : 'items-center'} ${corners} ${bodies[size].pad} font-semibold whitespace-nowrap select-none ${fallback[material]} ${white} ${className}`}
      {...rest}
    >
      {popup ? <GlassPopupAnchor popup={popup} /> : <GlassLayer material={material} tint={tint} optics={vertical ? STACKED : undefined} />}
      <GroupContext.Provider value={{ size, vertical }}>{children}</GroupContext.Provider>
    </Frame>
  )
}

export function GlassButtonGroupItem({ children, asChild = false, reveal, className = '', type = 'button', ...rest }: GlassButtonGroupItemProps) {
  const { size } = useContext(GroupContext)
  const bar = useContext(Bar)
  const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full ${items[size]} outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 [&_svg]:shrink-0`
  const [open, setOpen] = useState(false)
  const closing = useRef(0)
  useEffect(() => () => clearTimeout(closing.current), [])
  const opening = reveal !== undefined && !asChild
  const turn = (el: Element, next: boolean, after = 0) => {
    clearTimeout(closing.current)
    const go = () => {
      setOpen(next)
      followGlass(el.closest('[role="toolbar"]') ?? el.closest('[data-glass-host]') ?? el)
    }
    if (after) closing.current = window.setTimeout(go, after)
    else go()
  }
  const { onPointerEnter, onPointerLeave, onFocus, onBlur, style, ...plain } = rest
  const reach = opening
    ? {
        'aria-label': reveal,
        ...plain,
        style: { '--glass-gap': `${gaps[size]}px`, ...style, paddingInline: `calc(${pads[size]}px * max(var(--glass-open, 0), ${open ? 1 : 0}))` },
        onPointerEnter: (event: PointerEvent<HTMLButtonElement>) => (onPointerEnter?.(event), turn(event.currentTarget, true)),
        onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => (onPointerLeave?.(event), turn(event.currentTarget, false, event.pointerType === 'touch' ? TOUCH_HOLD : 0)),
        onFocus: (event: FocusEvent<HTMLButtonElement>) => (onFocus?.(event), event.currentTarget.matches(':focus-visible') && turn(event.currentTarget, true)),
        onBlur: (event: FocusEvent<HTMLButtonElement>) => (onBlur?.(event), turn(event.currentTarget, false)),
      }
    : rest
  const shape = opening ? `transition-[padding] ${GLASS_REVEAL}` : ''
  const face = opening ? (
    <GlassReveal word={reveal} shown={open} keep>
      {children}
    </GlassReveal>
  ) : (
    <GlassSwap>{children}</GlassSwap>
  )
  if (bar) {
    return (
      <ToolbarButton render={asChild ? (Children.only(children) as ReactElement) : undefined} type={type} className={`${classes} ${shape} ${className}`} {...reach}>
        {asChild ? undefined : face}
      </ToolbarButton>
    )
  }
  if (asChild) {
    const child = Children.only(children) as ReactElement<{ className?: string }>
    return cloneElement(child, { ...rest, className: `${classes} ${child.props.className ?? ''} ${className}` } as Record<string, unknown>)
  }
  return (
    <button type={type} className={`${classes} ${shape} ${className}`} {...reach}>
      {face}
    </button>
  )
}

export function GlassButtonGroupSeparator({ className = '' }: { className?: string }) {
  const { size, vertical } = useContext(GroupContext)
  const bar = useContext(Bar)
  const line = (
    <span
      role="separator"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      className={`shrink-0 bg-current opacity-20 ${vertical ? 'mx-2.5 my-0.5 h-px' : `mx-0.5 ${rules[size]} w-px`} ${className}`}
    />
  )
  return bar ? <ToolbarSeparator render={line} /> : line
}

export function GlassButtonGroupText({ children, className = '', ...rest }: { children?: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'className'>) {
  const { size } = useContext(GroupContext)
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${items[size]} font-medium opacity-70 ${className}`} {...rest}>
      {children}
    </span>
  )
}

export default GlassButtonGroup
