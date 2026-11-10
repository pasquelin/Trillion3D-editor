import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuHeading } from '../MenuHeading'
import { MenuRow } from '../MenuRow'
import { Separator } from '../Separator'
import type { ToggleMenuProps } from '../ToggleMenu/ToggleMenu'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import type { ToolSections } from './toolSections'

/**
 * One mode of a mode menu. Plain, one row; its column in sections (`ToolSections`), its name is a
 * heading over one row per section, each entering the mode on it, then a rule.
 */
type MenuMode<M extends string> = { id: M; name: string } & (
  { icon: string; hint: string; sections?: undefined } | { sections: ToolSections }
)

type SectionMenuInput<M extends string> = {
  modes: readonly MenuMode<M>[]
  /** The mode on, and the section its column shows (`sectionShown`). */
  mode: M
  section: string | undefined
  /** The menu's accessible name, translated. */
  label: string
  /** Enters a mode, on a section for one in sections. */
  pick: (mode: M, section?: string) => void
}

/**
 * A mode menu of one level, from each mode's sections: what its `ToggleMenu` draws. The value
 * names a mode in sections with its section — « Paysage · Gérer » —, any other mode by its name.
 */
export function useSectionMenu<M extends string>({
  modes,
  mode,
  section,
  label,
  pick,
}: SectionMenuInput<M>): Pick<ToggleMenuProps, 'value' | 'widest' | 'rowCount' | 'rows'> {
  const { t } = useTranslation()
  const reading = (name: string, labelKey: string): string =>
    t('viewport.modeSection', { mode: name, section: t(labelKey) })
  // Every reading the value may take: each plain mode's name, each section's.
  const readings = modes.flatMap(one =>
    one.sections ? one.sections.list.map(each => reading(one.name, each.labelKey)) : [one.name],
  )
  const on = modes.find(one => one.id === mode)
  const named = on?.sections?.list.find(each => each.id === section)

  return {
    value: on && named ? reading(on.name, named.labelKey) : (on?.name ?? ''),
    widest: widestOf(readings),
    rowCount: readings.length,
    rows: close => (
      <div role="menu" aria-label={label} className="flex flex-col">
        {modes.map((one, at) => {
          const choose = (picked?: string) => {
            pick(one.id, picked)
            close()
          }
          if (one.sections === undefined)
            return (
              <MenuRow
                key={one.id}
                label={one.name}
                icon={one.icon}
                checked={one.id === mode}
                tick="one-of"
                tip={HINT_RIGHT(one.hint)}
                onSelect={() => choose()}
              />
            )
          return (
            <Fragment key={one.id}>
              <MenuHeading label={one.name} />
              {one.sections.list.map(each => (
                <MenuRow
                  key={each.id}
                  label={t(each.labelKey)}
                  icon={each.icon}
                  checked={one.id === mode && each.id === section}
                  tick="one-of"
                  tip={HINT_RIGHT(t(each.descriptionKey))}
                  onSelect={() => choose(each.id)}
                />
              ))}
              {at < modes.length - 1 && (
                <Separator orientation="horizontal" className="self-center" />
              )}
            </Fragment>
          )
        })}
      </div>
    ),
  }
}
