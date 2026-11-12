import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import type { SkyboxContent, SunSettings } from '@shared/domain/skybox'
import type { Sky } from '@/model/level'
import { gltfOfSkyText, skyFromGltf, SkyboxContentSchema } from '@/model/skybox'
import { fieldsOf, isOn, partsOf } from '@/model/skyParts'
import { panoramaSky, type SkyCube } from './skyLight'

/**
 * What a level's sky is worth to the scene, ADS's `environmentDress.ts`: a file hung on its own is
 * shown as it is, a sky document brings what it says. No engine here: every answer is a value.
 */
export type SkyDress = {
  /** The project path of what hangs, `null` for a sky that names nothing. */
  source: string | null
  adjustments: AdjustmentStack
  sun: SunSettings | null
  /** Multiplies what the backdrop shows and what the sky light gives. */
  intensity: number
  showBackground: boolean
}

/** A picture or a video on its own: no grading, no sun, the strength the scene alone decides. */
export function dressOfFile(path: string): SkyDress {
  return {
    source: path,
    adjustments: NEUTRAL_ADJUSTMENTS,
    sun: null,
    intensity: 1,
    showBackground: true,
  }
}

export function dressOfDocument(sky: SkyboxContent): SkyDress {
  return {
    source: sky.source?.path ?? null,
    adjustments: sky.adjustments,
    sun: sky.sun,
    intensity: sky.environment.intensity,
    showBackground: sky.environment.showBackground,
  }
}

/**
 * The sky `AssetSource.read` answers for `path`: what the open tab holds, as it holds it, or the
 * file's text, which a `.gltf` is to the reader of a game's documents.
 */
export function skyContentOf(read: unknown, path: string): SkyboxContent {
  if (typeof read !== 'string') return SkyboxContentSchema.parse(read)
  return skyFromGltf(gltfOfSkyText(read, path), path)
}

/**
 * The light the dress puts in the scene, as a scene's own lamp. The module's sun, when the level
 * keeps it on, is the one sun: the sky's beside it would light the level twice.
 */
export const dressSun = (sky: Sky, dress: SkyDress | null): SunSettings | null =>
  isOn(partsOf(sky).sun) ? null : (dress?.sun ?? null)

/**
 * What `scene.sky` holds for the level's parts beside a panorama: each part as the level says, and
 * a sky light that is on takes its radiance from the cube. Of that part only what names another
 * source gives way (`panoramaSky`); its other fields stay the level's, its intensity scaled by the
 * dress's rather than replaced. `null` writes the level's parts as they stand.
 */
export function skyLitBy(
  sky: Sky,
  lit: { cube: SkyCube; intensity: number; rotationY: number } | null,
) {
  const parts = partsOf(sky)
  if (!lit || !isOn(parts.skyLight)) return sky
  const fields = fieldsOf(parts.skyLight)
  const own = typeof fields.intensity === 'number' ? fields.intensity : 1
  const { skyLight } = panoramaSky(lit.cube, {
    intensity: own * lit.intensity,
    rotationY: lit.rotationY,
  })
  return { ...parts, skyLight: { ...fields, ...skyLight } }
}

/**
 * The module's state for a reader: a cube's million numbers, said as how many there are. An agent
 * reading the sky reads the fields it can act on.
 */
export function readableSkyState(state: unknown): unknown {
  const told = JSON.stringify(state, (key, value: unknown) =>
    key === 'texels' && ArrayBuffer.isView(value)
      ? `${value.byteLength / Float32Array.BYTES_PER_ELEMENT} numbers`
      : value,
  )
  return told === undefined ? undefined : JSON.parse(told)
}
