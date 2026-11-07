import { ownClipsOf, storedClip } from '@/features/character/motionLibrary'
import { isMotionPath } from '@/runtime/animation/motionPath'
import { readMotion } from '@/runtime/animation/motionGlb'
import { projectFs } from '@/stores/project'

/**
 * The clips a Skeletal Animation section may name, as a model actor's Details › Animation names
 * them: the model's own, by name; a motion file of the project, by path; a clip of the editor's
 * library, copied into the project on the way so the exported game carries it.
 */

/** The clip as the section keeps it; a name that is no clip is refused. */
export async function storedSectionClip(actorId: string, clip: string): Promise<string> {
  const stored = await storedClip(actorId, clip)
  if (stored !== null) return stored
  throw new Error(
    `${clip} is neither a clip of the model (model.listClips), a motion file of the project nor a clip of the library (animation.library)`,
  )
}

/** How long a stored clip lasts, in seconds: what a new section runs for by default. */
export async function sectionClipLength(actorId: string, clip: string): Promise<number> {
  if (isMotionPath(clip)) {
    if ((await projectFs().stat(clip))?.kind !== 'file')
      throw new Error(`No motion file at ${clip} (files.list shows the project)`)
    const motion = readMotion(await projectFs().read(clip))
    return motion.clips[0]?.duration ?? 0
  }
  const own = ownClipsOf(actorId).find(one => one.name === clip)
  if (!own)
    throw new Error(
      `The viewport has not loaded ${clip} yet: open the scene and let the model load, or give duration`,
    )
  return own.duration
}
