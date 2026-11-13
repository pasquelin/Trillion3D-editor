import { z } from 'zod'

/**
 * The part of AI Desktop Studio's `shared/domain/sceneModel.ts` an animation graph reads: where a
 * state's clip comes from, how fast it may play, how long a fade may last and how it moves the
 * body. The scene model itself is the editor's own (`model/level.ts`); only these travel with a
 * `.anim.json`, so they are copied word for word and nothing else is.
 */

/**
 * Where a clip's frames come from.
 *
 * `embedded` is the file the model itself is: the name is the one the GLB spells. `bundled` is a
 * folder shipped beside the app, named by that FOLDER — never by what its clip spells, which is
 * `NlaTrack` on a Tripo rig and nothing at all on Uthana's. `asset` is a clip of the project's
 * own library, reusable by any character.
 */
export type ClipSource =
  | { kind: 'embedded'; name: string }
  | { kind: 'bundled'; name: string; clipIndex?: number }
  | { kind: 'asset'; assetId: string; name: string; clipIndex?: number }

export function isClipIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export const CLIP_SOURCES: readonly ClipSource['kind'][] = ['embedded', 'bundled', 'asset']

/**
 * What a block may be sped up or slowed to. Zero would make it infinitely long, and past four
 * times a motion reads as a glitch rather than as a faster move.
 *
 * Here rather than in the engine that reads it, for the reason `TILES_PER_METRE` is: it bounds
 * what a DOCUMENT may hold, so the registry on this side of the boundary can state it too.
 */
export const CLIP_SPEED = Object.freeze({ min: 0.1, max: 4 })

/** Seconds. Past a second a transition stops reading as one move joining another. */
export const MAX_CLIP_FADE = 1

/** How a clip moves the body: in place, by its own travel, or by its own unless a path carries it.
 *  A retarget's transfer takes the first two (`RetargetRootMotion`), in the same words. */
export const RootMotion = z.enum(['inPlace', 'travel', 'auto'])
export type RootMotion = z.infer<typeof RootMotion>

export const ROOT_MOTIONS = RootMotion.options
