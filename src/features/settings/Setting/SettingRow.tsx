import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { SettingValue } from '@shared/domain/settingsPath'
import { useDraftValue, useSettingsDraft, useSettingStaged } from '@/stores/settingsDraft'
import type { SettingDescriptor } from '../settingDescriptor'
import { rowModule } from '../sections'
import { helpIdOf } from '@/components/Setting/SettingLine'
import { GateableLine } from './GateableLine'
import { SettingRowControl } from './SettingRowControl'

function asSettingValue(value: unknown): SettingValue | undefined {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : undefined
}

/** The value a setting shows, buffer included, read through its descriptor. */
function useShownValue(descriptor: SettingDescriptor): SettingValue | undefined {
  return asSettingValue(useDraftValue(descriptor.path, descriptor.source.useStored()))
}

/**
 * One setting, rendered from its descriptor alone — AI Desktop Studio's `SettingRow`: its name,
 * what it does in plain words, its control, and — once it differs from the default — a way back.
 */
export const SettingRow = memo(function SettingRow({
  descriptor,
  waitsOn,
}: {
  descriptor: SettingDescriptor
  /** The key of what this line waits on: it is greyed, and takes no change, until it is met. */
  waitsOn: string | undefined
}) {
  const { t } = useTranslation()
  const value = useShownValue(descriptor)
  const staged = useSettingStaged(descriptor.path)
  const stage = useSettingsDraft(state => state.stage)
  const reason = waitsOn === undefined ? null : t(waitsOn)
  const title = t(descriptor.titleKey)
  const write = (next: SettingValue | undefined) => {
    if (reason !== null) return
    stage(descriptor.path, {
      section: descriptor.section,
      module: rowModule(descriptor.module, descriptor.section),
      // What the Output Log names it by, should the value be refused or its module switched off.
      label: title,
      value: next,
      target: descriptor.source.target,
    })
  }

  const { fallback, noDefault } = descriptor.source
  // Two different ideas, and they used to share one affordance: `staged` is "changed, not yet
  // applied", `restorable` is "no longer what it ships with".
  const restorable = !noDefault && value !== fallback

  const id = `setting-${descriptor.path}`
  const describedBy = helpIdOf(id)

  const control = (
    <SettingRowControl
      descriptor={descriptor}
      id={id}
      scId={`setting.${descriptor.path}`}
      describedBy={describedBy}
      value={value}
      onChange={write}
    />
  )

  return (
    <GateableLine
      reason={reason}
      id={id}
      title={title}
      control={control}
      staged={staged}
      stagedLabel={t('settings.modified')}
      help={t(descriptor.helpKey)}
      restorable={restorable}
      onRestore={() => write(fallback)}
    />
  )
})
