import { create } from 'zustand'
import { z } from 'zod'
import { withoutKey } from '@shared/collections'
import { onProjectModules, projectModules } from '@/engine/openProjectModules'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import type { FoliageInstances, FoliagePlacement } from '@/model/foliage'
import { foliageOf } from '@/model/foliageEdits'
import type { Level } from '@/model/level'
import { layersOf } from '@/model/worldEdits'
import { enabledTerrains } from '@/shared/domain/world'
import { useLevelStore } from '@/stores/level'
import { FOLIAGE_BRUSH } from './foliageDefaults'

/**
 * The Foliage mode's working state: the tool, the brush, the filters, which palette types a stroke
 * paints (their checkbox) and which one the Details panel shows, and the instances
 * selected. Nothing here is saved in the level.
 */

/** The Foliage mode's tools that work on a brush or a click. */
export const FoliageTool = z.enum([
  'paint',
  'erase',
  'reapply',
  'single',
  'fill',
  'select',
  'lasso',
])
export type FoliageTool = z.infer<typeof FoliageTool>

/** Single Instance mode: one of each active type, or one type after the other. */
export const SinglePlacement = z.enum(['all', 'cycle'])
export type SinglePlacement = z.infer<typeof SinglePlacement>

/** What Reapply rewrites: the settings a type's Reapply switches turn on. */
export const ReapplyFlag = z.enum([
  'scale',
  'zOffset',
  'alignToNormal',
  'randomYaw',
  'randomPitch',
  'groundSlope',
  'height',
  'landscapeLayers',
  'radius',
  'density',
  'collisionWithWorld',
])
export type ReapplyFlag = z.infer<typeof ReapplyFlag>
export const REAPPLY_FLAGS: readonly ReapplyFlag[] = ReapplyFlag.options

/** Each of `K`, the engine module it is of; one of none absent. */
type ModulesBy<K extends string> = Readonly<Partial<Record<K, string>>>

/**
 * What of the Foliage mode only an engine module gives effect to, by where it is set — a Reapply
 * flag, a stroke's filter, a type's placement field (`FoliagePlacement`'s, kept here beside the
 * flag and the filter that read the same terrains' paint) —: the terrain's for the terrains' paint
 * layers and for landing on them. One table, read by the panel and Details (what is shown), the
 * actions' `module` (what is refused), the stroke (the flags it applies) and the ground's rules
 * (`placementFits`: the fields it leaves out). The scene keeps what is set, and its rule is back
 * with the module.
 */
export const FOLIAGE_MODULES: {
  reapply: ModulesBy<ReapplyFlag>
  filters: ModulesBy<keyof FoliageState['filters']>
  placement: ModulesBy<keyof FoliagePlacement>
} = {
  reapply: { landscapeLayers: 'terrain' },
  filters: { landscape: 'terrain' },
  placement: {
    landscapeLayers: 'terrain',
    minimumLayerWeight: 'terrain',
    exclusionLandscapeLayers: 'terrain',
  },
}

/** A part of `FOLIAGE_MODULES`, read by the names it is set by. */
type ModulePart = Readonly<Partial<Record<string, string>>>

/** The modules the fields `written` names are of, by `part` (`ActionDef.module`). */
export const modulesWritten = (
  part: ModulePart,
  written: Iterable<string> | undefined,
): (string | undefined)[] => [...(written ?? [])].map(field => part[field])

/** The fields of `part` of a module the project switched off (`modules`): given no effect. */
export const fieldsOff = (part: ModulePart, modules: ProjectModules): ReadonlySet<string> =>
  new Set(Object.keys(part).filter(field => !moduleOn(modules, part[field])))

/**
 * The modules of an operation that judges or regrows the instances the scene holds against the
 * ground — Reapply, Resimulate, the invalid ones selected, a snap to the ground —: the terrain's
 * while the open scene holds a terrain, the ground reading none of it while the terrain is off:
 * what stands on it would be judged floating, then removed or moved. What places new instances
 * (Paint, Fill, Single) lands on the ground as the view builds it.
 */
export function groundJudgedModules(): (string | undefined)[] {
  const level = useLevelStore.getState().level
  return [level && enabledTerrains(layersOf(level)).length > 0 ? 'terrain' : undefined]
}

type FoliageState = {
  tool: FoliageTool | null
  /** Types a stroke paints, in palette order. */
  active: readonly string[]
  /** The type whose settings the Details panel shows. */
  current: string | null
  radius: number
  paintDensity: number
  eraseDensity: number
  filters: { landscape: boolean; staticMesh: boolean; translucent: boolean }
  single: SinglePlacement
  /** The next type Cycle Through places. */
  cycle: number
  reapply: readonly ReapplyFlag[]
  /** Selected instances per type, as `column,row,index` keys. */
  selection: Readonly<Record<string, readonly string[]>>
}

export const useFoliageStore = create<FoliageState>(() => ({
  tool: null,
  active: [],
  current: null,
  radius: FOLIAGE_BRUSH.radius.value,
  paintDensity: FOLIAGE_BRUSH.paintDensity.value,
  eraseDensity: FOLIAGE_BRUSH.eraseDensity.value,
  // By default it paints on landscapes and static meshes, never on foliage or translucent surfaces.
  filters: { landscape: true, staticMesh: true, translucent: false },
  single: 'all',
  cycle: 0,
  reapply: [],
  selection: {},
}))

const NOTHING: readonly string[] = []

/**
 * What was selected on each state of a type's cells, as it was left. A selection names slots of
 * one state, and the history gives those states back by identity, as it gives back every foliage
 * edit: each takes its selection with it, so no undo leaves refs on other instances. A state never
 * left is a new one, whose edit says what is selected on it.
 */
const selectedOn = new WeakMap<FoliageInstances, readonly string[]>()

const typesOf = (level: Level | null) => (level ? foliageOf(level).types : [])

useLevelStore.subscribe((state, previous) => {
  if (state.level?.foliage === previous.level?.foliage) return
  // While the foliage is off the store holds no selection and gives none back at an undo: each
  // state keeps what it was left with (the one in front, at the switch below), given back with it.
  if (!moduleOn(projectModules(), 'foliage')) return
  const { selection } = useFoliageStore.getState()
  const now = new Map(typesOf(state.level).map(type => [type.id, type.instances]))
  const was = new Map(typesOf(previous.level).map(type => [type.id, type.instances]))
  for (const [id, instances] of was)
    if (now.get(id) !== instances) selectedOn.set(instances, selection[id] ?? NOTHING)
  let next = selection
  for (const [id, instances] of now) {
    const held = was.get(id) === instances ? undefined : selectedOn.get(instances)
    if (!held) continue
    next = held.length ? { ...next, [id]: held } : withoutKey(next, id)
  }
  if (next !== selection) useFoliageStore.setState({ selection: next })
})

/**
 * The foliage switched off puts its tool down and lets its selection go, as the mode in front falls
 * back to Select (`keepToOfferedMode`): no brush in hand, no handle up over instances no world
 * builds. The brush's settings and the checked types stay, and the selection is kept on the state
 * in front (`selectedOn`): switched on again, each type gets back what was selected on the state it
 * stands at then. Another module's switch changes nothing here.
 */
onProjectModules((modules, was) => {
  const on = moduleOn(modules, 'foliage')
  if (on === moduleOn(was, 'foliage')) return
  const types = typesOf(useLevelStore.getState().level)
  if (on) {
    const back = types.flatMap((type): [string, readonly string[]][] => {
      const held = selectedOn.get(type.instances)
      return held?.length ? [[type.id, held]] : []
    })
    if (back.length > 0) useFoliageStore.setState({ selection: Object.fromEntries(back) })
    return
  }
  const { tool, selection } = useFoliageStore.getState()
  for (const type of types) selectedOn.set(type.instances, selection[type.id] ?? NOTHING)
  if (tool !== null || Object.keys(selection).length > 0)
    useFoliageStore.setState({ tool: null, selection: {} })
})

/** How many instances are selected, every type together. */
export const selectedCount = (state: FoliageState): number =>
  Object.values(state.selection).reduce((sum, keys) => sum + keys.length, 0)
