import { useMemo } from 'react'
import type { EngineSchema } from '@/engine/engineSchema'
import { mergedSettings } from '@/engine/engineSettings'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import type { Sky, SkyPartName } from '@/model/level'
import { skyAsDrawn } from '@/model/skyDrawn'
import { isOn, partsOf } from '@/model/skyParts'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'

/** What the level and the project have turned on, which decides whether an actor's row can act. */
export type WorldFacts = {
  /** An engine setting of the project and level, its schema's default where neither sets it. */
  setting: (name: string) => unknown
  /** Whether the level's sky holds this part (`mergeModuleParts`: a part left unnamed stays on). */
  skyHas: (part: SkyPartName) => boolean
  /** Whether the project leaves this engine module on (`moduleOn`); none named, always. */
  moduleOn: (name: string | undefined) => boolean
}

const defaults = new WeakMap<EngineSchema, Map<string, unknown>>()

/** Every setting's default, by name: the families hold one flat list of names. */
function defaultsOf(schema: EngineSchema): Map<string, unknown> {
  return cachedOn(
    defaults,
    schema,
    () =>
      new Map(
        [...schema.families.map(family => family.fields), schema.world].flatMap(fields =>
          Object.entries(fields).map(([name, field]): [string, unknown] => [name, field.default]),
        ),
      ),
  )
}

export function worldFacts(
  schema: EngineSchema,
  values: Record<string, unknown> = {},
  sky: Sky = false,
  modules: ProjectModules = undefined,
): WorldFacts {
  const drawn = skyAsDrawn(sky)
  return {
    setting: name => values[name] ?? defaultsOf(schema).get(name),
    skyHas: part => isOn(partsOf(drawn)[part]),
    moduleOn: name => moduleOn(modules, name),
  }
}

/** The facts as the open project and level hold them; a new answer only when a setting changes. */
export function useWorldFacts(schema: EngineSchema | null): WorldFacts | null {
  const project = useProjectStore(state => state.project)
  const settings = useLevelStore(state => state.level?.settings)
  return useMemo(
    () =>
      schema &&
      worldFacts(
        schema,
        mergedSettings(project, settings ? { settings } : null).values,
        settings?.sky,
        project?.modules,
      ),
    [schema, project, settings],
  )
}
