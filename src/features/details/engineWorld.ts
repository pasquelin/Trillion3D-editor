import { useMemo } from 'react'
import type { EngineSchema } from '@/engine/engineSchema'
import { mergedSettings } from '@/engine/engineSettings'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { holdsTerrainPaint } from '@/features/foliage/foliageWaits'
import { growsBlades, growsClearingBlades, type GrassType } from '@/model/foliage'
import type { Level, Sky, SkyPartName } from '@/model/level'
import { skyAsDrawn } from '@/model/skyDrawn'
import { isOn, partsOf } from '@/model/skyParts'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'

/** What the level and the project have turned on, which decides whether an actor's row can act. */
export type WorldFacts = {
  /** An engine setting of the project and level, its schema's default where neither sets it. */
  setting: (name: string) => unknown
  /**
   * Whether the level's sky holds this part (`mergeModuleParts`: a part left unnamed stays on);
   * none while the project switches the sky module off, whatever the level keeps of it.
   */
  skyHas: (part: SkyPartName) => boolean
  /** Whether the project leaves this engine module on (`moduleOn`); none named, always. */
  moduleOn: (name: string | undefined) => boolean
  /**
   * While the project switches the sky module off, the key of what a row waiting on the sky says
   * instead of the part to turn on, which no surface shows then: the module, and where it comes
   * back on. Undefined while the sky is on.
   */
  skyOffReason: string | undefined
  /**
   * Whether the scene's grass grows blades (`bladesField.ts`): a grass type on with a variety of
   * them over a terrain that paints (`bladesGrowIn`), none while the project switches the terrain
   * off (`landscapeBuilt`). What an object does to the grass under it changes the image then alone
   * (`undersideObjects.ts`).
   */
  bladesGrow: boolean
  /**
   * Whether some of those blades clear under the fixed objects (`clearUnderObjects`): an object's
   * `auto` and its mobility change the grass then alone (`undersideObjects.ts`, `modeOf`).
   */
  bladesClearUnderObjects: boolean
}

/** The module the grass grows in (`landscapeModule.ts`): none of it while it is off. */
const TERRAIN_MODULE = 'terrain'

/** The module the sky's facts are of (`projectModules.ts`): none of them while it is off. */
const SKY_MODULE = 'sky'

/** What a row waiting on the sky says while its module is off (`WorldFacts.skyOffReason`). */
const SKY_OFF_REASON = 'modules.off.skyRows'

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
  grassGrowsBlades = false,
  grassClearsUnderObjects = false,
): WorldFacts {
  // The level keeps its sky saved while the module is off; the world then draws none of it.
  const skyOn = moduleOn(modules, SKY_MODULE)
  const drawn = skyAsDrawn(skyOn ? sky : false)
  const bladesGrow = grassGrowsBlades && moduleOn(modules, TERRAIN_MODULE)
  return {
    setting: name => values[name] ?? defaultsOf(schema).get(name),
    skyHas: part => isOn(partsOf(drawn)[part]),
    moduleOn: name => moduleOn(modules, name),
    skyOffReason: skyOn ? undefined : SKY_OFF_REASON,
    bladesGrow,
    bladesClearUnderObjects: bladesGrow && grassClearsUnderObjects,
  }
}

/**
 * Whether `level`'s grass grows blades (`bladesOptions`): a type that grows them (`growsBlades`, or
 * those `grows` asks for), over a terrain that paints — the fact the grass rows wait on
 * (`holdsTerrainPaint`).
 */
export const bladesGrowIn = (
  level: Level | null,
  grows: (type: GrassType) => boolean = growsBlades,
): boolean =>
  level !== null && (level.foliage?.grass?.some(grows) ?? false) && holdsTerrainPaint(level)

/** The facts as the open project and level hold them; a new answer only when a setting changes,
 *  or whether the grass grows blades, and ones that clear under objects (`bladesGrowIn`): not at
 *  each edit of the grass. */
export function useWorldFacts(schema: EngineSchema | null): WorldFacts | null {
  const project = useProjectStore(state => state.project)
  const settings = useLevelStore(state => state.level?.settings)
  const blades = useLevelStore(state => bladesGrowIn(state.level))
  const clearing = useLevelStore(state => bladesGrowIn(state.level, growsClearingBlades))
  return useMemo(
    () =>
      schema &&
      worldFacts(
        schema,
        mergedSettings(project, settings ? { settings } : null).values,
        settings?.sky,
        project?.modules,
        blades,
        clearing,
      ),
    [schema, project, settings, blades, clearing],
  )
}
