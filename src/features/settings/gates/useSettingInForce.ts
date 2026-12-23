import { useMemo } from 'react'
import { useLiveQuality } from '@/features/quality/useLiveQuality'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { gateKey, gateReasons } from './gate'
import { settingFacts, type SettingFacts } from './settingFacts'
import { GATES } from './tables'

/** The value of an engine setting, by its name. */
export type SettingInForce = (name: string) => unknown

/** What the engine settings of the open level amount to, `null` until the schema is read. The same
 *  object until one changes. */
function useFactsInForce(): SettingFacts | null {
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
    })
  }, [schema, project, engine, hardwareGroups])
}

/**
 * An engine setting's value IN EFFECT over the open level (`settingFacts`), for a row of Details
 * that waits on one: what a quality preset or group writes included, which the project's and the
 * level's own values do not say. `null` until the schema is read. The same reader until an engine
 * setting changes: the memoised rows that read it are not redrawn by the scene's other settings.
 */
export const useSettingInForce = (): SettingInForce | null => useFactsInForce()?.setting ?? null

/**
 * What each engine setting of `names` shown in Details waits on, by the key of its sentence: the
 * settings window's own tables. For settings that wait on other settings alone — nothing here reads
 * the scene's content. `names`, the same array at every render.
 */
export function useSettingWaits(names: readonly string[]): Readonly<Record<string, string>> {
  const facts = useFactsInForce()
  return useMemo(() => {
    if (!facts) return {}
    const reasons = gateReasons(GATES, facts)
    return Object.fromEntries(
      names.flatMap(name => {
        const reason = reasons.get(gateKey('settings', name))
        return reason === undefined ? [] : [[name, reason]]
      }),
    )
  }, [facts, names])
}
