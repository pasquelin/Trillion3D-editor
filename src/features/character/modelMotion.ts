import type { Action, Clip, Mixer, ModelBone, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { onceByKey } from '@/helpers/onceByKey'
import type { AssetSource } from '@/runtime/build'
import { loadedIn } from '@/runtime/animation/modelAnimator'
import {
  clipListOf,
  createMotionLibrary,
  forgetRest,
  engineClipOf,
  meshNamesOf,
  motionClipOf,
  skeletonOf,
  type LoadedModelLike,
} from '@/runtime/animation/modelClips'
import type { Motion, MotionBone, MotionClip } from '@/runtime/animation/motion'
import { readModelMotion } from '@/runtime/animation/motionGlb'
import {
  bodyFitOf,
  fitOf,
  retargetClip,
  type RetargetFit,
  type RetargetProfiles,
  type RetargetRootMotion,
} from '@/runtime/animation/retarget'
import {
  advancePlayer,
  clipTime,
  IDLE_PLAYER,
  playClip,
  posesOf,
} from '@/runtime/animation/clipPlayer'

/**
 * A model's motions in its own tab — the Animation mode, AI Desktop Studio's character workshop:
 * the motion looked at played on the model's bones in the tab's view, retargeted onto its skeleton
 * when it was made for another. The model is the one the tab edits, as a scene: what the Skeleton
 * mode changed, a motion plays on.
 */

/** Where a motion looked at comes from — ADS's three sources, and another compiled model. */
export type MotionSource =
  | { kind: 'own'; name: string }
  | { kind: 'library'; name: string }
  | { kind: 'file'; path: string }
  | { kind: 'model'; model: string; clip: string }

export type RetargetSettings = {
  rootMotion: RetargetRootMotion
  scale?: number
  /** Each skeleton's correction: the tab's drafts, else the project's (`profileEdits.ts`). */
  profiles?: RetargetProfiles
}

/** What showing a motion found: its length, how well it fits, the clip as this model plays it. */
export type ShownMotion = {
  duration: number
  /** Null for a clip of the model's own: it speaks this skeleton already. */
  fit: Omit<RetargetFit, 'matched'> | null
  clip: MotionClip | null
}

export type ModelMotion = ReturnType<typeof createModelMotion>

/**
 * What a model's file holds for its motions: its clips, as the engine plays them on its tree, and
 * its nodes at rest, file order — the skeleton its compiled model reads (`LoadedModel.skeleton`),
 * so a correction made here is the one play mode and the exported game find. Nothing for a file
 * that does not read as one.
 */
export function motionOfModelFile(
  engine: Engine,
  bytes: Uint8Array,
): { clips: Clip[]; bones: ModelBone[] } {
  let motion: Motion = { bones: [], clips: [] }
  try {
    motion = readModelMotion(bytes)
  } catch {
    // A file that does not read as glTF (its buffer beside it): the view's tree stands in.
  }
  return {
    clips: motion.clips.map(clip => engineClipOf(engine, clip)),
    bones: motion.bones.map(({ name, parent, t, q, s }, index) => ({
      index,
      name,
      parent,
      position: t,
      quaternion: q,
      scale: s,
    })),
  }
}

type ModelMotionDeps = {
  engine: Engine
  /** The world of the model's tab, where it is drawn. */
  world: World
  /** The model file the tab edits: what its actions name it by. */
  path: string
  /** The model as the motion code reads it: the tab's tree of nodes, its file's clips and
   *  skeleton on it. */
  model: LoadedModelLike
  /** Puts the bones back where the document has them: a motion stopped leaves its last pose. */
  rest: () => void
  assets: AssetSource
}

export function createModelMotion({ engine, world, path, model, rest, assets }: ModelMotionDeps) {
  const library = createMotionLibrary(assets)
  /** Where another compiled model is loaded out of sight, for its skeleton and its clips. */
  const holder = engine.object.group()
  world.scene.add(holder)
  const mixer: Mixer = engine.animation.createMixer(model)
  // Read anew: the tab's tree is kept across the mode, the file it reads may have been saved.
  forgetRest(model)
  let action: Action | null = null
  let player = IDLE_PLAYER
  let shownClip: Clip | null = null
  /** Bumped by every `show`: an older read lands nowhere. */
  let serial = 0

  /** A model of another tab or file, loaded out of sight, for its skeleton and its clips. */
  const others = onceByKey(async (other: string) => {
    const group = engine.object.group()
    group.visible = false
    holder.add(group)
    group.add(await world.scene.load(await assets.url(other)))
    const found = loadedIn(group)
    if (!found) throw new Error(`${other} loaded no model`)
    skeletonOf(found)
    return found
  })

  const stopFrames = world.onFrame(frame => {
    // Nothing shown, nothing to advance.
    if (!player.now) return
    const length = shownClip?.duration ?? 0
    player = advancePlayer(player, frame.delta, { shown: length }).next
    const pose = posesOf(player, { shown: length })[0]
    if (action && pose) action.time = pose.time
    // A clip playing keeps the view drawing; a paused one holds the frame it stopped on.
    if (player.now && !player.paused) world.invalidate()
  })

  /** The skeleton and the clip a motion made for another model brings. */
  async function motionOf(
    source: Exclude<MotionSource, { kind: 'own' }>,
  ): Promise<{ bones: MotionBone[]; clip: MotionClip }> {
    if (source.kind === 'model') {
      const loaded = await others.get(source.model)
      const clip = loaded.animations.find(one => one.name === source.clip)
      if (!clip) throw new Error(`${source.model} has no clip ${source.clip}`)
      return { bones: skeletonOf(loaded), clip: motionClipOf(clip) }
    }
    const motion: Motion =
      source.kind === 'library'
        ? await library.bundled(source.name)
        : await library.asset(source.path)
    const clip = motion.clips[0]
    if (!clip) throw new Error('The file holds no clip')
    return { bones: motion.bones, clip }
  }

  /** The clip a source gives this model, retargeted when it was made for another skeleton: as the
   *  engine plays it, and what showing it found. */
  async function adapted(
    source: MotionSource,
    settings: RetargetSettings,
  ): Promise<{ played: Clip; shown: ShownMotion }> {
    const target = skeletonOf(model)
    if (source.kind === 'own') {
      const played = model.animations.find(one => one.name === source.name)
      if (!played) throw new Error(`The model has no clip ${source.name}`)
      return { played, shown: { duration: played.duration, fit: null, clip: null } }
    }
    const from = await motionOf(source)
    const clip = retargetClip(from, target, settings)
    const played = engineClipOf(engine, clip)
    const fit = bodyFitOf(fitOf(target, from.bones, settings.profiles))
    return { played, shown: { duration: played.duration, fit, clip } }
  }

  return {
    /** The model file the tab edits. */
    path,
    /** The model's rest skeleton. */
    skeleton: (): MotionBone[] => skeletonOf(model),
    /** The skeleton a motion was made for — the mapping's source side; null for one of its own. */
    async sourceSkeleton(source: MotionSource): Promise<MotionBone[] | null> {
      return source.kind === 'own' ? null : (await motionOf(source)).bones
    },
    /** The nodes drawing a mesh, the character's or the other model's a source names. */
    async meshNames(source?: MotionSource): Promise<string[]> {
      if (source?.kind === 'model') return meshNamesOf(await others.get(source.model))
      return source ? [] : meshNamesOf(model)
    },
    /** The model's own clips: their names and lengths. */
    ownClips: () => clipListOf(model),
    /** The clips another compiled model carries, read off it loaded out of sight. */
    async otherClips(other: string) {
      return clipListOf(await others.get(other))
    },
    /** Reads, retargets and plays a motion from its start; null when another show came after. */
    async show(source: MotionSource, settings: RetargetSettings): Promise<ShownMotion | null> {
      const made = ++serial
      const { played, shown } = await adapted(source, settings)
      if (made !== serial) return null
      mixer.stopAll()
      // From rest: a bone the new clip leaves out stands where the document has it.
      rest()
      shownClip = played
      action = mixer.clipAction(played)
      action.timeScale = 0
      action.play()
      player = playClip(IDLE_PLAYER, 'shown')
      world.invalidate()
      return shown
    },
    /** A motion as this model plays it, without showing it: what a batch writes. */
    async adapt(source: MotionSource, settings: RetargetSettings): Promise<ShownMotion> {
      return (await adapted(source, settings)).shown
    },
    /** Back to the rest pose: nothing is looked at, the bones where the document puts them. */
    clear() {
      serial++
      mixer.stopAll()
      rest()
      action = null
      shownClip = null
      player = IDLE_PLAYER
      world.invalidate()
    },
    play(at?: number) {
      if (!player.now) return
      player = {
        ...player,
        paused: false,
        now: { ...player.now, time: at ?? player.now.time },
      }
      world.invalidate()
    },
    pause() {
      player = { ...player, paused: true }
    },
    seek(at: number) {
      if (!player.now) return
      player = { ...player, paused: true, now: { ...player.now, time: Math.max(0, at) } }
      if (action && player.now) action.time = clipTime(player.now, shownClip?.duration ?? 0)
      world.invalidate()
    },
    /** Where the look stands: playing or not, seconds into the clip, its length. */
    state() {
      const length = shownClip?.duration ?? 0
      const now = player.now
      return {
        playing: Boolean(now && !player.paused),
        at: now && length > 0 ? clipTime(now, length) : 0,
        duration: length,
      }
    },
    /** The bones given back to the document, the models looked at for their clips let go. */
    dispose() {
      // A show still reading lands nowhere.
      serial++
      stopFrames()
      mixer.stopAll()
      rest()
      // Destroyed, not detached: the world lets a model's pages go only then.
      holder.destroy()
      world.invalidate()
    },
  }
}
