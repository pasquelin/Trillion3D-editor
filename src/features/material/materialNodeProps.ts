import type { TFunction } from 'i18next'
import type { Need } from '@/features/details/fieldNeeds'
import type { GraphNodeDoc } from '@/model/materialAsset'

/**
 * What the engine's graph compiler does with a node's properties (`materials/graph/nodes*.ts`), as
 * Details needs it: which of them mean something for this node, which wait on something the person
 * can do first, and which values each may take. Pure, so what hides or greys a row is what a test
 * reads.
 */

/** The inputs a `const…` property stands in for: `s.inputOr(node, input, property)` reads it unwired. */
const STANDS_FOR: Record<string, readonly string[]> = {
  constA: ['a'],
  constB: ['b'],
  constAlpha: ['alpha'],
  constAmount: ['amount'],
  constPivot: ['pivot'],
  constBaseReflectFraction: ['baseReflectFraction'],
  // A sample reads `uv`, a panner and a rotator their `coordinate`.
  constCoordinate: ['uv', 'coordinate'],
  constExponent: ['exponent'],
  constFilterWidth: ['filterWidth'],
  constMax: ['max'],
  constMin: ['min'],
  constMip: ['mip'],
}

/** The noises that repeat at all (`NoiseOptions.tiling`). */
const TILABLE = new Set(['gradient', 'gradientAlu', 'valueAlu', 'voronoi'])

const wired = (node: GraphNodeDoc, inputs: readonly string[]) =>
  inputs.some(input => node.inputs[input] !== undefined)

/**
 * Whether a property means anything for this node, as the mode it chose stands: a bound its clamp
 * dropped, what a noise of another family reads. A property unknown here does.
 */
export function nodePropMeans(node: GraphNodeDoc, prop: string): boolean {
  const { props } = node
  switch (prop) {
    // `nodesMath.ts`, `clamp`: `min` keeps the low bound alone, `max` the high one.
    case 'constMin':
      return props.mode !== 'max'
    case 'constMax':
      return props.mode !== 'min'
    // `NoiseOptions.quality`: « how many cells `voronoi` searches ».
    case 'quality':
      return props.noiseFunction === 'voronoi'
    case 'tiling':
      return node.kind !== 'noise' || TILABLE.has(String(props.noiseFunction))
    case 'repeatSize':
      return TILABLE.has(String(props.noiseFunction))
    default:
      return true
  }
}

const propRow = (prop: string) => ({ key: `material.props.${prop}` })

/** What a property waits on that the person can do, where it does: greyed until then. */
export function nodePropWaitsOn(node: GraphNodeDoc, prop: string): Need | undefined {
  const { props } = node
  const inputs = STANDS_FOR[prop]
  if (inputs && wired(node, inputs)) return { say: 'wired' }
  switch (prop) {
    // `nodesTexture.ts`: only a `level` or a `bias` read uses it; the computed level ignores it.
    case 'constMip':
      return props.mipMode === 'none' ? { turn: 'change', names: [propRow('mipMode')] } : undefined
    // `nodesInput.ts`, `time`; a wave's period has no such switch.
    case 'period':
      return props.overridePeriod === false
        ? { turn: 'on', names: [propRow('overridePeriod')] }
        : undefined
    // A vector noise's cells repeat, as a noise's lattice does, only when it tiles.
    case 'repeatSize':
    case 'tileSize':
      return props.tiling === true ? undefined : { turn: 'on', names: [propRow('tiling')] }
    // `NoiseOptions.relativeToCamera`: « whether a wired `position` is relative to the camera ».
    case 'relativeToCamera':
      return wired(node, ['position']) ? undefined : { say: 'wirePosition' }
    default:
      return undefined
  }
}

const MIP_MODES = ['none', 'level', 'bias']
/** `SPARSE_MIP_MODES`, `SPARSE_ADDRESS_MODES` of the engine's `nodeSpecs.ts`. */
const SPARSE_MIP_MODES = [...MIP_MODES, 'derivative']
const SPARSE_ADDRESS_MODES = ['clamp', 'wrap', 'mirror']
const CLAMP_MODES = ['clamp', 'min', 'max']

/** The stored words a text property may take where they are this file's; null where it is free. */
export function nodePropChoices(node: GraphNodeDoc, prop: string): readonly string[] | null {
  if (prop === 'mipMode')
    return node.kind === 'sparseVolumeTextureSample' ? SPARSE_MIP_MODES : MIP_MODES
  if (prop === 'address') return SPARSE_ADDRESS_MODES
  if (prop === 'mode') return CLAMP_MODES
  return null
}

const TRACKS: Record<string, { min: number; max: number; step: number }> = {
  // `nodesNoise.ts`, `LEVELS`, clamps it.
  levels: { min: 1, max: 10, step: 1 },
  // `NoiseOptions.quality`: 1 to 4.
  quality: { min: 1, max: 4, step: 1 },
  // `SparseVolumeSampleOptions.attributes`: 0 or 1.
  attributes: { min: 0, max: 1, step: 1 },
}

/** The range of a number the engine bounds: what makes its row a slider. */
export const nodePropTrack = (prop: string) => TRACKS[prop]

/**
 * The word choice `choice` of `prop` is named by, in Details' menu and under a node's title: as
 * written where the bundle has none — a word the engine no longer lists.
 */
export const choiceWord = (t: TFunction, prop: string, choice: string): string =>
  t(`material.choices.${prop}.${choice}`, { defaultValue: choice })
