import { usePanels } from '@pasquelin/panels'
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { Flyout } from '@/components/Flyout'
import { MenuRow } from '@/components/MenuRow'
import { PANEL_GROUP_LABEL } from '@/components/panelStyles'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { TITLE_BAR_GHOST } from '@/components/styles'
import { KIND_INK } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { bindingOf } from '@shared/domain/command'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { useSubmenus } from '@/hooks/useSubmenus'
import { useBindingOverrides } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import {
  entryHelpKey,
  shownMenus,
  type MenuDef,
  type MenuEntry,
  type MenuSubmenuEntry,
} from './menus'
import { entryChecked, entryUnavailable, menuTicks, runEntry } from './menuRunner'
import { usePanelState, type PanelId } from './panels'

/**
 * A macOS-style menu bar for a web page: the application's name in bold, then File, Edit…
 * Clicking a title opens its menu; while one is open, hovering another title switches to it.
 * The keyboard is the APG menubar's: one tab stop, ←/→ between titles (and between open menus),
 * ↓ to open, Escape back to the title.
 */
export function MenuBar() {
  const { t } = useTranslation()
  // The menus and rows that work on the tab in front, no other: no Actor menu over a material.
  const panelState = usePanelState()
  const menus = useMemo(() => shownMenus(panelState), [panelState])
  const [open, setOpen] = useState<number | null>(null)
  // The title the bar's one tab stop sits on.
  const [current, setCurrent] = useState(0)
  const titles = useRef<(HTMLButtonElement | null)[]>([])

  const focusTitle = (index: number) => titles.current[index]?.focus()

  /** To the next title over, round past the last as a native bar; a menu up gives way to its. */
  const step = (by: number) => {
    const next = ((open ?? current) + by + menus.length) % menus.length
    focusTitle(next)
    setOpen(shown => (shown === null ? null : next))
  }

  const onTitleKey = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowRight') step(1)
    else if (event.key === 'ArrowLeft') step(-1)
    else if (event.key === 'Home') focusTitle(0)
    else if (event.key === 'End') focusTitle(menus.length - 1)
    else if (event.key === 'ArrowDown') setOpen(index)
    else return
    event.preventDefault()
  }

  const onMenuKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      step(event.key === 'ArrowRight' ? 1 : -1)
    }
    // Before `useDismiss` closes it: the focus goes back to the title, not to whichever title
    // the menu was first opened from before the pointer moved on.
    else if (event.key === 'Escape' && open !== null) focusTitle(open)
  }

  return (
    <nav
      role="menubar"
      className="flex min-w-0 items-center gap-0.5 overflow-hidden"
      aria-label={t('menus.app')}
    >
      {menus.map((menu, index) => (
        <button
          key={menu.id}
          type="button"
          role="menuitem"
          ref={node => {
            titles.current[index] = node
          }}
          tabIndex={index === current ? 0 : -1}
          aria-haspopup="menu"
          aria-expanded={open === index}
          className={cn(
            TITLE_BAR_GHOST,
            'h-(--sc-control) shrink-0 pe-2.5',
            // The application's name reads as the window's title, larger and bold. It starts on
            // the rail buttons' edge (`Header`), its button opening 4 px before the word.
            menu.id === 'app' ? 'text-text ps-1 text-base font-bold' : 'text-body ps-2.5',
            open === index && 'bg-elevated text-text',
          )}
          onFocus={() => setCurrent(index)}
          onKeyDown={event => onTitleKey(event, index)}
          onClick={() => setOpen(shown => (shown === index ? null : index))}
          onPointerEnter={() =>
            setOpen(shown => (shown !== null && shown !== index ? index : shown))
          }
        >
          {t(menu.label)}
        </button>
      ))}
      {open !== null && menus[open] && (
        <OpenMenu
          key={menus[open].id}
          menu={menus[open]}
          anchor={titles.current[open] ?? null}
          onKeyDown={onMenuKey}
          onClose={() => setOpen(null)}
        />
      )}
    </nav>
  )
}

/** One menu's rows, hung under its title. */
function OpenMenu({
  menu,
  anchor,
  onKeyDown,
  onClose,
}: {
  menu: MenuDef
  anchor: HTMLElement | null
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  // Re-render on the states the rows read: every toggle's tick (`menuTicks`), availability
  // (`play.stop`, the bridge behind `compile.*`). Not the whole editor store: every log line is in it.
  useEditorStore(useShallow(state => [...menuTicks(state), state.play, state.bridge]))
  useProjectStore(state => state.fs)
  useLevelStore(state => state.level)
  const submenus = useSubmenus()

  return (
    <Flyout
      anchor={anchor}
      placement="below-left"
      role="menu"
      onDismiss={onClose}
      onKeyClose={onClose}
      onKeyDown={onKeyDown}
    >
      {menu.entries.map((entry, index) =>
        entry.type === 'submenu' ? (
          <SubmenuRow
            key={index}
            id={String(index)}
            label={t(entry.label)}
            icon={entry.icon}
            submenus={submenus}
          >
            {entry.entries.map((row, at) => (
              <Entry key={at} entry={row} onDone={onClose} />
            ))}
          </SubmenuRow>
        ) : (
          // Any other row the pointer comes onto closes the submenu open, as in a native menu.
          <div
            key={index}
            className="flex flex-col"
            onPointerEnter={() => submenus.hover(null, null)}
          >
            <Entry entry={entry} onDone={onClose} />
          </div>
        ),
      )}
    </Flyout>
  )
}

function Entry({
  entry,
  onDone,
}: {
  entry: Exclude<MenuEntry, MenuSubmenuEntry>
  onDone: () => void
}): ReactNode {
  const { t } = useTranslation()
  const bindings = useBindingOverrides()
  const chord = useShortcutLabel()
  const { isShown } = usePanels<PanelId>()
  if (entry.type === 'separator')
    return <Separator orientation="horizontal" className="self-center" />
  if (entry.type === 'heading')
    return <div className={cn(PANEL_GROUP_LABEL, 'px-2 pt-2 pb-1')}>{t(entry.label)}</div>
  const unavailable = entryUnavailable(entry)
  const checked = entry.type === 'panel' ? isShown(entry.panel) : entryChecked(entry)
  // The key comes from the active keymap: a remap or another preset moves it here too.
  const shortcut =
    'binding' in entry && entry.binding
      ? chord(bindingOf(entry.binding, bindings)) || undefined
      : undefined
  const help = entryHelpKey(entry)
  const select = () => {
    onDone()
    runEntry(entry)
  }
  const row = {
    label: t(entry.label),
    icon: entry.icon,
    // File › New file ▸: each kind in the colour the Content Browser gives it.
    ink: entry.type === 'create' ? KIND_INK[entry.kind] : undefined,
    shortcut,
    disabled: unavailable !== null,
    // Why it cannot run, while it cannot; otherwise what it does.
    tip: HINT_RIGHT(unavailable ?? (help ? t(help) : '')),
    onSelect: select,
  }
  return checked === undefined ? (
    <MenuRow {...row} />
  ) : (
    <MenuRow {...row} checked={checked} tick="on-off" />
  )
}
