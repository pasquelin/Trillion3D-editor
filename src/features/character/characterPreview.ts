import type { Action, Clip, Mixer, SceneMaterialPatch } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createPreviewStage, groundFor, MODEL_LIGHT } from '@/engine/previewStage'
import { framesDrawn } from '@/engine/thumbnailSettle'
import { onceByKey } from '@/helpers/onceByKey'
import type { AssetSource } from '@/runtime/build'
import { loadedIn } from '@/runtime/animation/modelAnimator'
import {
  bonesOf,
  clipListOf,
  createMotionLibrary,
  engineClipOf,
  meshNamesOf,
  motionClipOf,
  restoreRest,
  skeletonOf,
  type LoadedModelLike,
} from '@/runtime/animation/modelClips'
import type { Motion, MotionBone, MotionClip } from '@/runtime/animation/motion'
import { modelFactsOf } from './modelInfo'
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

/** How often the world's table is asked for the model's materials, and for how long at most. */
const TABLE_ASKED_EVERY_MS = 100
const TABLE_ASKS = 300
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The longest a model tab says « Loading » for pages still on their way. */
const PAGES_WAIT_MS = 60_000

export function createCharacterPreview(
  engine: Engine,
  canvas: HTMLCanvasElement,
  manifest: string,
  assets: AssetSource,
) {
  const stage = createPreviewStage(engine, canvas, {
    ...MODEL_LIGHT,
    grid: groundFor(0),
    followsStats: true,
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

  const load = async (path: string, group = engine.object.group()) => {
    holder.add(group)
    group.add(await world.scene.load(await assets.url(path)))
    const found = loadedIn(group)
    if (!found) throw new Error(`${path} loaded no model`)
    return found
  }

  // Its group moves, not the model: a clip that writes the model's own place would undo it.
  const standing = engine.object.group()
  const ready = load(manifest, standing).then(found => {
    model = found
    // Read before anything poses it: the rest a retarget is measured from.
    skeletonOf(found)
    mixer = engine.animation.createMixer(found)
    stage.stand(standing)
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
    if (model) stage.frame(model)
  }

  /** The world's materials, none while it opens no session yet. */
  const materialsNow = () => {
    try {
      return world.materials()
    } catch {
      return []
    }
  }

  let disposed = false
  let facts: ReturnType<typeof readFacts> | null = null
  /**
   * Asks the world's table until it lists all the model wears: it opens with the first image, and
   * a wait on the pages would not end with a motion playing (`ecarts-moteur.md`).
   */
  async function readFacts() {
    const { metadata } = await ready
    const worn = (metadata?.primitives ?? []).flatMap(primitive => primitive.material ?? [])
    const complete = (listed: readonly { id: string }[]) => {
      const ranks = new Set(listed.map(material => Number(material.id)))
      return worn.every(rank => ranks.has(rank))
    }
    let materials = materialsNow()
    for (let asked = 0; !disposed && !complete(materials) && asked < TABLE_ASKS; asked++) {
      await wait(TABLE_ASKED_EVERY_MS)
      materials = materialsNow()
    }
    // Still partial, the world is not opening: a later read may find more, so it is not kept.
    if (!complete(materials)) facts = null
    return modelFactsOf(metadata, materials)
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
    /**
     * Settles once the model's pages are in and drawn once: what its tab shows « Loading » for, the
     * manifest read long before them. `onPages` hears how many are in of how many.
     */
    drawn: async (onPages: (completed: number, total: number) => void) => {
      await ready
      const pages = world.awaitPages({
        onProgress: ({ completed, total }) => {
          if (total) onPages(completed ?? 0, total)
        },
      })
      // A page that never comes — a cache cut short — leaves the model shown as it stands.
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise(resolve => (timer = setTimeout(resolve, PAGES_WAIT_MS)))
      await Promise.race([pages, late]).finally(() => clearTimeout(timer))
      await framesDrawn(world, 1)
    },
    /** What it draws on: the Retarget window borrows it, rather than opening a second world. */
    canvas,
    ready,
    /** How many bones the model has: the compile's number, there as soon as the model is. */
    bones: async () => bonesOf((await ready).metadata),
    /** What the model is made of, as it loaded: what its tab changed since is `materialEdits`'. */
    facts: () => (facts ??= readFacts()),
    /** A material of the model, changed in this world only. */
    paintMaterial: (id: string, patch: SceneMaterialPatch) => world.setMaterial(id, patch),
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
    /** Back to the rest pose: nothing is looked at, the bones where the model was loaded. */
    clear() {
      serial++
      mixer?.stopAll()
      if (model) restoreRest(model)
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
    /** The canvas moved to another parent: its panel along, and the whole character in view. */
    rehomed() {
      stage.rehome()
      frame()
    },
    resize: stage.resize,
    dispose() {
      disposed = true
      stopFrames()
      mixer?.stopAll()
      stage.dispose()
    },
  }
}
