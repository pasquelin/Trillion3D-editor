import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { useProjectModules } from '@/engine/openProjectModules'
import { useProjectStore } from '@/stores/project'
import { gateKey } from '../gates/gate'
import { useGateReasons } from '../gates/gateContext'
import { isShown, type SettingDescriptor } from '../settingDescriptor'
import { SettingRow } from './SettingRow'

/**
 * A run of settings. Used both by a section showing what it owns and by the search showing what
 * it found, so a setting looks the same however it was reached — AI Desktop Studio's `SettingList`.
 * A line that means nothing here (a project's, with none open; one of a module switched off) is
 * left out.
 */
export function SettingList({ descriptors }: { descriptors: readonly SettingDescriptor[] }) {
  const hasProject = useProjectStore(state => state.project !== null)
  const modules = useProjectModules()
  const reasons = useGateReasons()
  const shown = descriptors.filter(descriptor => isShown(descriptor, hasProject, modules))
  return (
    <div className={SETTING_COLUMN}>
      {shown.map(descriptor => (
        <SettingRow
          key={descriptor.path}
          descriptor={descriptor}
          waitsOn={reasons.get(gateKey('line', descriptor.path))}
        />
      ))}
    </div>
  )
}
