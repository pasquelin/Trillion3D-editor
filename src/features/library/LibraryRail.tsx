import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { UiIcon } from '@/components/UiIcon'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { WindowNavItem } from '@/components/WindowNav/WindowNavItem'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import type { CreatableKind } from '@/features/document/creatable'
import { cn } from '@/helpers/cn'
import { familiesOf, familyKey, templateCount } from './libraryCatalog'

type RailRowProps = {
  label: string
  count: number
  hint: string
  active: boolean
  onSelect: () => void
  icon?: { path: string; ink: string }
  depth?: number
  nested?: ReactNode
}

/** A row of the column: what it shows and how many it holds. */
function RailRow({ label, count, hint, active, onSelect, icon, depth, nested }: RailRowProps) {
  return (
    <WindowNavItem
      active={active}
      depth={depth}
      hint={hint}
      className="gap-2 px-2"
      onSelect={onSelect}
      nested={nested}
    >
      {icon && <UiIcon path={icon.path} size={14} className={cn('shrink-0', icon.ink)} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-muted text-tiny shrink-0 tabular-nums">{count}</span>
    </WindowNavItem>
  )
}

type LibraryRailProps = {
  kinds: readonly CreatableKind[]
  kind: CreatableKind
  /** The family picked; `null` for every family of the kind. */
  family: string | null
  onPick: (kind: CreatableKind, family: string | null) => void
}

/**
 * The families of the kind in front, the column the eye starts from: a family says how many it
 * holds. With several kinds offered, each kind is a row and only the one in front opens, so the
 * column stays short whatever the library holds.
 */
export function LibraryRail({ kinds, kind, family, onPick }: LibraryRailProps) {
  const { t } = useTranslation()

  const families = (shown: CreatableKind, depth?: number) =>
    familiesOf(shown).map(one => (
      <RailRow
        key={one.id}
        label={t(familyKey(one.id))}
        count={one.templates.length}
        hint={t('library.familyHint', {
          family: t(familyKey(one.id)),
          count: one.templates.length,
        })}
        active={shown === kind && one.id === family}
        depth={depth}
        onSelect={() => onPick(shown, one.id)}
      />
    ))

  /** The kind as a whole: every family of it. */
  const whole = (shown: CreatableKind, label: string, rest: Partial<RailRowProps>) => (
    <RailRow
      key={shown}
      label={label}
      count={templateCount(shown)}
      hint={t('library.kindHint', {
        kind: t(`documents.kinds.${shown}`),
        count: templateCount(shown),
      })}
      active={shown === kind && family === null}
      onSelect={() => onPick(shown, null)}
      {...rest}
    />
  )

  if (kinds.length === 1)
    return (
      <WindowNav>
        {whole(kind, t('library.all'), {})}
        {families(kind)}
      </WindowNav>
    )

  return (
    <WindowNav>
      {kinds.map(shown =>
        whole(shown, t(`documents.kinds.${shown}`), {
          icon: { path: KIND_ICON[shown], ink: KIND_INK[shown] },
          nested: shown === kind ? <WindowNav>{families(shown, 1)}</WindowNav> : undefined,
        }),
      )}
    </WindowNav>
  )
}
