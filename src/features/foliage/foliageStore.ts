import { create } from 'zustand'
import { z } from 'zod'
import { withoutKey } from '@shared/collections'
import type { FoliageInstances } from '@/model/foliage'
import { foliageOf } from '@/model/foliageEdits'
import type { Level } from '@/model/level'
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

useLevelStore.subscribe((state, previous) => {
  if (state.level?.foliage === previous.level?.foliage) return
  const { selection } = useFoliageStore.getState()
  const types = (level: Level | null) => (level ? foliageOf(level).types : [])
  const now = new Map(types(state.level).map(type => [type.id, type.instances]))
  const was = new Map(types(previous.level).map(type => [type.id, type.instances]))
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

/** How many instances are selected, every type together. */
export const selectedCount = (state: FoliageState): number =>
  Object.values(state.selection).reduce((sum, keys) => sum + keys.length, 0)
