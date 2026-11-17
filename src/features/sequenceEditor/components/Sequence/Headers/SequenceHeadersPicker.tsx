import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { foundSections } from '@/components/CategoryPanel/foundSections'
import { Flyout } from '@/components/Flyout'
import { MenuButton } from '@/components/MenuButton'
import { MenuHeading } from '@/components/MenuHeading'
import { MenuRow } from '@/components/MenuRow'
import { SearchField } from '@/components/SearchField'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { markScrolling, SCROLL_ROOM } from '@/helpers/scrollRoom'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { useLitRow } from '@/hooks/useLitRow'
import { useRowHeight } from '@/hooks/useRowHeight'
import { foldForSearch } from '@shared/text'

type SequenceHeadersPick<K extends string> = {
  key: K
  label: string
  hint: string
  /** What a project file looks like, for a menu that lists files. */
  picture?: ReactNode
  /** The words over its group: the rows of a group are listed together, under them. */
  group?: string
  /** Why it cannot be laid now — a track the actor already has —: listed greyed, its tip saying so. */
  taken?: string
}

/**
 * How many rows a menu shows before it scrolls, as an asset field's list does: past them it has a
 * search, which finds a row faster than the eye down a long list.
 */
const SHOWN_ROWS = 12

/** The items by group, in the order each group first comes; a row with none under no heading. */
function groupsOf<K extends string>(items: readonly SequenceHeadersPick<K>[]) {
  const groups = new Map<string, SequenceHeadersPick<K>[]>()
  for (const item of items) {
    const group = item.group ?? ''
    const rows = groups.get(group) ?? []
    rows.push(item)
    groups.set(group, rows)
  }
  return [...groups].map(([title, rows]) => ({ title, rows }))
}

/** A row's tooltip: why it is taken first, then what it lays. */
const rowTip = (item: SequenceHeadersPick<string>) =>
  HINT_RIGHT(item.taken ? `${item.taken} ${item.hint}` : item.hint)

type PickerProps<K extends string> = {
  icon: string
  label: string
  description: string
  items: readonly SequenceHeadersPick<K>[]
  onPick: (key: K) => void
}

/**
 * A header's menu of what it can lay — a track, an animation, a sound, a sequence — that lays the
 * one picked, its rows under the words of their group. Greyed with nothing to offer, its
 * description then saying why. A long one opens on a search (`SequenceHeadersSearch`).
 */
export function SequenceHeadersPicker<K extends string>(props: PickerProps<K>) {
  const { icon, label, description, items, onPick } = props
  if (items.length > SHOWN_ROWS) return <SearchedPicker {...props} />
  const [first] = items
  return (
    <MenuButton
      icon={icon}
      label={label}
      description={description}
      tooltip={TIP_RIGHT}
      variant="header"
      acts
      disabled={items.every(item => item.taken)}
      rowCount={items.length}
      opensOnClick
      // One per row down the headers: going down the column must not raise a menu over each row.
      opensOnHover={false}
      // A menu opens from two rows: one file offered, the press takes it.
      onAct={() => first && !first.taken && onPick(first.key)}
      rows={close =>
        groupsOf(items).map(group => (
          <Fragment key={group.title}>
            {group.title && <MenuHeading label={group.title} />}
            {group.rows.map(item => (
              <MenuRow
                key={item.key}
                label={item.label}
                picture={item.picture}
                disabled={item.taken !== undefined}
                tip={rowTip(item)}
                onSelect={() => {
                  onPick(item.key)
                  close()
                }}
              />
            ))}
          </Fragment>
        ))
      }
    />
  )
}

/**
 * A long menu's button: a press opens its rows under a search, as an asset field opens its list
 * (`AssetFieldList`) — in a flyout of its own, the keys the search's: a menu's own walk would take
 * them to its first row.
 */
function SearchedPicker<K extends string>({
  icon,
  label,
  description,
  items,
  onPick,
}: PickerProps<K>) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  // Stable: the flyout hangs its dismissal listeners off it.
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <ToolButton
        ref={setAnchor}
        icon={icon}
        label={label}
        description={description}
        tooltip={TIP_RIGHT}
        // Its own tip would read as a sentence cut in half beside the rows covering it.
        tipHidden={open}
        variant="header"
        acts
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={items.every(item => item.taken)}
        onClick={() => setOpen(was => !was)}
      />
      {open && (
        <Flyout anchor={anchor} onDismiss={close}>
          <SequenceHeadersSearch label={label} items={items} onPick={onPick} close={close} />
        </Flyout>
      )}
    </>
  )
}

/**
 * A long menu's rows under a search that takes the keys as it opens: the words typed keep the
 * rows holding each of them — in its name, what it does or its group's name —, under their group;
 * the arrows move the lit row, Enter lays it, Escape closes. A row taken is never lit.
 */
function SequenceHeadersSearch<K extends string>({
  label,
  items,
  onPick,
  close,
}: {
  label: string
  items: readonly SequenceHeadersPick<K>[]
  onPick: (key: K) => void
  close: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  // Folded once per list, not once per key typed.
  const sections = useMemo(
    () =>
      groupsOf(items).map(group => ({
        id: group.title,
        rows: group.rows.map(item => ({
          key: item.key,
          item,
          text: foldForSearch(`${item.label} ${item.hint} ${group.title}`),
        })),
      })),
    [items],
  )
  const found = useMemo(() => foundSections(sections, query), [sections, query])
  const free = useMemo(
    () => found.flatMap(({ rows }) => rows.filter(row => !row.item.taken).map(row => row.key)),
    [found],
  )
  const lit = useLitRow(free, true)
  const pick = (key: string) => {
    const item = items.find(one => one.key === key)
    if (!item || item.taken) return
    onPick(item.key)
    close()
  }
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const rowPixels = useRowHeight('control')
  // Opened to be typed into: the search takes the keys at once.
  useEffect(() => box.current?.querySelector('input')?.focus(), [])
  // The words typed change what it lists, and with it whether it scrolls.
  useLayoutEffect(() => {
    if (list.current) markScrolling(list.current)
  }, [found])
  // The lit row kept in sight as the arrows move it.
  useEffect(() => {
    list.current?.querySelector('[data-lit="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [lit.chosen])

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className="flex flex-col gap-1"
      onKeyDown={event => {
        // Escape goes on to the flyout's dismissal; the rest is the search's, not the Sequence editor's.
        if (event.key !== 'Escape') event.stopPropagation()
        lit.onKeys(event, pick)
      }}
    >
      <SearchField
        label={t('sequenceEditor.pickerSearch')}
        value={query}
        onChange={next => {
          setQuery(next)
          lit.litFirst()
        }}
        scId="sequenceEditor.pickerSearch"
        hint={HINT_RIGHT(t('sequenceEditor.pickerSearchHint'))}
      />
      {found.length === 0 ? (
        <p className="text-muted m-0 px-2 py-1 text-xs">{t('sequenceEditor.pickerNothing')}</p>
      ) : (
        <div
          ref={list}
          role="menu"
          aria-label={label}
          className={cn('flex flex-col overflow-y-auto', SCROLL_ROOM)}
          style={{ maxHeight: SHOWN_ROWS * rowPixels }}
        >
          {found.map(({ section, rows }) => (
            <Fragment key={section.id}>
              {section.id && <MenuHeading label={section.id} />}
              {rows.map(({ key, item }) => (
                // The shared row takes no pointer handler: the move that lights it is read around it.
                <div
                  key={key}
                  className="contents"
                  onPointerMove={() => !item.taken && lit.chosen !== key && lit.light(key)}
                >
                  <MenuRow
                    label={item.label}
                    picture={item.picture}
                    disabled={item.taken !== undefined}
                    lit={lit.chosen === key}
                    tip={rowTip(item)}
                    onSelect={() => pick(key)}
                  />
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
