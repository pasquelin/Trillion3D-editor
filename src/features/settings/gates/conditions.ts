import type { SkyPartName } from '@/model/level'
import type { SceneContentFact } from './sceneContent'
import type { SettingFacts } from './settingFacts'

/**
 * The words a gate is written in: one setting's value, a sky part, a line of the window, and the
 * three ways to join them. A small vocabulary on purpose: a table reads as the engine's own guard
 * reads, and each one can be checked against its proof (`docs/fr/regles-panneaux.md`, rule 9).
 */

type Value = string | number | boolean | null

/** What a value has to be. Plain data, so a table can be read and checked without running it. */
export type Test =
  { equals: Value } | { above: number } | { below: number } | { among: readonly Value[] }

/** A fact of the editor no setting holds. Named here so a table cannot misspell one. */
export type EditorFact =
  /** The surface snap is armed in the viewport's snap bar. */
  | 'surfaceSnapArmed'
  /** Something is selected in the level. */
  | 'hasSelection'
  /** The snap bar's speed holds for the viewport's visit. */
  | 'sessionFlySpeed'

export type Condition =
  /** An engine setting in effect: project, level over it, quality's writes (`settingFacts`). */
  | { setting: string; is: Test }
  /** A compiler default of the project (`partitionScheme`), by a dotted path into objects. */
  | { compiler: string; is: Test }
  /** A field of the physics world. */
  | { physics: string; is: Test }
  /** A line of the window's own registry (`debug.stats`). */
  | { line: string; is: Test }
  /** The level's sky holds this part, as the engine is given it (`skyAsDrawn`). */
  | { skyPart: SkyPartName }
  /** A field of a sky part in Details, its default where the part holds none. */
  | { skyField: readonly [part: SkyPartName, field: string]; is: Test }
  /**
   * One light of the air holds all these fields: the sky's sun, or a directional lamp of the scene,
   * which lights the air too (`scene/light/atmosphereSun.ts`). A new project's level has the lamp.
   */
  | { airLight: Readonly<Record<string, Test>> }
  /** A value of the level's post-process, by a dotted path (`bloom.method`). */
  | { post: string; is: Test }
  /** The scene holds this content (`sceneContent.ts`): a light function, a first-person object. */
  | { scene: SceneContentFact }
  /** « Adaptative » in the Quality panel: the frame budget steers the resolution. */
  | { resolutionDynamic: true }
  | { editor: EditorFact }
  | { all: readonly Condition[] }
  | { any: readonly Condition[] }
  | { not: Condition }

export const on = (setting: string): Condition => ({ setting, is: { equals: true } })
export const off = (setting: string): Condition => ({ setting, is: { equals: false } })
export const equals = (setting: string, value: Value): Condition => ({
  setting,
  is: { equals: value },
})
export const differs = (setting: string, value: Value): Condition => ({
  not: equals(setting, value),
})
export const among = (setting: string, values: readonly Value[]): Condition => ({
  setting,
  is: { among: values },
})
export const above = (setting: string, limit: number): Condition => ({
  setting,
  is: { above: limit },
})
export const below = (setting: string, limit: number): Condition => ({
  setting,
  is: { below: limit },
})
/** Written from the opposite test, so that a value that is no number reads as neither. */
export const atLeast = (setting: string, limit: number): Condition => ({
  any: [above(setting, limit), equals(setting, limit)],
})
export const atMost = (setting: string, limit: number): Condition => ({
  any: [below(setting, limit), equals(setting, limit)],
})

export const all = (...conditions: readonly Condition[]): Condition => ({ all: conditions })
export const any = (...conditions: readonly Condition[]): Condition => ({ any: conditions })
export const not = (condition: Condition): Condition => ({ not: condition })

export const skyPart = (part: SkyPartName): Condition => ({ skyPart: part })
/** A sky part's field, a switch that is on unless another test is named. */
export const skyField = (
  part: SkyPartName,
  field: string,
  is: Test = { equals: true },
): Condition => ({ skyField: [part, field], is })
export const airLight = (fields: Readonly<Record<string, Test>>): Condition => ({
  airLight: fields,
})
export const scene = (fact: SceneContentFact): Condition => ({ scene: fact })
export const post = (path: string, is: Test): Condition => ({ post: path, is })
export const compiler = (path: string, is: Test): Condition => ({ compiler: path, is })
export const physics = (name: string, is: Test): Condition => ({ physics: name, is })
export const lineIs = (path: string, is: Test): Condition => ({ line: path, is })
export const lineOn = (path: string): Condition => lineIs(path, { equals: true })
export const resolutionDynamic: Condition = { resolutionDynamic: true }
export const editor = (fact: EditorFact): Condition => ({ editor: fact })

function passes(value: unknown, test: Test): boolean {
  if ('equals' in test) return value === test.equals
  if ('among' in test) return test.among.some(one => one === value)
  if (typeof value !== 'number') return false
  return 'above' in test ? value > test.above : value < test.below
}

/** Whether the condition reads a fact of the sky: a part, a part's field, a lamp of its air. */
export function readsSky(condition: Condition): boolean {
  if ('all' in condition) return condition.all.some(readsSky)
  if ('any' in condition) return condition.any.some(readsSky)
  if ('not' in condition) return readsSky(condition.not)
  return 'skyPart' in condition || 'skyField' in condition || 'airLight' in condition
}

/**
 * Whether the condition holds. What belongs to a scene passes with no level open: there is no sky
 * to turn on, and a row greyed for it would send the person to a screen with nothing on it.
 */
export function holds(condition: Condition, facts: SettingFacts): boolean {
  if ('all' in condition) return condition.all.every(one => holds(one, facts))
  if ('any' in condition) return condition.any.some(one => holds(one, facts))
  if ('not' in condition) return !holds(condition.not, facts)
  if ('setting' in condition) return passes(facts.setting(condition.setting), condition.is)
  if ('compiler' in condition) return passes(facts.compiler(condition.compiler), condition.is)
  if ('physics' in condition) return passes(facts.physics(condition.physics), condition.is)
  if ('line' in condition) return passes(facts.line(condition.line), condition.is)
  if ('resolutionDynamic' in condition) return facts.dynamicResolution
  if ('editor' in condition) return facts.editor(condition.editor)
  if (!facts.hasLevel) return true
  if ('skyPart' in condition) return facts.skyHas(condition.skyPart)
  if ('skyField' in condition)
    return passes(facts.skyField(condition.skyField[0], condition.skyField[1]), condition.is)
  if ('airLight' in condition) {
    const asked = Object.entries(condition.airLight)
    return facts.airLights.some(light => asked.every(([field, is]) => passes(light(field), is)))
  }
  if ('scene' in condition) return facts.scene(condition.scene)
  return passes(facts.post(condition.post), condition.is)
}
