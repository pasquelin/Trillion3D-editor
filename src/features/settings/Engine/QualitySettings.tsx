import { useTranslation } from 'react-i18next'
import { Select } from '@/components/Select'
import { fieldHandle } from '@/components/scHandle'
import { SettingLine } from '@/components/Setting/SettingLine'
import { SettingRestoreButton } from '@/components/Setting/SettingRestoreButton'
import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { Spinner } from '@/components/Spinner'
import { WINDOW_HELP } from '@/components/windowStyles'
import { presetChange } from '@/features/engine/quality'
import { choicesOf, type Choices } from '@/features/shell/unionChoices'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import {
  useDraftValue,
  useSettingsDraft,
  useSettingStaged,
  type DraftTarget,
} from '@/stores/settingsDraft'
import type { Scope } from '../sections'

/** What the engine starts on, and what a group follows until it is given its own level. */
const AUTO = 'auto'
const FOLLOW = 'preset'

/** The draft key and target of one line: the preset, or one group's level. */
function draftOf(scope: Scope, group: string | null): [string, DraftTarget] {
  const target: DraftTarget = {
    action: 'engine.setQuality',
    input: { scope },
    field: group === null ? ['preset'] : ['groups', group],
  }
  return [group === null ? `quality.${scope}.preset` : `quality.${scope}.group.${group}`, target]
}

type LineProps = {
  draft: [string, DraftTarget]
  stored: string
  fallback: string
  title: string
  help: string
  choices: Choices<string>
  /** Staged with the line's own value: the preset puts every group back on it. */
  onStage?: (value: string) => void
}

function QualityLine({ draft, stored, fallback, title, help, choices, onStage }: LineProps) {
  const { t } = useTranslation()
  const [key, target] = draft
  const shown = useDraftValue(key, stored)
  const value = typeof shown === 'string' ? shown : stored
  const staged = useSettingStaged(key)
  const stage = useSettingsDraft(state => state.stage)
  const set = (next: string) => {
    stage(key, { section: 'quality', value: next, target })
    onStage?.(next)
  }
  const id = `setting-${key}`
  return (
    <SettingLine
      title={title}
      labelFor={id}
      staged={staged}
      stagedLabel={t('settings.modified')}
      help={
        <p id={`${id}-help`} className={WINDOW_HELP}>
          {help}
        </p>
      }
    >
      <Select
        id={id}
        data-sc={fieldHandle(key)}
        aria-describedby={`${id}-help`}
        className="w-full max-w-xs"
        value={value}
        onChange={event => set(event.target.value)}
      >
        {choices.options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
      <SettingRestoreButton
        restorable={value !== fallback}
        of={title}
        onRestore={() => set(fallback)}
      />
    </SettingLine>
  )
}

/**
 * The quality, as the quality panel sets it: a preset, then each group on it or on a level of
 * its own. Staged like every other line of the window.
 */
export function QualitySettings({ scope }: { scope: Scope }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const projectQuality = useProjectStore(state => state.project?.engine?.quality)
  const levelQuality = useLevelStore(state => state.level?.settings.engine?.quality)
  const stage = useSettingsDraft(state => state.stage)
  if (!schema) return <Spinner label={t('common.loading')} />

  const quality = (scope === 'project' ? projectQuality : levelQuality) ?? {}
  const { groups } = schema.quality
  const presets = choicesOf(schema.quality.presets, 'quality.preset_', t)
  const levels = choicesOf(schema.quality.levels, 'quality.level_', t)
  const followPreset = (preset: string) => {
    for (const [group, level] of Object.entries(presetChange(groups, preset).groups ?? {})) {
      const [key, target] = draftOf(scope, group)
      stage(key, { section: 'quality', value: level, target })
    }
  }

  return (
    <div className={SETTING_COLUMN}>
      <QualityLine
        draft={draftOf(scope, null)}
        stored={quality.preset ?? AUTO}
        fallback={AUTO}
        title={t('settings.qualityPreset.title')}
        help={t('settings.qualityPreset.help')}
        choices={presets}
        onStage={followPreset}
      />
      {groups.map(group => (
        <QualityLine
          key={group}
          draft={draftOf(scope, group)}
          stored={quality.groups?.[group] ?? FOLLOW}
          fallback={FOLLOW}
          title={t(`quality.group_${group}`)}
          help={t(`quality.group_${group}Hint`)}
          choices={levels}
        />
      ))}
    </div>
  )
}
