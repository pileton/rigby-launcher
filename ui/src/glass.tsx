// Rigby Launcher's liquid-glass controls.
//
// The launcher's page is still plain HTML + classic JS. This bundle mounts the real
// Liquid Glass UI components (copied verbatim under ./components/liquid-glass) into
// small placeholder elements, and keeps the launcher's own hidden controls as the
// source of truth so every existing handler keeps working.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'

import { GlassButton, GlassCard, setGlassTempo } from './components/liquid-glass'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { Switch } from './components/liquid-glass/controls/Switch'
import { GlassSelect } from './components/liquid-glass/glass-select'
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from './components/liquid-glass/glass-dropdown-menu'

type IconName = 'download' | 'play' | 'cancel' | 'mods'

const $ = (id: string) => document.getElementById(id)
const win = window as unknown as Record<string, any>

function Icon({ name }: { name: IconName }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  if (name === 'play') {
    return (
      <svg {...common}>
        <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
      </svg>
    )
  }
  if (name === 'cancel') {
    return (
      <svg {...common}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    )
  }
  if (name === 'mods') {
    return (
      <svg {...common}>
        <path d="M16 10a4 4 0 0 1-8 0" />
        <path d="M3.103 6.034h17.794" />
        <path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )
}

/** Re-run a callback whenever the launcher dispatches its settings/version sync. */
function useRigbySync(callback: () => void) {
  const latest = useRef(callback)
  latest.current = callback
  useEffect(() => {
    const handler = () => latest.current()
    window.addEventListener('rigby-sync', handler)
    return () => window.removeEventListener('rigby-sync', handler)
  }, [])
}

const CLEAR_GLASS = {
  // Clear, colorless liquid glass: the page bends and softens through it in every theme.
  // No fill, tint, rim line, outline, warm caustic or shadow.
  tintColor: '#ffffff',
  borderAlpha: 0,
  outlineAlpha: 0,
  shadow: 0,
  saturation: 1,
  rim: 0,
  caustic: 0,
  mirror: 0,
  dark: { borderAlpha: 0, outlineAlpha: 0, tint: 0, tintColor: '#ffffff' },
}

/* ------------------------------------------------------------------ primary */

function PrimaryAction() {
  const [mode, setMode] = useState<'download' | 'play' | 'cancel'>('download')
  const [disabled, setDisabled] = useState(false)

  useEffect(() => {
    const btn = $('dl-main') as HTMLButtonElement | null
    if (!btn) return
    const read = () => {
      const text = (btn.textContent || '').toLowerCase()
      setMode(text.includes('cancel') ? 'cancel' : text.includes('play') ? 'play' : 'download')
      setDisabled(!!btn.disabled)
    }
    read()
    const observer = new MutationObserver(read)
    observer.observe(btn, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'class'],
    })
    return () => observer.disconnect()
  }, [])

  const label = mode === 'play' ? 'Play' : mode === 'cancel' ? 'Cancel' : 'Download'
  return (
    <GlassButton
      size="lg"
      className="lg-primary"
      tint={0}
      optics={CLEAR_GLASS}
      icon={<Icon name={mode} />}
      iconPosition="start"
      disabled={disabled}
      pull={false}
      onClick={() => win.handleDownload?.()}
    >
      {label}
    </GlassButton>
  )
}

function ModsAction() {
  return (
    <GlassButton
      size="md"
      className="lg-mods"
      tint={0}
      optics={CLEAR_GLASS}
      icon={<Icon name="mods" />}
      iconPosition="start"
      pull={false}
      onClick={() => win.toggleMods?.()}
    >
      Mods
    </GlassButton>
  )
}

/* ------------------------------------------------------------------ switches */

const SWITCH_IDS = [
  'set-auto-update',
  'set-auto-launch',
  'set-beta-watchdog',
  'set-beta-terminate',
  'set-beta-limit',
]

function BoundSwitch({ id }: { id: string }) {
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    const input = $(id) as HTMLInputElement | null
    if (!input) return
    const sync = () => setChecked(input.checked)
    sync()
    input.addEventListener('change', sync)
    return () => input.removeEventListener('change', sync)
  }, [id])

  useRigbySync(() => {
    const input = $(id) as HTMLInputElement | null
    if (input) setChecked(input.checked)
  })

  const toggle = (next: boolean) => {
    const input = $(id) as HTMLInputElement | null
    if (!input) return
    input.checked = next
    setChecked(next)
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }

  return <Switch checked={checked} onChange={toggle} label="" size="md" color="#33C759" />
}

/* -------------------------------------------------------------------- slider */

function DelaySlider() {
  const seconds = () => {
    const holder = $('csl-delay') as HTMLElement | null
    const value = Number(holder?.dataset.seconds || 5)
    return Number.isFinite(value) ? Math.min(30, Math.max(1, value)) : 5
  }
  const [value, setValue] = useState(seconds)
  const saveTimer = useRef<number | undefined>(undefined)

  useRigbySync(() => setValue(seconds()))

  useEffect(() => () => window.clearTimeout(saveTimer.current), [])

  const change = (next: number) => {
    setValue(next)
    const holder = $('csl-delay') as HTMLElement | null
    if (holder) {
      holder.dataset.seconds = String(next)
      holder.dataset.value = String(Math.round((next / 30) * 100))
    }
    const label = $('csl-delay-v')
    if (label) label.textContent = next + 's'
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => win.saveSettings?.(), 350)
  }

  return (
    <RangeSlider
      label=""
      showValue={false}
      value={value}
      min={1}
      max={30}
      step={1}
      onChange={change}
      color="#0091FF"
      size="sm"
    />
  )
}

/* ------------------------------------------------------------------- icons */

function FolderIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  )
}

/* ------------------------------------------------------------------ selects */

type VersionInfo = { versions: string[]; selected: string | null; supported: string }

function VersionSelect() {
  const [info, setInfo] = useState<VersionInfo>({ versions: [], selected: null, supported: '19.1s' })

  const load = async () => {
    try {
      const response = await fetch('/api/versions')
      const data = await response.json()
      const next: VersionInfo = {
        versions: Array.isArray(data.versions) ? data.versions : [],
        selected: data.selected || null,
        supported: data.supported || '19.1s',
      }
      // The launcher syncs every couple of seconds; a new object every time would
      // re-render the select and close its open list.
      setInfo((current) =>
        current.selected === next.selected &&
        current.supported === next.supported &&
        current.versions.join('\n') === next.versions.join('\n')
          ? current
          : next,
      )
    } catch (error) {
      /* the launcher's own fallback dropdown is still there if this fails */
    }
  }

  useEffect(() => {
    load()
  }, [])
  useRigbySync(load)

  const options = info.versions.map((version) => ({
    value: version,
    label:
      version === info.supported ? (
        version
      ) : (
        <span style={{ color: '#ff383d' }}>{version} ⚠</span>
      ),
  }))

  const change = (next: string | null) => {
    if (!next) return
    setInfo((current) => ({ ...current, selected: next }))
    win.selectVer?.(next)
  }

  return (
    <GlassSelect
      label={<span className="sr-only">Game version</span>}
      options={options}
      value={info.selected}
      onValueChange={change}
      placeholder="Version"
      tempo="quick"
      className="lg-version"
    />
  )
}

const THEMES = [
  { value: 'dark', label: 'Dark' },
  { value: 'white', label: 'White' },
  { value: 'red', label: 'Red' },
  { value: 'blue', label: 'Blue' },
]

function ThemeSelect() {
  const current = () => {
    const label = $('theme-lbl')
    return (label?.textContent || 'Dark').trim().toLowerCase()
  }
  const [theme, setTheme] = useState(current)

  useRigbySync(() => setTheme(current()))

  const change = (next: string | null) => {
    if (!next) return
    setTheme(next)
    win.selectTheme?.(next)
  }

  return (
    <GlassSelect
      label={<span className="sr-only">Theme</span>}
      options={THEMES}
      value={theme}
      onValueChange={change}
      tempo="quick"
      className="lg-theme"
    />
  )
}

/* ------------------------------------------------------------------ accounts */

type ItchAccount = { id: string; username?: string; avatar_url?: string; active?: boolean }
type EpicAccount = { logged_in: boolean; name?: string; avatar_url?: string }
type AccountsInfo = { accounts: ItchAccount[]; epic: EpicAccount }

function XIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg className="lg-acct-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function AddUserIcon() {
  return (
    <svg className="lg-acct-add-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3 3-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
      <path d="M18 7v6M15 10h6" />
    </svg>
  )
}

function InitialAvatar({ name, epic }: { name: string; epic?: boolean }) {
  const letter = (name || '?').trim().charAt(0).toUpperCase() || '?'
  return (
    <span className={'lg-acct-avatar lg-acct-initial' + (epic ? ' lg-acct-epic' : '')} aria-hidden="true">
      {letter}
    </span>
  )
}

function Avatar({ src, name, epic }: { src?: string; name: string; epic?: boolean }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  if (src && !failed) {
    return <img className="lg-acct-avatar" src={src} alt="" draggable={false} onError={() => setFailed(true)} />
  }
  return <InitialAvatar name={name} epic={epic} />
}

function AccountMenu() {
  const [info, setInfo] = useState<AccountsInfo>({ accounts: [], epic: { logged_in: false } })
  const sig = useRef('')

  const load = async () => {
    try {
      const response = await fetch('/api/accounts')
      const data = await response.json()
      const next: AccountsInfo = {
        accounts: Array.isArray(data.accounts) ? data.accounts : [],
        epic: data.epic || { logged_in: false },
      }
      const nextSig = JSON.stringify(next)
      if (nextSig === sig.current) return
      sig.current = nextSig
      setInfo(next)
    } catch (error) {
      /* the old account pill stays if this fails */
    }
  }

  useEffect(() => {
    load()
  }, [])
  useRigbySync(load)

  const active = info.accounts.find((account) => account.active)
  const epicOn = !!info.epic.logged_in
  const epicName = info.epic.name || 'Epic account'
  const name = active ? active.username || 'Account' : epicOn ? epicName : 'Account'

  const switchTo = async (id: string) => {
    try {
      await win.switchAccount?.(id)
    } finally {
      sig.current = ''
      load()
    }
  }

  const signOutEpic = async () => {
    try {
      await win.signOutEpic?.()
    } finally {
      sig.current = ''
      load()
    }
  }

  return (
    <GlassDropdownMenu tempo="quick" onOpenChange={(open: boolean) => { if (open) load() }}>
      <GlassDropdownMenuTrigger className="lg-acct-trigger" aria-label="Accounts">
        {active ? (
          <Avatar src={active.avatar_url} name={active.username || 'Account'} />
        ) : epicOn ? (
          <Avatar src={info.epic.avatar_url} name={epicName} epic />
        ) : (
          <span className="lg-acct-avatar lg-acct-empty" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" /></svg>
          </span>
        )}
        <span className="lg-acct-name">{name}</span>
        <svg className="lg-acct-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
      </GlassDropdownMenuTrigger>
      <GlassDropdownMenuContent align="start" sideOffset={10} className="lg-acct-menu">
        {info.accounts.map((account) => (
          <GlassDropdownMenuItem
            key={account.id}
            className={'lg-acct-row' + (account.active ? ' is-active' : '')}
            onSelect={() => { switchTo(account.id) }}
          >
            <Avatar src={account.avatar_url} name={account.username || 'Account'} />
            <span className="lg-acct-row-name">{account.username || 'Unknown'}</span>
            <span className="lg-acct-grow" />
            {account.active ? <CheckIcon /> : null}
            <button
              type="button"
              className="lg-acct-action"
              title="Remove account"
              aria-label="Remove account"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                win.removeAccount?.(account.id)
              }}
            >
              <XIcon />
            </button>
          </GlassDropdownMenuItem>
        ))}
        {epicOn ? (
          <GlassDropdownMenuItem className={'lg-acct-row' + (!active ? ' is-active' : '')} onSelect={() => {}}>
            <Avatar src={info.epic.avatar_url} name={epicName} epic />
            <span className="lg-acct-row-name">{epicName}</span>
            <span className="lg-acct-grow" />
            {!active ? <CheckIcon /> : null}
            <button
              type="button"
              className="lg-acct-action"
              title="Sign out of Epic Games"
              aria-label="Sign out of Epic Games"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                signOutEpic()
              }}
            >
              <XIcon />
            </button>
          </GlassDropdownMenuItem>
        ) : null}
        <GlassDropdownMenuSeparator />
        <GlassDropdownMenuItem className="lg-acct-add" onSelect={() => win.startEpicLogin?.()}>
          <AddUserIcon />
          Add Account
        </GlassDropdownMenuItem>
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  )
}

/* -------------------------------------------------------------------- cards */

type ChangelogEntry = { version: string; date?: string; items?: string[] }

function ChangelogCard() {
  const [entries, setEntries] = useState<ChangelogEntry[]>([])

  const load = async () => {
    try {
      const response = await fetch('/api/changelog')
      const data = await response.json()
      if (Array.isArray(data.entries)) setEntries(data.entries)
    } catch (error) {
      /* fallback changelog stays if this fails */
    }
  }

  useEffect(() => {
    load()
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (Array.isArray(detail)) setEntries(detail)
    }
    window.addEventListener('rigby-changelog', handler)
    return () => window.removeEventListener('rigby-changelog', handler)
  }, [])

  return (
    <GlassCard
      className="lg-changelog-card"
      tint={0}
      optics={CLEAR_GLASS}
    >
      <div className="lg-changelog-head">
        <div className="lg-changelog-title">Changelog</div>
        <button
          type="button"
          className="lg-changelog-close"
          aria-label="Close changelog"
          onClick={() => win.toggleChangelog?.()}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div className="lg-changelog-list">
        {entries.map((entry) => (
          <div className="cl-entry" key={entry.version}>
            <div className="cl-ver">{entry.version}</div>
            {entry.date ? <div className="cl-date">{entry.date}</div> : null}
            {(entry.items || []).map((item, index) => (
              <div className="cl-item" key={index}>{item}</div>
            ))}
          </div>
        ))}
      </div>
    </GlassCard>
  )
}

/* --------------------------------------------------------------------- root */

function portal(id: string, node: ReactNode) {
  const target = $(id)
  return target ? createPortal(node, target) : null
}

function GlassApp() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setGlassTempo('quick')
    document.documentElement.classList.add('glass-ui')
    win.__rigbyGlassReady = true
    setReady(true)
  }, [])

  useEffect(() => {
    const refresh = () => {
      document.querySelectorAll<HTMLElement>('[data-glass-host], [data-glass-anchor]').forEach((host) => {
        ;(host as HTMLElement & { __glassRefresh?: () => void }).__glassRefresh?.()
        host.dispatchEvent(new Event('glass-measure'))
      })
    }
    window.addEventListener('rigby-theme', refresh)
    window.addEventListener('rigby-wave', refresh)
    return () => {
      window.removeEventListener('rigby-theme', refresh)
      window.removeEventListener('rigby-wave', refresh)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const sync = () => {
      const open = !!document.querySelector('#lg-theme [data-glass-popup][data-open]')
      root.classList.toggle('glass-theme-open', open)
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-open'] })
    sync()
    return () => {
      observer.disconnect()
      root.classList.remove('glass-theme-open')
    }
  }, [])

  if (!ready) return null

  return (
    <>
      {portal('lg-acct', <AccountMenu />)}
      {portal('lg-primary', <PrimaryAction />)}
      {portal('lg-mods', <ModsAction />)}
      {portal('lg-delay', <DelaySlider />)}
      {portal('lg-version', <VersionSelect />)}
      {portal('lg-theme', <ThemeSelect />)}
      {SWITCH_IDS.map((id) => portal('lg-switch-' + id, <BoundSwitch key={id} id={id} />))}
      {portal('cl-card', <ChangelogCard />)}
      {portal(
        'lg-open-game-dir',
        <GlassButton
          size="md"
          className="lg-icon-btn w-10 !px-0"
          tint={0}
          optics={CLEAR_GLASS}
          icon={<FolderIcon />}
          aria-label="Open game folder"
          pull={false}
          onClick={() => win.openGameDir?.()}
        />,
      )}
    </>
  )
}

const rootNode = document.createElement('div')
rootNode.id = 'rigby-glass-root'
document.body.appendChild(rootNode)
createRoot(rootNode).render(<GlassApp />)
