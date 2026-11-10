import { mdiFolderSearchOutline } from '@mdi/js'
import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FilePicture } from '@/features/content/FilePicture'
import { fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { markScrolling, SCROLL_ROOM } from '@/helpers/scrollRoom'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useLitRow } from '@/hooks/useLitRow'
import { useRowHeight } from '@/hooks/useRowHeight'
import type { Level } from '@/model/level'
import { assetKindOf } from '@/model/project'
import { jsonStrings } from '@/project/references'
import { useLevelStore } from '@/stores/level'
import { Flyout } from '../Flyout'
import { MenuRow } from '../MenuRow'
import { PANEL_GROUP_LABEL } from '../panelStyles'
import { SearchField } from '../SearchField'
import { Separator } from '../Separator'
import {
  foundChoices,
  listRows,
  searchable,
  shownPathOf,
  type AssetChoice,
  type AssetLook,
  type ListRow,
} from './assetChoice'
import type { AssetPress } from './assetPress'
import { recentAssets } from './recentAssets'

/** The row standing for « none »: no path is ever empty. */
const NONE_KEY = ''

/** How many rows the list shows before it scrolls. */
const SHOWN_ROWS = 10

type Row = ListRow | { kind: 'none'; key: string }

const usedOf = new WeakMap<Level, ReadonlySet<string>>()

/** Every string the open scene stores, read once per version of it: the files it already uses. */
function useUsedInScene(): ReadonlySet<string> {
  const level = useLevelStore(state => state.level)
  return useMemo(() => {
    if (!level) return new Set<string>()
    const known = usedOf.get(level)
    if (known) return known
    const used = new Set(jsonStrings(level))
    usedOf.set(level, used)
    return used
  }, [level])
}

/** What a row says of what it stands for: a file's path and kind, a choice's own words. */
function tipOf(choice: AssetChoice, kindWord: (path: string) => string): string {
  if (!choice.file) return choice.hint ?? choice.name
  return `${shownPathOf(choice.id)} · ${kindWord(choice.id)}`
}

type ChoiceRowProps = {
  choice: AssetChoice
  look: AssetLook
  lit: boolean
  checked: boolean
  tip: string
  onPick: (id: string) => void
  onHover: (id: string) => void
}

/** One choice: the shared menu row, with its file's picture or its kind's glyph. */
const ChoiceRow = memo(function ChoiceRow({
  choice,
  look,
  lit,
  checked,
  tip,
  onPick,
  onHover,
}: ChoiceRowProps) {
  const kind = choice.file ? assetKindOf(choice.id) : null
  const pictured = look === 'preview' && choice.file
  return (
    // The shared row takes no pointer handler: the move that lights it is read around it.
    <div className="contents" onPointerMove={() => !lit && onHover(choice.id)}>
      <MenuRow
        label={choice.name}
        picture={pictured ? <FilePicture path={choice.id} /> : undefined}
        icon={pictured ? undefined : kind ? KIND_ICON[kind] : choice.icon}
        ink={kind && !pictured ? fileInk(kind) : undefined}
        tick="one-of"
        checked={checked}
        lit={lit}
        tip={HINT_RIGHT(tip)}
        onSelect={() => onPick(choice.id)}
      />
    </div>
  )
})

export type AssetFieldListProps = {
  anchor: HTMLElement
  /** The field's name: what the list is for. */
  label: string
  choices: readonly AssetChoice[]
  value: string | null
  look: AssetLook
  /** The « none » row, where the field may be emptied. */
  emptyLabel?: string
  /** What was typed on the field that opened it: the search starts with it. */
  initialSearch: string
  /** New files made for the field, at the foot of the list. */
  create: readonly AssetPress[]
  /** The picker window, at the foot of the list. */
  browse?: AssetPress
  /** `null` empties the field. */
  onPick: (id: string | null) => void
  onClose: () => void
}

/**
 * The list an asset field opens: a search on top, focused, the files the scene uses and those
 * picked lately first, then the rest — only the rows on screen are drawn, so twenty thousand files
 * open as fast as twenty —, and at its foot what makes a new file and the picker window. The
 * arrows move the lit row, Enter takes it, typing searches, Escape closes.
 */
export function AssetFieldList({
  anchor,
  label,
  choices,
  value,
  look,
  emptyLabel,
  initialSearch,
  create,
  browse,
  onPick,
  onClose,
}: AssetFieldListProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState(initialSearch)
  const used = useUsedInScene()
  const [recent] = useState(recentAssets)
  const searched = useMemo(() => searchable(choices), [choices])
  const rows = useMemo((): Row[] => {
    const found = listRows(
      foundChoices(searched, query),
      { used, recent },
      {
        used: t('assets.field.usedInScene'),
        recent: t('assets.field.recent'),
        all: t('assets.field.allFiles'),
      },
    )
    // « None » heads the list, and only while nothing is searched: it is no file to find.
    return emptyLabel !== undefined && query.trim() === ''
      ? [{ kind: 'none', key: NONE_KEY }, ...found]
      : found
  }, [emptyLabel, query, recent, searched, t, used])
  const keys = useMemo(() => rows.flatMap(row => (row.kind === 'group' ? [] : [row.key])), [rows])
  const lit = useLitRow(keys, true)
  const { light } = lit
  // Opened on what the field holds, lit and in sight — once, as it opens: then the arrows and the
  // search move it. Opened by a letter typed, the first file found is the one lit.
  const opening = useRef({ value, keys, searching: initialSearch !== '' })
  useEffect(() => {
    const { value: held, keys: listed, searching } = opening.current
    const start = held ?? NONE_KEY
    if (!searching && listed.includes(start)) light(start)
  }, [light])
  const kindWord = (path: string) => t(`content.kinds.${assetKindOf(path)}`)

  const box = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const rowPixels = useRowHeight('control')
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowPixels,
    overscan: 8,
  })
  const litIndex = rows.findIndex(row => row.key === lit.chosen)
  useEffect(() => {
    if (litIndex >= 0) virtualizer.scrollToIndex(litIndex, { align: 'auto' })
  }, [litIndex, virtualizer])
  // The words typed change what it lists, and with it whether it scrolls.
  useLayoutEffect(() => {
    if (scroller.current) markScrolling(scroller.current)
  }, [rows])
  // Opened to be typed into: the search takes the keys at once.
  useEffect(() => box.current?.querySelector('input')?.focus(), [])

  const pick = (key: string) => onPick(key === NONE_KEY ? null : key)
  const foot = [...create, ...(browse ? [{ ...browse, icon: mdiFolderSearchOutline }] : [])]

  return (
    <Flyout anchor={anchor} placement="under" onDismiss={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-label={label}
        className="flex flex-col gap-1"
        onKeyDown={event => {
          // Escape goes on to the flyout's dismissal, on the document.
          if (event.key !== 'Escape') event.stopPropagation()
          lit.onKeys(event, pick)
        }}
      >
        <SearchField
          label={t('assets.field.search')}
          value={query}
          onChange={next => {
            setQuery(next)
            lit.litFirst()
          }}
          scId="assetField.search"
          hint={HINT_RIGHT(t('assets.field.searchHint'))}
        />
        {rows.length === 0 ? (
          <p className="text-muted m-0 px-2 py-1 text-xs">
            {choices.length === 0 ? t('assets.field.noneOfKind') : t('assets.field.nothingFound')}
          </p>
        ) : (
          <div
            ref={scroller}
            role="menu"
            aria-label={label}
            className={cn('relative overflow-y-auto', SCROLL_ROOM)}
            style={{ height: Math.min(rows.length, SHOWN_ROWS) * rowPixels }}
          >
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map(item => {
                const row = rows[item.index]
                if (!row) return null
                return (
                  <div
                    key={row.key}
                    className="absolute inset-x-0 flex flex-col"
                    style={{ top: item.start, height: item.size }}
                  >
                    {row.kind === 'group' ? (
                      <span className={cn(PANEL_GROUP_LABEL, 'flex h-full items-end px-2 pb-1')}>
                        {row.label}
                      </span>
                    ) : row.kind === 'none' ? (
                      <div className="contents" onPointerMove={() => light(NONE_KEY)}>
                        <MenuRow
                          label={emptyLabel ?? ''}
                          tick="one-of"
                          checked={value === null}
                          lit={lit.chosen === NONE_KEY}
                          tip={HINT_RIGHT(t('assets.field.noneHint'))}
                          onSelect={() => pick(NONE_KEY)}
                        />
                      </div>
                    ) : (
                      <ChoiceRow
                        choice={row.choice}
                        look={look}
                        lit={lit.chosen === row.key}
                        checked={row.key === value}
                        tip={tipOf(row.choice, kindWord)}
                        onPick={pick}
                        onHover={light}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {foot.length > 0 && (
          <>
            <Separator orientation="horizontal" className="self-center" />
            {foot.map(press => (
              <MenuRow
                key={press.label}
                label={press.label}
                icon={press.icon}
                tip={HINT_RIGHT(press.hint)}
                onSelect={() => {
                  onClose()
                  press.run()
                }}
              />
            ))}
          </>
        )}
      </div>
    </Flyout>
  )
}
