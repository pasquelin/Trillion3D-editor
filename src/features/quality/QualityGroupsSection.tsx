import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { choicesOf } from '@/features/shell/unionChoices'
import { HINT_LEFT } from '@/helpers/tooltip'
import { changesText, drivesText } from './qualityReading'
import type { QualitySection } from './qualitySection'

/** The level a group takes when it follows the preset rather than holding one of its own. */
const FOLLOW = 'preset'

/**
 * The scalability groups, one row each: follow the preset, or hold a level of one's own until a
 * preset is chosen again (`presetChange`). A row's tooltip says what the group changes and costs,
 * what the level in hand changes of it, and which of the engine's settings it drives — the last
 * two read from the engine.
 */
export function QualityGroupsSection({ section }: { section: QualitySection }) {
  const { t } = useTranslation()
  const { schema, quality, live, levels, words } = section
  const choices = choicesOf(schema.quality.levels, 'quality.level_', t)

  return (
    <PropertySection
      title={t('quality.groups')}
      description={t('quality.groupsHint')}
      scId="quality.groups"
    >
      {schema.quality.groups.map(group => {
        const value = quality.groups?.[group] ?? FOLLOW
        // What the engine draws the group at now: the preset's level when the group follows it.
        const drawn = live?.groups[group] ?? (value === FOLLOW ? null : value)
        const hint = [
          t(`quality.group_${group}Hint`),
          choices.hintOf(value),
          value === FOLLOW && drawn
            ? t('quality.followsAt', { level: t(`quality.level_${drawn}`) })
            : '',
          drawn ? changesText(schema, levels, group, drawn, words) : '',
          drivesText(schema, levels, group, words),
        ]
        return (
          <SelectField
            key={group}
            label={t(`quality.group_${group}`)}
            value={value}
            options={choices.options.map(option =>
              option.value === FOLLOW && drawn
                ? {
                    ...option,
                    label: t('quality.level_presetAt', { level: t(`quality.level_${drawn}`) }),
                  }
                : option,
            )}
            hint={HINT_LEFT(hint.filter(Boolean).join(' '))}
            scId={`quality.group.${group}`}
            onChange={level => section.set({ groups: { [group]: level } })}
          />
        )
      })}
    </PropertySection>
  )
}
