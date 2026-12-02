import { useTranslation } from 'react-i18next'
import { RailRow, type RailRowProps } from '@/components/WindowNav/RailRow'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import type { CreatableKind } from '@/features/document/creatable'
import { familiesOf, familyKey, templateCount } from './libraryCatalog'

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
