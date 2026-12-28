'use client'

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
  type MenuProps,
  type MenuSubProps,
} from '@ui-sdk/react/menu'
import { Children, useContext, type ComponentProps, type ReactElement, type ReactNode } from 'react'

import { GlassCard } from './glass-card'
import type { GlassTempo } from './engine'
import { GlassPopupAnchor, GlassPopupContext, GlassPopupSurface, SURFACE_CARD, useGlassPopup } from './glass-popup'

export type GlassMenuProps = MenuProps & {
  tempo?: GlassTempo
}

export type GlassMenuTriggerProps = {
  children?: ReactNode
  asChild?: boolean
  className?: string
} & Omit<ComponentProps<typeof MenuTrigger>, 'children' | 'className' | 'render'>

export type GlassMenuContentProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof MenuContent>, 'children' | 'className' | 'render'>

export type GlassMenuItemProps = { className?: string } & Omit<ComponentProps<typeof MenuItem>, 'className' | 'render'>

export type GlassMenuCheckboxItemProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof MenuCheckboxItem>, 'children' | 'className' | 'render'>

export type GlassMenuRadioItemProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof MenuRadioItem>, 'children' | 'className' | 'render'>

export type GlassMenuSubTriggerProps = { children?: ReactNode; className?: string } & Omit<ComponentProps<typeof MenuSubTrigger>, 'children' | 'className' | 'render'>

const ROW =
  'relative flex h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 font-medium whitespace-nowrap outline-none select-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-current/10 [&_svg]:size-4 [&_svg]:shrink-0'
const SURFACE = 'min-w-44 rounded-3xl p-1.5 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'

const icon = { 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function GlassMenu({ children, tempo, ...options }: GlassMenuProps) {
  const popup = useGlassPopup({ opening: 'grow', tempo })
  return (
    <Menu {...options}>
      <GlassPopupContext.Provider value={popup}>{children}</GlassPopupContext.Provider>
    </Menu>
  )
}

export function GlassMenuTrigger({ children, asChild = false, className = '', ...rest }: GlassMenuTriggerProps) {
  const popup = useContext(GlassPopupContext)
  if (asChild || !popup) return <MenuTrigger render={Children.only(children) as ReactElement} {...rest} />
  return (
    <MenuTrigger
      data-glass-host=""
      className={`inline-flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-black/10 bg-white/60 px-5 text-[15px] font-medium whitespace-nowrap text-neutral-900 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900 [&_svg]:size-4 [&_svg]:shrink-0 ${className}`}
      {...rest}
    >
      {popup && <GlassPopupAnchor popup={popup} />}
      <span className="inline-flex items-center gap-[inherit]">{children}</span>
    </MenuTrigger>
  )
}

export function GlassMenuContent({ children, className = '', side = 'bottom', align = 'start', sideOffset = 8, ...rest }: GlassMenuContentProps) {
  const popup = useContext(GlassPopupContext)
  return (
    <MenuContent data-glass-popup="" data-glass-skip="" side={side} align={align} sideOffset={sideOffset} className={`group/glass ${SURFACE} ${className}`} {...rest}>
      {popup && <GlassPopupSurface popup={popup} />}
      <GlassPopupContext.Provider value={null}>
        <div data-glass-list="" className="flex flex-col">
          {children}
        </div>
      </GlassPopupContext.Provider>
    </MenuContent>
  )
}

export function GlassMenuItem({ className = '', ...rest }: GlassMenuItemProps) {
  return <MenuItem className={`${ROW} data-[destructive]:text-red-600 group-data-[glass-tone=dark]/glass:data-[destructive]:text-red-400 ${className}`} {...rest} />
}

export function GlassMenuCheckboxItem({ children, className = '', ...rest }: GlassMenuCheckboxItemProps) {
  return (
    <MenuCheckboxItem data-glass-item="" className={`${ROW} ${className}`} {...rest}>
      {children}
      <MenuItemIndicator className="ml-auto pl-4">
        <svg {...icon} strokeWidth={2.4}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </MenuItemIndicator>
    </MenuCheckboxItem>
  )
}

export function GlassMenuRadioGroup({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof MenuRadioGroup>, 'className' | 'render'>) {
  return <MenuRadioGroup className={`flex flex-col ${className}`} {...rest} />
}

export function GlassMenuRadioItem({ children, className = '', ...rest }: GlassMenuRadioItemProps) {
  return (
    <MenuRadioItem data-glass-item="" className={`${ROW} ${className}`} {...rest}>
      {children}
      <MenuItemIndicator className="ml-auto pl-4">
        <span aria-hidden className="block size-2 rounded-full bg-current" />
      </MenuItemIndicator>
    </MenuRadioItem>
  )
}

export function GlassMenuGroup({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof MenuGroup>, 'className' | 'render'>) {
  return <MenuGroup className={`flex flex-col ${className}`} {...rest} />
}

export function GlassMenuLabel({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof MenuGroupLabel>, 'className' | 'render'>) {
  return <MenuGroupLabel className={`px-3.5 pt-2 pb-1 text-xs font-medium opacity-55 select-none ${className}`} {...rest} />
}

export function GlassMenuShortcut({ className = '', ...rest }: { className?: string } & Omit<ComponentProps<typeof MenuShortcut>, 'className' | 'render'>) {
  return <MenuShortcut className={`ml-auto pl-6 text-[13px] font-normal tracking-wide opacity-50 ${className}`} {...rest} />
}

export function GlassMenuSeparator({ className = '' }: { className?: string }) {
  return <MenuSeparator className={`mx-3.5 my-1 h-px shrink-0 bg-current/15 ${className}`} />
}

export function GlassMenuSub(props: MenuSubProps) {
  return <MenuSub {...props} />
}

export function GlassMenuSubTrigger({ children, className = '', ...rest }: GlassMenuSubTriggerProps) {
  return (
    <MenuSubTrigger data-glass-item="" className={`${ROW} data-[open]:bg-current/10 ${className}`} {...rest}>
      {children}
      <svg {...icon} className="ml-auto opacity-50 rtl:-scale-x-100">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </MenuSubTrigger>
  )
}

export function GlassMenuSubContent({ children, className = '', sideOffset = 14, alignOffset = -6, ...rest }: GlassMenuContentProps) {
  const tone = 'data-[glass-tone=dark]:[&_[data-destructive]]:text-red-400'
  return (
    <MenuSubContent
      data-glass-skip=""
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      render={<GlassCard {...SURFACE_CARD} className={`${SURFACE} overflow-visible! origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] data-[ending-style]:duration-100 data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0 motion-reduce:scale-100! ${tone} ${className}`} />}
      {...rest}
    >
      <div className="flex flex-col">{children}</div>
    </MenuSubContent>
  )
}

export default GlassMenu
