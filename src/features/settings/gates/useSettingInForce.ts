import { useMemo } from 'react'
import type { EngineSchema } from '@/engine/engineSchema'
import { useLiveQuality } from '@/features/quality/useLiveQuality'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { settingFacts } from './settingFacts'

/** The value of an engine setting, by its name. */
export type SettingInForce = (name: string) => unknown

/**
 * An engine setting's value IN EFFECT over the open level (`settingFacts`), for a row of Details
 * that waits on one: what a quality preset or group writes included, which the project's and the
 * level's own values do not say. `null` until the schema is read.
 */
export function useSettingInForce(schema: EngineSchema | null): SettingInForce | null {
  const project = useProjectStore(state => state.project)
  const settings = useLevelStore(state => state.level?.settings)
  const { state: live } = useLiveQuality()
  const hardwareGroups = live?.hardware?.groups ?? null
  return useMemo(
    () =>
      schema &&
      settingFacts(schema, {
        project,
        level: settings ? { settings } : null,
        staged: {},
        hardwareGroups,
        lines: {},
        editor: {},
      }).setting,
    [schema, project, settings, hardwareGroups],
  )
}
