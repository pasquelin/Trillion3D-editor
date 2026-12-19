import { usePanels } from '@pasquelin/panels'
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Flyout } from '@/components/Flyout'
import { MenuHeading } from '@/components/MenuHeading'
import { MenuRow } from '@/components/MenuRow'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { TITLE_BAR_GHOST } from '@/components/styles'
import { KIND_INK } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, HINT_RIGHT } from '@/helpers/tooltip'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { useSubmenus } from '@/hooks/useSubmenus'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import {
  entryHelpKey,
  entryLabelKey,
  menuRows,
  shownMenus,
  type MenuDef,
  type MenuEntry,
  type MenuRecentEntry,
  type MenuRowEntry,
  type MenuSubmenuEntry,
} from './menus'
import { followAll, type Followed } from './frontVerbs'
import { entryChecked, entryFollows, entryUnavailable, runEntry } from './menuRunner'
import { useEditorHeld } from './editorHeld'
import { usePanelState, type PanelId } from './panels'
import { RecentDocumentsSubmenu } from './RecentDocumentsSubmenu'

/**
 * A macOS-style menu bar for a web page: the application's name in bold, then File, Edit…
 * Clicking a title opens its menu; while one is open, hovering another title switches to it.
 * The keyboard is the APG menubar's: one tab stop, ←/→ between titles (and between open menus),
 * ↓ to open, Escape back to the title. While the editor loads (`editorHeld`), every title is
 * greyed and opens nothing; its tooltip says why.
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
  const starting = useEditorHeld() === 'starting'
  // No menu stands open while the editor loads.
  const shown = starting ? null : open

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
          aria-expanded={shown === index}
          aria-disabled={starting || undefined}
          {...(starting ? HINT_BOTTOM(t('editorStart.heldStarting')) : {})}
          className={cn(
            TITLE_BAR_GHOST,
            'h-(--sc-control) shrink-0 pe-2.5',
            // The application's name reads as the window's title, larger and bold. It starts on
            // the rail buttons' edge (`Header`), its button opening 4 px before the word.
            menu.id === 'app' ? 'text-text ps-1 text-base font-bold' : 'text-body ps-2.5',
            shown === index && 'bg-elevated text-text',
            'aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent',
          )}
          onFocus={() => setCurrent(index)}
          onKeyDown={event => !starting && onTitleKey(event, index)}
          onClick={() => !starting && setOpen(was => (was === index ? null : index))}
          onPointerEnter={() => setOpen(was => (was !== null && was !== index ? index : was))}
        >
          {t(menu.label)}
        </button>
      ))}
      {shown !== null && menus[shown] && (
        <OpenMenu
          key={menus[shown].id}
          menu={menus[shown]}
          anchor={titles.current[shown] ?? null}
          onKeyDown={onMenuKey}
          onClose={() => setOpen(null)}
        />
      )}
    </nav>
  )
}

/** The stores the editor's own rows read: Stop and `compile.*`, New file ▸, the level's verbs. */
const SHELL_STORES: readonly Followed[] = [useEditorStore, useProjectStore, useLevelStore]

/**
 * What an open menu shows that its stores can change under it — each row's tick and why it is
 * greyed —, followed in the stores its rows read (`entryFollows`), each once: an agent's
 * `image.setView` ticks the open menu as a click would, and a picture's rows wake once it has
 * loaded. Drawn again only when one of them reads otherwise: not on every line of the log.
 * Exported for a menu elsewhere that holds rows of the bar (`MenuEntryRow`): `rows` keeps one
 * identity across renders, or the stores are subscribed again each time.
 */
export function useFollowed(rows: readonly MenuRowEntry[]): void {
  const subscribe = useCallback(
    (listener: () => void) => followAll([...SHELL_STORES, ...rows.flatMap(entryFollows)], listener),
    [rows],
  )
  useSyncExternalStore(subscribe, () =>
    rows.map(row => `${entryChecked(row) ?? ''}:${entryUnavailable(row) ?? ''}`).join('\n'),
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
  useFollowed(useMemo(() => menuRows(menu), [menu]))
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
              <MenuEntryRow key={at} entry={row} onDone={onClose} />
            ))}
          </SubmenuRow>
        ) : entry.type === 'recentDocuments' ? (
          <RecentDocumentsSubmenu
            key={index}
            id={String(index)}
            entry={entry}
            submenus={submenus}
            onClose={onClose}
          />
        ) : (
          // Any other row the pointer comes onto closes the submenu open, as in a native menu.
          <div
            key={index}
            className="flex flex-col"
            onPointerEnter={() => submenus.hover(null, null)}
          >
            <MenuEntryRow entry={entry} onDone={onClose} />
          </div>
        ),
      )}
    </Flyout>
  )
}

/**
 * One row of the menu bar, drawn from its entry: its words, glyph, key, tick and why it is greyed.
 * Exported for a menu elsewhere that offers the same command (the header's readout offers
 * Engine statistics): the row is this one, never a copy that could drift from it.
 */
export function MenuEntryRow({
  entry,
  onDone,
}: {
  entry: Exclude<MenuEntry, MenuSubmenuEntry | MenuRecentEntry>
  onDone: () => void
}): ReactNode {
  const { t } = useTranslation()
  const keyOf = useCommandKey()
  const { isShown } = usePanels<PanelId>()
  if (entry.type === 'separator')
    return <Separator orientation="horizontal" className="self-center" />
  if (entry.type === 'heading') return <MenuHeading label={t(entry.label)} />
  const unavailable = entryUnavailable(entry)
  const checked = entry.type === 'panel' ? isShown(entry.panel) : entryChecked(entry)
  // The key comes from the active keymap: a remap or another preset moves it here too.
  const shortcut = 'binding' in entry ? keyOf(entry.binding) : undefined
  const help = entryHelpKey(entry)
  const select = () => {
    onDone()
    runEntry(entry)
  }
  const row = {
    label: t(entryLabelKey(entry)),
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
