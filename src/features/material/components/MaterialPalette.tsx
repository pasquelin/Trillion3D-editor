import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { MenuRow } from '@/components/MenuRow'
import { SearchField } from '@/components/SearchField'
import { PANEL_GROUP_LABEL } from '@/components/panelStyles'
import { MENU_RAISED } from '@/components/styles'
import { cn } from '@/helpers/cn'
import { markScrolling, SCROLL_ROOM } from '@/helpers/scrollRoom'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useDismiss } from '@/hooks/useDismiss'
import { useLatest } from '@/hooks/useLatest'
import { useLitRow } from '@/hooks/useLitRow'
import { categoryOf, PALETTE_CATEGORIES } from '@/model/materialNodeTable'
import { familyLook } from '../materialFamilies'
import {
  BASIC_SECTION,
  basicKinds,
  recentKinds,
  rememberKind,
  RECENT_SECTION,
} from '../paletteSections'
import { foldForSearch } from '@shared/text'
import { foundSections } from '@/components/CategoryPanel/foundSections'

type MaterialPaletteProps = {
  /** The kinds the graph's domain can hold (`paletteKinds`). */
  kinds: readonly string[]
  /** Where it opens, in window pixels. */
  at: { x: number; y: number }
  onPick: (kind: string) => void
  onClose: () => void
}

/** The gap the node menu keeps from the window's edges, as `ContextMenu` does. */
const EDGE = 8

/** What a palette row carries when it is dragged onto the graph: the node kind it adds. */
export const PALETTE_MIME = 'application/x-t3d-material-node'

type PaletteGroup = { category: string; kinds: readonly string[] }

/** A kind and what the search reads of it — its name, what it does, its family — folded once. */
type PaletteEntry = { kind: string; text: string }

export const paletteEntry = (kind: string, texts: readonly string[]): PaletteEntry => ({
  kind,
  text: foldForSearch([kind, ...texts].join(' ')),
})

/**
 * The kinds holding every word typed, in any of their texts, accents and punctuation aside
 * (« dégradé » is « degrade »); every kind while nothing is typed.
 */
export function paletteFound(entries: readonly PaletteEntry[], query: string): string[] {
  const rows = entries.map(entry => ({ key: entry.kind, text: entry.text }))
  return foundSections([{ id: '', rows }], query).flatMap(found => found.rows.map(row => row.key))
}

/**
 * The menu's search: the kinds found by the words typed, by section as the Palette panel lists
 * them, recents first (a menu closes at each pick, so no row moves under the pointer). A kind found
 * by a search shows once, however many sections hold it — the rule is the panel's (`foundSections`).
 */
function usePaletteSearch(kinds: readonly string[]) {
  const { t } = useTranslation()
  const [query, search] = useState('')
  const [recent] = useState(() => recentKinds(kinds))
  // Read once per language (`t` follows it), not once per keystroke.
  const sections = useMemo(() => {
    const texts = new Map(
      kinds.map(kind => [
        kind,
        paletteEntry(kind, [
          t(`material.nodeKinds.${kind}`),
          t(`material.nodeHints.${kind}`),
          t(`material.categories.${categoryOf(kind)}`),
        ]).text,
      ]),
    )
    const section = (id: string, own: readonly string[]) => ({
      id,
      rows: own.flatMap(kind => {
        const text = texts.get(kind)
        return text === undefined ? [] : [{ key: kind, text }]
      }),
    })
    return [
      section(RECENT_SECTION, recent),
      section(BASIC_SECTION, basicKinds(kinds)),
      ...PALETTE_CATEGORIES.map(one =>
        section(
          one,
          kinds.filter(kind => categoryOf(kind) === one),
        ),
      ),
    ]
  }, [kinds, recent, t])
  const groups = useMemo(
    (): readonly PaletteGroup[] =>
      foundSections(sections, query).map(({ section, rows }) => ({
        category: section.id,
        kinds: rows.map(row => row.key),
      })),
    [sections, query],
  )
  return { query, search, groups }
}

/** A row's id in the menu: a kind may stand in several sections, each its own row. */
const rowOf = (category: string, kind: string) => `${category}/${kind}`
const kindOfRow = (row: string) => row.slice(row.indexOf('/') + 1)

type PaletteMenuRowProps = {
  row: string
  lit: boolean
  onPick: (row: string) => void
  /** The pointer moves the lit row, so one row is lit: the one Enter takes. */
  onHover: (row: string) => void
}

/** One node kind in the graph's menu: the shared menu row, with its family's glyph and hue. */
function PaletteMenuRow({ row, lit, onPick, onHover }: PaletteMenuRowProps) {
  const { t } = useTranslation()
  const kind = kindOfRow(row)
  const look = familyLook(kind)
  return (
    // The shared row takes no pointer handler: the move that lights it is read around it, by a
    // box that draws nothing (`contents`).
    <div className="contents" onPointerMove={() => !lit && onHover(row)}>
      <MenuRow
        label={t(`material.nodeKinds.${kind}`)}
        icon={look.icon}
        ink={look.ink}
        lit={lit}
        tip={HINT_RIGHT(t(`material.nodeHints.${kind}`))}
        onSelect={() => onPick(row)}
      />
    </div>
  )
}

/** The lit row kept in sight as the arrows move it, inside the list `box` holds. */
function useLitInSight(chosen: string | undefined) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[data-lit="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  return box
}

type PaletteMenuRowsProps = {
  groups: readonly PaletteGroup[]
  chosen: string | undefined
  onPick: (kind: string) => void
  onHover: (kind: string) => void
}

/**
 * The kinds found, under their family's word, as the menu bar's menus title their groups.
 * Memoised: an edit of the material in front changes none of its rows.
 */
const PaletteMenuRows = memo(function PaletteMenuRows({
  groups,
  chosen,
  onPick,
  onHover,
}: PaletteMenuRowsProps) {
  const { t } = useTranslation()
  const box = useLitInSight(chosen)
  // The words typed change what it lists, and with it whether it scrolls.
  useLayoutEffect(() => {
    if (box.current) markScrolling(box.current)
  }, [box, groups])
  return (
    <div ref={box} className={cn('min-h-0 flex-1 overflow-y-auto', SCROLL_ROOM)} role="menu">
      {groups.map(group => (
        <div key={group.category} className="flex flex-col">
          <span className={cn(PANEL_GROUP_LABEL, 'px-2 pt-2 pb-1')}>
            {t(`material.categories.${group.category}`)}
          </span>
          {group.kinds.map(kind => (
            <PaletteMenuRow
              key={kind}
              row={rowOf(group.category, kind)}
              lit={rowOf(group.category, kind) === chosen}
              onPick={onPick}
              onHover={onHover}
            />
          ))}
        </div>
      ))}
      {groups.length === 0 && <PaletteNothing />}
    </div>
  )
})

/** What the list says when the words typed find no node. */
function PaletteNothing() {
  const { t } = useTranslation()
  return <p className="text-muted m-0 px-2 py-1 text-xs">{t('material.paletteNothing')}</p>
}

/**
 * The node palette as the graph's context menu: every node the engine compiles, by category,
 * found by typing words of its name, of what it does or of its category — under the pointer that
 * opened it, where the node will be placed. The arrows move through the rows found, Enter takes
 * the one lit, Escape closes.
 */
export function MaterialPalette({ kinds, at, onPick, onClose }: MaterialPaletteProps) {
  const { t } = useTranslation()
  const palette = usePaletteSearch(kinds)
  const rows = useMemo(
    () => palette.groups.flatMap(group => group.kinds.map(kind => rowOf(group.category, kind))),
    [palette.groups],
  )
  const lit = useLitRow(rows, true)
  // The graph hands a new `onPick` at each of its renders: the rows are not drawn again for it.
  const picked = useLatest(onPick)
  const pick = useCallback(
    (row: string) => {
      const kind = kindOfRow(row)
      rememberKind(kind)
      picked.current(kind)
    },
    [picked],
  )
  const box = useRef<HTMLDivElement | null>(null)
  // Escape, unless an input method takes it, and a press anywhere else on the page close it.
  useDismiss(onClose, box)
  // Opened to be typed into: the search field takes the keys at once.
  useEffect(() => box.current?.querySelector('input')?.focus(), [])
  // Kept inside the window as `ContextMenu` is, measured before it is drawn: a menu opened by the
  // graph's lower edge would be cut by the panel below it.
  const place = useCallback(
    (node: HTMLDivElement | null): void => {
      box.current = node
      if (!node) return
      const size = node.getBoundingClientRect()
      const x = Math.min(at.x, window.innerWidth - size.width - EDGE)
      const y = Math.min(at.y, window.innerHeight - size.height - EDGE)
      node.style.left = `${Math.max(EDGE, x)}px`
      node.style.top = `${Math.max(EDGE, y)}px`
    },
    [at],
  )

  // Drawn over the page, not in the graph: its panel's overflow would clip it. React still bubbles
  // its events to the graph that opened it, so the presses, keys and double-clicks stop here.
  return createPortal(
    <div
      ref={place}
      role="dialog"
      aria-label={t('material.palette')}
      className={cn(MENU_RAISED, 'fixed z-50 flex max-h-96 w-60 flex-col gap-1 p-1.5')}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onContextMenu={event => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onKeyDown={event => {
        // Escape goes on to `useDismiss`, on the document.
        if (event.key !== 'Escape') event.stopPropagation()
        lit.onKeys(event, pick)
      }}
    >
      <SearchField
        label={t('material.paletteSearch')}
        value={palette.query}
        onChange={next => {
          palette.search(next)
          lit.litFirst()
        }}
        scId="material.palette.search"
        hint={HINT_RIGHT(t('material.paletteSearchHint'))}
      />
      <PaletteMenuRows
        groups={palette.groups}
        chosen={lit.chosen}
        onPick={pick}
        onHover={lit.light}
      />
    </div>,
    document.body,
  )
}
