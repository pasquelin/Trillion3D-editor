import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { isLocalPage } from '@/mcp/bridgeClient'
import { useProjectStore } from '@/stores/project'
import { gateKey } from '../gates/gate'
import { useGateReasons } from '../gates/gateContext'
import { isShown, type SettingDescriptor } from '../settingDescriptor'
import { SettingRow } from './SettingRow'

/**
 * A run of settings. Used both by a section showing what it owns and by the search showing what
 * it found, so a setting looks the same however it was reached — AI Desktop Studio's `SettingList`.
 * A line that means nothing here (a project's, with none open) is left out.
 */
export function SettingList({ descriptors }: { descriptors: readonly SettingDescriptor[] }) {
  const hasProject = useProjectStore(state => state.project !== null)
  const reasons = useGateReasons()
  const shown = descriptors.filter(descriptor =>
    isShown(descriptor, { hasProject, local: isLocalPage() }),
  )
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
