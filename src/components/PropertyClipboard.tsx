import { mdiContentCopy, mdiContentPaste, mdiStar, mdiStarOutline } from '@mdi/js'
import { createContext, useContext, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { useContextMenu } from '@/hooks/useContextMenu'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { isVector3, type PropertySpec } from '@shared/domain/propertySpec'
import { closingRow } from './closingRow'
import { ContextMenu } from './ContextMenu'
import { renderMenuRows, type MenuRowSpec } from './menuRows'
import { PropertyFilter } from './propertyFilter'

/** The right-click on a property and on a category: Copy, Paste, and Add to Favorites. */

/** The one property value copied, and the one section: a copy replaces the last. */
const useCopied = create<{
  value: Copied | null
  section: Readonly<Record<string, unknown>> | null
}>(() => ({ value: null, section: null }))

/** A value copied, and the property it came from — what an object pastes back only into. */
type Copied = { name: string; value: unknown }

/**
 * What a row offers its menu: a described field (its spec's choices), or an engine field (the
 * schema's `enum`). The value is JSON, of whatever shape the row draws.
 */
export type ClipboardField<V> = {
  name: string
  value: V
  spec?: PropertySpec
  choices?: readonly unknown[]
  /** The shape of a field holding no value yet — an engine field left to its engine: `number`. */
  shape?: string
}

/**
 * The panel's favourites, where it keeps some — the Details. Absent elsewhere, and the row that
 * would mark one is not offered: a star nothing reads is a control that does nothing.
 */
export type FavouriteScope = {
  has: (property: string) => boolean
  toggle: (property: string) => void
}

export const FavouriteScopeContext = createContext<FavouriteScope | null>(null)

/** The shape a value has, which a row must share to take it: no colour into a mass. */
function shapeOf(value: unknown): string {
  if (isVector3(value)) return 'vector'
  if (Array.isArray(value)) return `list:${value.length}`
  if (typeof value === 'string' && value.startsWith('#')) return 'color'
  if (value !== null && typeof value === 'object') return 'object'
  return typeof value
}

/**
 * Whether `field` can take `copied`: the same shape, one of its choices for a closed list, and an
 * object only from the property of the same name — two structures alike in shape alone are not
 * one thing.
 */
export function pastable<V>(
  field: ClipboardField<V>,
  copied: Copied | null,
): copied is { name: string; value: V } {
  const shape = field.value === undefined && field.shape ? field.shape : shapeOf(field.value)
  if (copied === null || shapeOf(copied.value) !== shape) return false
  if (shape === 'object' && copied.name !== field.name) return false
  if (field.choices) return field.choices.includes(copied.value)
  const spec = field.spec
  return (
    spec?.control !== 'choice' ||
    (typeof copied.value === 'string' && spec.options.includes(copied.value))
  )
}

/** What of a copied section a section of `fields` takes: the same names, of the same shapes. */
export function pastableSection<V>(
  fields: readonly ClipboardField<V>[],
  copied: Readonly<Record<string, unknown>> | null,
): Record<string, V> {
  if (!copied) return {}
  return Object.fromEntries(
    fields.flatMap(field => {
      const one = { name: field.name, value: copied[field.name] }
      return one.value !== undefined && pastable(field, one) ? [[field.name, one.value]] : []
    }),
  )
}

/**
 * A row's right-click: a menu at the pointer, unless a narrower row answered it already. Its rows
 * are built once it opens — a panel draws some 300 rows, closed, and reads the copy only then.
 */
function ClipboardMenu({ rows, children }: { rows: () => MenuRowSpec[]; children: ReactNode }) {
  const menu = useContextMenu()
  const open = (event: MouseEvent) => {
    // The row answers before its section: a right-click opens one menu, the nearest.
    event.stopPropagation()
    menu.open(event)
  }
  return (
    // `contents`: the row stays a child of the section's column, its gap and its gauge intact.
    <div className="contents" onContextMenu={open}>
      {children}
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(rows(), menu.close)}
        </ContextMenu>
      )}
    </div>
  )
}

/**
 * One described property's menu. The paste is the field's own change, so it is the action, and
 * the undo step, that typing the value would have been.
 */
export function PropertyClipboard<V>({
  field,
  property,
  onChange,
  children,
}: {
  field: ClipboardField<V>
  /** `section.field`: what a favourite is remembered by. */
  property: string
  onChange: (value: V) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const favourites = useContext(FavouriteScopeContext)
  const filter = useContext(PropertyFilter)
  const favourite = favourites?.has(property) === true
  const rows = (): MenuRowSpec[] => {
    const copied = useCopied.getState().value
    const fits = pastable(field, copied)
    return [
      closingRow(
        {
          key: 'copy',
          icon: mdiContentCopy,
          label: t('details.copyProperty'),
          tip: HINT_RIGHT(t('details.copyPropertyHint')),
        },
        () => {
          useCopied.setState({ value: { name: field.name, value: field.value } })
          // Best effort: the page may not be allowed the system clipboard, the copy holds anyway.
          void navigator.clipboard?.writeText(JSON.stringify(field.value)).catch(() => undefined)
        },
      ),
      closingRow(
        {
          key: 'paste',
          icon: mdiContentPaste,
          label: t('details.pasteProperty'),
          tip: HINT_RIGHT(t(fits ? 'details.pastePropertyHint' : 'details.pastePropertyNone')),
          disabled: !fits,
        },
        () => {
          if (pastable(field, copied)) onChange(copied.value)
        },
      ),
      ...(favourites
        ? [
            closingRow(
              {
                key: 'favourite',
                icon: favourite ? mdiStar : mdiStarOutline,
                label: t(favourite ? 'details.unfavourite' : 'details.favourite'),
                tip: HINT_RIGHT(t(favourite ? 'details.unfavouriteHint' : 'details.favouriteHint')),
              },
              () => favourites.toggle(property),
            ),
          ]
        : []),
    ]
  }
  const body = <ClipboardMenu rows={rows}>{children}</ClipboardMenu>
  // In the favourites view a favourite lets its lines through, the words still to answer.
  if (!favourite || !filter?.favourites) return body
  return <PropertyFilter value={{ ...filter, favourites: false }}>{body}</PropertyFilter>
}

/**
 * A described section's menu, on its heading and its gaps: its values copied together, and pasted
 * together — the names it shares with them, of the same shapes — in one change, so one undo step.
 */
export function SectionClipboard<V>({
  fields,
  onPatch,
  children,
}: {
  fields: readonly ClipboardField<V>[]
  onPatch: (values: Record<string, V>) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const rows = (): MenuRowSpec[] => {
    const taken = pastableSection(fields, useCopied.getState().section)
    const some = Object.keys(taken).length > 0
    return [
      closingRow(
        {
          key: 'copySection',
          icon: mdiContentCopy,
          label: t('details.copySection'),
          tip: HINT_RIGHT(t('details.copySectionHint')),
        },
        () =>
          useCopied.setState({
            section: Object.fromEntries(fields.map(field => [field.name, field.value])),
          }),
      ),
      closingRow(
        {
          key: 'pasteSection',
          icon: mdiContentPaste,
          label: t('details.pasteSection'),
          tip: HINT_RIGHT(t(some ? 'details.pasteSectionHint' : 'details.pasteSectionNone')),
          disabled: !some,
        },
        () => {
          if (some) onPatch(taken)
        },
      ),
    ]
  }
  return <ClipboardMenu rows={rows}>{children}</ClipboardMenu>
}
