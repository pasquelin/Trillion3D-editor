import type { Action, Clip, Mixer } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { poseTriple } from '@/engine/poseTriple'
import { createPreviewStage } from '@/engine/previewStage'
import { onceByKey } from '@/helpers/onceByKey'
import type { AssetSource } from '@/runtime/build'
import { loadedIn } from '@/runtime/animation/modelAnimator'
import {
  clipListOf,
  createMotionLibrary,
  engineClipOf,
  meshNamesOf,
  motionClipOf,
  skeletonOf,
  type LoadedModelLike,
} from '@/runtime/animation/modelClips'
import type { Motion, MotionBone, MotionClip } from '@/runtime/animation/motion'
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
 * The world of a character's tab — AI Desktop Studio's character workshop, the character editor's
 * preview: the compiled model alone on a floor, playing the motion being looked at, retargeted
 * onto its skeleton when it was made for another. Its own world: the level's viewport never
 * waits for it, and `character.retarget` reads the loaded skeleton here.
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

export type CharacterPreview = ReturnType<typeof createCharacterPreview>

export function createCharacterPreview(
  engine: Engine,
  canvas: HTMLCanvasElement,
  manifest: string,
  assets: AssetSource,
) {
  const stage = createPreviewStage(engine, canvas, {
    grid: { half: 3, axes: false },
    sun: { at: [3, 6, 4], shadows: true },
    fill: 0.8,
    exposure: 1,
  })
  const { world } = stage

  const library = createMotionLibrary(assets)
  const holder = engine.object.group()
  world.scene.add(holder)
  let model: LoadedModelLike | null = null
  let mixer: Mixer | null = null
  let action: Action | null = null
  let player = IDLE_PLAYER
  let shownClip: Clip | null = null
  /** Bumped by every `show`: an older read lands nowhere. */
  let serial = 0

  const load = async (path: string) => {
    const group = engine.object.group()
    holder.add(group)
    group.add(await world.scene.load(await assets.url(path)))
    const found = loadedIn(group)
    if (!found) throw new Error(`${path} loaded no model`)
    return found
  }

  const ready = load(manifest).then(found => {
    model = found
    // Read before anything poses it: the rest a retarget is measured from.
    skeletonOf(found)
    mixer = engine.animation.createMixer(found)
    frame()
    return found
  })

  /** A model of another tab or file, loaded out of sight, for its skeleton and its clips. */
  const others = onceByKey(path =>
    load(path).then(loaded => {
      skeletonOf(loaded)
      loaded.visible = false
      return loaded
    }),
  )
  const other = (path: string) => others.get(path)

  const frame = () => {
    if (!model) return
    const box = engine.math.box3().setFromObject(model)
    if (box.isEmpty()) return
    const pose = engine.pose.fromBounds(box, { direction: engine.math.vector3(0.6, 0.25, 1) })
    const [x, y, z] = poseTriple(pose.position)
    const target = poseTriple(pose.target)
    world.camera.position.set(x, y, z)
    world.controls.target?.set(...target)
    world.camera.lookAt(...target)
    world.invalidate()
  }

  const stopFrames = stage.animate(delta => {
    const length = shownClip?.duration ?? 0
    player = advancePlayer(player, delta, { shown: length }).next
    const pose = posesOf(player, { shown: length })[0]
    if (action && pose) action.time = pose.time
    return Boolean(player.now && !player.paused)
  })

  /** The skeleton and the clip a motion made for another model brings. */
  async function motionOf(
    source: Exclude<MotionSource, { kind: 'own' }>,
  ): Promise<{ bones: MotionBone[]; clip: MotionClip }> {
    if (source.kind === 'model') {
      const loaded = await other(source.model)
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

  /** The clip a source gives this model, retargeted when it was made for another skeleton. */
  async function adapted(source: MotionSource, settings: RetargetSettings) {
    const target = await ready
    const bones = skeletonOf(target)
    if (source.kind === 'own') {
      const clip = target.animations.find(one => one.name === source.name)
      if (!clip) throw new Error(`The model has no clip ${source.name}`)
      return { clip, motionClip: null, fit: null }
    }
    const from = await motionOf(source)
    const motionClip = retargetClip(from, bones, settings)
    return {
      clip: engineClipOf(engine, motionClip),
      motionClip,
      fit: bodyFitOf(fitOf(bones, from.bones, settings.profiles)),
    }
  }

  return {
    world,
    manifest,
    ready,
    /** The model's rest skeleton, once loaded. */
    skeleton: (): MotionBone[] | null => (model ? skeletonOf(model) : null),
    /** The skeleton a motion was made for — the mapping's source side; null for one of its own. */
    async sourceSkeleton(source: MotionSource): Promise<MotionBone[] | null> {
      return source.kind === 'own' ? null : (await motionOf(source)).bones
    },
    /** The nodes drawing a mesh, the character's or the other model's a source names. */
    async meshNames(source?: MotionSource): Promise<string[]> {
      if (source?.kind === 'model') return meshNamesOf(await other(source.model))
      return source ? [] : meshNamesOf(await ready)
    },
    /** The model's own clips: their names and lengths. */
    ownClips: () => (model ? clipListOf(model) : []),
    /** The clips another compiled model carries, read off it loaded out of sight. */
    async otherClips(path: string) {
      return clipListOf(await other(path))
    },
    /** Reads, retargets and plays a motion from its start; null when another show came after. */
    async show(source: MotionSource, settings: RetargetSettings): Promise<ShownMotion | null> {
      const made = ++serial
      const found = await adapted(source, settings)
      if (made !== serial || !mixer) return null
      mixer.stopAll()
      shownClip = found.clip
      action = mixer.clipAction(found.clip)
      action.timeScale = 0
      action.play()
      player = playClip(IDLE_PLAYER, 'shown')
      world.invalidate()
      return { duration: found.clip.duration, fit: found.fit, clip: found.motionClip }
    },
    /** A motion as this model plays it, without showing it: what a batch writes. */
    async adapt(source: MotionSource, settings: RetargetSettings) {
      const found = await adapted(source, settings)
      return { clip: found.motionClip, fit: found.fit, duration: found.clip.duration }
    },
    /** Back to the rest pose: nothing is looked at. */
    clear() {
      serial++
      mixer?.stopAll()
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
    frame,
    resize: stage.resize,
    dispose() {
      stopFrames()
      mixer?.stopAll()
      world.dispose()
    },
  }
}
