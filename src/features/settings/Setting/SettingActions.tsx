import { useTranslation } from 'react-i18next'
import { SettingActionLine } from '@/components/Setting/SettingActionLine'
import { actionsIn } from '../registry'
import type { SettingsSectionId } from '../sections'

/** The lines of a section that act rather than hold a value — AI Desktop Studio's `SettingActions`. */
export function SettingActions({ section }: { section: SettingsSectionId }) {
  const { t } = useTranslation()
  const actions = actionsIn(section)

  if (actions.length === 0) return null

  return (
    <div>
      {actions.map(action => (
        <SettingActionLine
          key={action.id}
          title={t(action.titleKey)}
          help={t(action.helpKey)}
          button={t(action.buttonKey)}
          onRun={action.run}
        />
      ))}
    </div>
  )
}
