import type { Clip, ModelBone, Object3D, Track } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { cachedOn } from '@/engines/core/cachedOn'
import { onceByKey } from '@/helpers/onceByKey'
import type { ClipSource } from '@shared/domain/sceneModel'
import { messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { fetchBytes } from '../assetRead'
import type { AssetSource } from '../build'
import { clipKeyOf } from '../animationMachine'
import { isMesh } from '../meshes'
import { readMotion } from './motionGlb'
import { type Motion, type MotionBone, type MotionClip, type MotionPath } from './motion'
import type { ClipLengths } from './clipPlayer'
import { retargetClip } from './retarget'
import { PROFILES_FILE, profileOfBones, profilesOf, type RetargetProfile } from './retargetProfile'

/**
 * The clips a loaded model can play, by key (`clipKeyOf`), each an engine `Clip`: its own
 * (`embedded`), a motion file of the project (`asset`, `Animations/Run.glb`), or one of AI Desktop
 * Studio's library (`bundled`, `public/animations/<Name>`) — those two retargeted onto the model's
 * skeleton the first time they are asked for (`retarget.ts`).
 */

/** Where AI Desktop Studio's animation library is served: beside the page, editor and game alike. */
export const LIBRARY_FOLDER = 'animations'
const LIBRARY_FILE = 'animation.glb'

export const libraryPath = (name: string) => `${LIBRARY_FOLDER}/${name}/${LIBRARY_FILE}`

/** The motion files a game reads, each fetched and parsed once. */
export type MotionLibrary = {
  /** A project file (`Animations/Run.glb`). */
  asset(path: string): Promise<Motion>
  /** A clip of ADS's library, by its folder's name. */
  bundled(name: string): Promise<Motion>
  /** The project's skeleton profiles (`PROFILES_FILE`), by signature; absent, none. */
  profiles?(): Promise<ReadonlyMap<string, RetargetProfile>>
}

const fetchedMotion = async (url: string): Promise<Motion> => readMotion(await fetchBytes(url))

export function createMotionLibrary(assets: AssetSource): MotionLibrary {
  // A failed read is tried again next time: the file may be written meanwhile.
  const files = onceByKey(async path => fetchedMotion(await assets.url(path)))
  const bundled = onceByKey(name =>
    fetchedMotion(new URL(libraryPath(name), document.baseURI).href),
  )
  let profiles: Promise<ReadonlyMap<string, RetargetProfile>> | null = null
  return {
    asset: path => files.get(path),
    bundled: name => bundled.get(name),
    profiles: () =>
      (profiles ??= assets
        .read(PROFILES_FILE)
        .then(profilesOf)
        // A project that never corrected a skeleton has no file: its names are the mapping.
        .catch(() => new Map())),
  }
}

/** How many bones a model's skin has: none for a model that only stands there. */
const bonesOf = (metadata: ModelMetadata | undefined): number =>
  Math.max(0, ...(metadata?.primitives ?? []).map(one => (one.deformation?.joints.length ?? 0) / 4))

/** A skeleton read once per model: its joints' rest never changes. */
const rests = new WeakMap<Object3D, MotionBone[]>()

/** The rest of `model` read again at its next use: its tree was edited since (a model open as a
 *  scene, its bones moved in its tab). */
export const forgetRest = (model: Object3D): void => void rests.delete(model)

const boneOf = (node: Object3D, parent: number): MotionBone => {
  const { position: p, quaternion: q, scale: s } = node
  return {
    name: node.name,
    parent,
    t: [p.x, p.y, p.z],
    q: [q.x, q.y, q.z, q.w],
    s: [s.x, s.y, s.z],
  }
}

/**
 * A loaded model's skeleton at rest. A compiled model's is the engine's (`model.skeleton`: its
 * file's nodes by rank as they were read, which no placement writes); the nodes a clip moves are
 * built when first looked up by name, so the model's own children hold only those a page asked
 * for. Another model's is its tree.
 */
export function skeletonOf(model: LoadedModelLike): MotionBone[] {
  return cachedOn(rests, model, () => {
    const filed = model.skeleton?.bones
    if (filed?.length) {
      // A node a partition's cell places is left out: a parent's rank is its place in the file.
      const placeOf = new Map(filed.map((bone, at) => [bone.index, at]))
      return filed.map(bone => ({
        name: bone.name,
        parent: placeOf.get(bone.parent) ?? -1,
        t: [...bone.position],
        q: [...bone.quaternion],
        s: [...bone.scale],
      }))
    }
    const bones: MotionBone[] = []
    const walk = (node: Object3D, parent: number) => {
      const at = bones.length
      bones.push(boneOf(node, parent))
      for (const child of node.children) walk(child, at)
    }
    for (const child of model.children) walk(child, -1)
    return bones
  })
}

/**
 * The nodes of a model that draw a mesh: what a bone list leaves out for a person to choose from,
 * the skeleton itself keeping them — its signature is the whole graph's, as the game reads it.
 */
export function meshNamesOf(model: LoadedModelLike): string[] {
  const nodes = model.record?.scene.nodes ?? []
  const named = new Set<string>()
  const visit = (node: Object3D) => {
    if (node.name && isMesh(node)) named.add(node.name)
    for (const child of node.children) visit(child)
  }
  if (nodes.length) for (const node of nodes) visit(node)
  else for (const child of model.children) visit(child)
  return [...named]
}

const FIELDS: Record<MotionPath, string> = {
  rotation: 'quaternion',
  translation: 'position',
  scale: 'scale',
}

/** A motion clip as the engine's mixer plays it: one track per joint and path. */
export function engineClipOf(engine: Engine, clip: MotionClip, name = clip.name): Clip {
  const tracks: Track[] = clip.tracks.map(track => ({
    name: `${track.bone}.${FIELDS[track.path]}`,
    kind: track.path === 'rotation' ? 'quaternion' : 'vector',
    times: Float32Array.from(track.times),
    values: Float32Array.from(track.values),
    interpolation: track.interpolation,
  }))
  return engine.animation.clip(name, clip.duration, tracks)
}

const PATHS: Record<string, MotionPath> = {
  quaternion: 'rotation',
  position: 'translation',
  scale: 'scale',
}

/** An engine clip read back as a motion clip: what a model's own clips give another model. */
export function motionClipOf(clip: Clip): MotionClip {
  return {
    name: clip.name,
    duration: clip.duration,
    tracks: clip.tracks.flatMap(track => {
      const dot = track.name.indexOf('.')
      const path = PATHS[track.name.slice(dot + 1)]
      if (dot <= 0 || !path) return []
      return [
        {
          bone: track.name.slice(0, dot),
          path,
          times: track.times,
          values: track.values,
          interpolation: track.interpolation ?? 'linear',
        },
      ]
    }),
  }
}

/** A loaded model: its node, the clips its own file brought, and its loader's graph. */
export type LoadedModelLike = Object3D & {
  animations: Clip[]
  /** A compiled model's file at rest (`LoadedModel.skeleton`): absent from a model of its own tree. */
  skeleton?: { bones: readonly ModelBone[] }
  /** Its loader's graph, which says the nodes that draw a mesh. */
  record?: { scene: { nodes: Object3D[] | null } }
  /** The compile's own account of the model: absent from a stand-in. */
  metadata?: ModelMetadata
}

/** What a compiled model's metadata says of its skin: how many bones bend it (`bonesOf`). */
type ModelMetadata = {
  primitives: readonly {
    /** Four numbers a joint of its skin; absent on a primitive that does not deform. */
    deformation?: { joints: readonly number[] } | null
  }[]
}

/** A model's own clips, by name and length. */
export const clipListOf = (model: LoadedModelLike): { name: string; duration: number }[] =>
  model.animations.map(clip => ({ name: clip.name, duration: clip.duration }))

export type ModelClips = {
  /** The engine clip a key resolved to, once it has. */
  clip(key: string): Clip | undefined
  /** Each resolved clip's length, by key: what the players and the graph read. */
  readonly lengths: ClipLengths
  /** Resolves a source (retargeting it once); null, and said, when it cannot be had. */
  resolve(source: ClipSource): Promise<Clip | null>
  /** The names of the clips the model's own file brought. */
  readonly own: readonly string[]
  /** Those clips with their lengths. */
  readonly ownClips: readonly { name: string; duration: number }[]
  /** Whether it has a skeleton; a model that gives no account of itself is taken to. */
  readonly rigged: boolean
}

export function createModelClips(
  engine: Engine,
  model: LoadedModelLike,
  library: MotionLibrary,
  warn: (text: string) => void,
): ModelClips {
  const own = new Map(model.animations.map(clip => [clip.name, clip]))
  const clips = new Map<string, Clip>()
  const lengths: Record<string, number> = {}
  const keep = (key: string, clip: Clip) => {
    clips.set(key, clip)
    lengths[key] = clip.duration
    return clip
  }
  const fromMotion = async (key: string, motion: Motion, index: number, label: string) => {
    const source = motion.clips[index]
    if (!source) throw new Error(`${label} holds no clip ${index + 1}`)
    const known = (await library.profiles?.()) ?? new Map<string, RetargetProfile>()
    const bones = skeletonOf(model)
    const profiles = {
      source: profileOfBones(motion.bones, known),
      target: profileOfBones(bones, known),
    }
    // In place: a model's actor stands where the level put it, and nothing walks it but the game.
    const adapted = retargetClip({ bones: motion.bones, clip: source }, bones, {
      rootMotion: 'inPlace',
      profiles,
    })
    return keep(key, engineClipOf(engine, adapted, key))
  }
  const load = async (source: ClipSource, key: string): Promise<Clip | null> => {
    if (source.kind === 'embedded') {
      const found = own.get(source.name)
      if (found) return keep(key, found)
      warn(`the model has no clip ${source.name}`)
      return null
    }
    if (source.kind === 'bundled') {
      // A model that ships the clip plays its own: Hero carries the five its graph names.
      const found = own.get(source.name)
      if (found) return keep(key, found)
      return fromMotion(key, await library.bundled(source.name), source.clipIndex ?? 0, source.name)
    }
    const motion = await library.asset(source.assetId)
    return fromMotion(key, motion, source.clipIndex ?? 0, source.assetId)
  }
  // One read per key, said once when it fails, and tried again at the next ask: a motion file
  // missing now may be written meanwhile.
  const asked = new Map<string, ClipSource>()
  const loads = onceByKey(async key => {
    const source = asked.get(key)
    if (!source) return null
    try {
      return await load(source, key)
    } catch (error) {
      warn(`clip ${key} could not be read (${messageOf(error)})`)
      throw error
    }
  })
  return {
    clip: key => clips.get(key),
    lengths,
    own: [...own.keys()],
    ownClips: clipListOf(model),
    rigged: !model.metadata || bonesOf(model.metadata) > 0,
    resolve(source) {
      const key = clipKeyOf(source)
      const done = clips.get(key)
      if (done) return Promise.resolve(done)
      asked.set(key, source)
      return orElse(loads.get(key), null)
    },
  }
}
