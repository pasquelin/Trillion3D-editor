import { useTranslation } from 'react-i18next'
import { SettingStagedDot } from '@/components/Setting/SettingStagedDot'
import { WindowNavItem } from '@/components/WindowNav/WindowNavItem'
import { useSettingsDraft, type StagedSetting } from '@/stores/settingsDraft'
import type { SettingsSection } from '../sections'

/** Whether anything under a section is staged — its own settings, or a sub-section's. */
function sectionIsStaged(
  staged: Readonly<Record<string, StagedSetting>>,
  section: SettingsSection,
): boolean {
  const ids: string[] = [section.id, ...section.children.map(child => child.id)]
  return Object.values(staged).some(entry => ids.includes(entry.section))
}

export function SettingsWindowNavigationEntry({
  section,
  depth,
  selected,
  onSelect,
}: {
  section: SettingsSection
  depth: number
  selected: string
  onSelect: (id: SettingsSection['id']) => void
}) {
  const { t } = useTranslation()
  const active = selected === section.id
  // A section is marked when anything under it is staged, sub-sections included: the change
  // would otherwise be invisible from a tree the user has navigated away from.
  const staged = useSettingsDraft(state => sectionIsStaged(state.staged, section))

  return (
    <WindowNavItem
      active={active}
      hint={t(staged ? 'settings.sectionStagedHint' : 'settings.sectionHint')}
      onSelect={() => onSelect(section.id)}
      depth={depth}
      className="gap-1.5 pr-3"
      nested={
        section.children.length > 0 && (
          <ul className="m-0 list-none p-0">
            {section.children.map(child => (
              <SettingsWindowNavigationEntry
                key={child.id}
                section={child}
                depth={depth + 1}
                selected={selected}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )
      }
    >
      {t(section.labelKey)}
      {/* The ink only: on a selected entry the column is painted `bg-primary` itself. */}
      <SettingStagedDot
        staged={staged}
        label={t('settings.modified')}
        className={active ? 'bg-primary-content' : undefined}
      />
    </WindowNavItem>
  )
}
