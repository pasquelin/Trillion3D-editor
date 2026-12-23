import { useMemo } from 'react'
import { useLiveQuality } from '@/features/quality/useLiveQuality'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { settingFacts } from './settingFacts'

/** The value of an engine setting, by its name. */
export type SettingInForce = (name: string) => unknown

/**
 * An engine setting's value IN EFFECT over the open level (`settingFacts`), for a row of Details
 * that waits on one: what a quality preset or group writes included, which the project's and the
 * level's own values do not say. `null` until the schema is read. The same reader until an engine
 * setting changes: the memoised rows that read it are not redrawn by the scene's other settings.
 */
export function useSettingInForce(): SettingInForce | null {
  const schema = useEngineSchema()
  const project = useProjectStore(state => state.project)
  const engine = useLevelStore(state => state.level?.settings.engine)
  const { state: live } = useLiveQuality()
  const hardwareGroups = live?.hardware?.groups ?? null
  return useMemo(() => {
    if (!schema) return null
    // Read when an engine setting changes: no other setting of the scene weighs on `setting`.
    const settings = useLevelStore.getState().level?.settings
    return settingFacts(schema, {
      project,
      level: settings ? { settings: { ...settings, engine } } : null,
      staged: {},
      hardwareGroups,
      lines: {},
      editor: {},
    }).setting
  }, [schema, project, engine, hardwareGroups])
}
