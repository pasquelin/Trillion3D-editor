import { withoutKey } from '@shared/collections'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import { isRecord } from '@shared/guards'
import { glb, parseContainer, withGltfJson } from '../gltfContainer'
import { decompose, IDENTITY_TURN, ONE, ZERO, type Quat, type Vec } from './quat'
import type {
  Motion,
  MotionBone,
  MotionClip,
  MotionInterpolation,
  MotionNotify,
  MotionPath,
  MotionTrack,
} from './motion'

/**
 * A motion file: glTF 2.0, the format AI Desktop Studio's animation library is written in
 * (`resources/animations/<Name>/animation.glb`) — a skeleton of plain nodes at rest and its
 * animations, no mesh. Read here rather than by the engine, whose compiler refuses a glTF without
 * meshes (`docs/fr/ecarts-moteur.md`); written the same way, so a motion saved by the editor opens
 * in ADS, Blender or three.js.
 *
 * glTF has no channel for events, so a clip's notifies ride in its animation's `extras` — the
 * format's own place for what a reader may ignore — under ADS's domain key, as every other piece
 * of the studio's data does in the files it writes (`glbSkin.ts`): `animations[i].extras
 * .aidesktopstudio.notifies = [{ id, name, time }]`, in seconds like the samplers' own keys.
 */

type GltfNode = {
  name?: string
  children?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  matrix?: number[]
}
type Accessor = {
  bufferView?: number
  byteOffset?: number
  componentType: number
  normalized?: boolean
  count: number
  type: string
  min?: number[]
  max?: number[]
}
type BufferView = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
type Sampler = { input: number; output: number; interpolation?: string }
type Channel = { sampler: number; target: { node?: number; path: string } }
type Animation = {
  name?: string
  samplers: Sampler[]
  channels: Channel[]
  extras?: Record<string, unknown>
}
type Gltf = {
  asset?: { version?: string }
  nodes?: GltfNode[]
  accessors?: Accessor[]
  bufferViews?: BufferView[]
  buffers?: { byteLength: number; uri?: string }[]
  animations?: Animation[]
  scenes?: { nodes?: number[] }[]
  scene?: number
}

const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

/** glTF's component types: bytes, and how a normalized integer maps to [-1, 1] or [0, 1]. */
const COMPONENTS: Record<number, { size: number; read: (view: DataView, at: number) => number }> = {
  5126: { size: 4, read: (view, at) => view.getFloat32(at, true) },
  5120: { size: 1, read: (view, at) => Math.max(view.getInt8(at) / 127, -1) },
  5121: { size: 1, read: (view, at) => view.getUint8(at) / 255 },
  5122: { size: 2, read: (view, at) => Math.max(view.getInt16(at, true) / 32767, -1) },
  5123: { size: 2, read: (view, at) => view.getUint16(at, true) / 65535 },
}

const PATHS: Record<string, MotionPath> = {
  rotation: 'rotation',
  translation: 'translation',
  scale: 'scale',
}

/** Why a file is refused, in words an agent and the log can act on. */
class MotionFileError extends Error {}

type Parsed = { json: Gltf; bin: Uint8Array | null }

/** A motion file opened, its JSON read as a motion's. */
const parsedMotion = (bytes: Uint8Array): Parsed => parseContainer<Gltf>(bytes)

function readAccessor(
  { json, bin }: Parsed,
  index: number,
): { width: number; values: Float32Array } {
  const accessor = json.accessors?.[index]
  if (!accessor) throw new MotionFileError(`accessor ${index} is missing`)
  const width = WIDTH[accessor.type] ?? 1
  const values = new Float32Array(accessor.count * width)
  if (accessor.bufferView === undefined) return { width, values }
  const view = json.bufferViews?.[accessor.bufferView]
  const component = COMPONENTS[accessor.componentType]
  if (!view || !bin || !component)
    throw new MotionFileError(`accessor ${index} cannot be read (type ${accessor.componentType})`)
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  const stride = view.byteStride ?? width * component.size
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  for (let at = 0; at < accessor.count; at++)
    for (let k = 0; k < width; k++)
      values[at * width + k] = component.read(data, start + at * stride + k * component.size)
  return { width, values }
}

const vec = (value: number[] | undefined, fallback: Vec): Vec =>
  value && value.length >= 3 ? [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0] : fallback
const quat = (value: number[] | undefined): Quat =>
  value && value.length >= 4
    ? [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0, value[3] ?? 1]
    : IDENTITY_TURN

function bonesOf(json: Gltf): MotionBone[] {
  const nodes = json.nodes ?? []
  const parent = new Map<number, number>()
  nodes.forEach((node, at) => node.children?.forEach(child => parent.set(child, at)))
  return nodes.map((node, at) => {
    const pose =
      node.matrix && node.matrix.length === 16
        ? decompose(node.matrix)
        : { t: vec(node.translation, ZERO), q: quat(node.rotation), s: vec(node.scale, ONE) }
    return { name: node.name ?? '', parent: parent.get(at) ?? -1, ...pose }
  })
}

function interpolationOf(sampler: Sampler): MotionInterpolation {
  if (sampler.interpolation === 'STEP') return 'step'
  if (sampler.interpolation === 'CUBICSPLINE') return 'cubic'
  return 'linear'
}

function clipsOf(parsed: Parsed, bones: readonly MotionBone[]): MotionClip[] {
  return (parsed.json.animations ?? []).map((animation, index) => {
    const tracks: MotionTrack[] = []
    let duration = 0
    for (const channel of animation.channels) {
      const sampler = animation.samplers[channel.sampler]
      const path = PATHS[channel.target.path]
      const bone = channel.target.node === undefined ? undefined : bones[channel.target.node]
      // Morph weights and nameless joints have no address a node track can reach.
      if (!sampler || !path || !bone?.name) continue
      const times = readAccessor(parsed, sampler.input).values
      duration = Math.max(duration, times[times.length - 1] ?? 0)
      tracks.push({
        bone: bone.name,
        path,
        times,
        values: readAccessor(parsed, sampler.output).values,
        interpolation: interpolationOf(sampler),
      })
    }
    const notifies = notifiesOf(animation)
    const clip: MotionClip = { name: animation.name || `Animation ${index + 1}`, duration, tracks }
    return notifies.length ? { ...clip, notifies } : clip
  })
}

/** The notifies an animation's studio extras hold; a malformed one is left out, never thrown. */
function notifiesOf(animation: Animation): MotionNotify[] {
  const own = animation.extras?.[STUDIO_METADATA_KEY]
  const listed = isRecord(own) && Array.isArray(own.notifies) ? own.notifies : []
  return listed
    .flatMap((one, index): MotionNotify[] =>
      isRecord(one) &&
      typeof one.name === 'string' &&
      one.name !== '' &&
      typeof one.time === 'number' &&
      Number.isFinite(one.time) &&
      one.time >= 0
        ? [
            {
              id: typeof one.id === 'string' ? one.id : `notify-${index + 1}`,
              name: one.name,
              time: one.time,
            },
          ]
        : [],
    )
    .sort((a, b) => a.time - b.time)
}

/** An animation's extras with its notifies laid in (or taken out), the rest of them kept. */
function withNotifyExtras(
  extras: Record<string, unknown> | undefined,
  notifies: readonly MotionNotify[],
): Record<string, unknown> | undefined {
  const own = isRecord(extras?.[STUDIO_METADATA_KEY]) ? extras[STUDIO_METADATA_KEY] : {}
  const kept = withoutKey(own, 'notifies')
  const studio = notifies.length ? { ...kept, notifies: [...notifies] } : kept
  const others = withoutKey(extras ?? {}, STUDIO_METADATA_KEY)
  const next = Object.keys(studio).length ? { ...others, [STUDIO_METADATA_KEY]: studio } : others
  return Object.keys(next).length ? next : undefined
}

/**
 * The same file with one clip's notifies replaced — only its JSON is written again: the joints,
 * the keys and whatever else the file carries stay byte for byte, a `.gltf` stays a `.gltf`.
 */
export function withNotifies(
  bytes: Uint8Array,
  clipIndex: number,
  notifies: readonly MotionNotify[],
): Uint8Array {
  const sorted = [...notifies].sort((a, b) => a.time - b.time)
  return withGltfJson(bytes, json => {
    // `as`: a motion file's JSON read as one, as `parsedMotion` reads it.
    const gltf = json as Gltf
    const animations = gltf.animations ?? []
    const animation = animations[clipIndex]
    if (!animation) throw new MotionFileError(`the file holds no clip ${clipIndex + 1}`)
    const extras = withNotifyExtras(animation.extras, sorted)
    const { extras: _extras, ...rest } = animation
    return {
      ...gltf,
      animations: animations.map((one, at) =>
        at === clipIndex ? { ...rest, ...(extras ? { extras } : {}) } : one,
      ),
    }
  })
}

/**
 * A model file's nodes at rest, file order, and the clips it carries — none for one that carries
 * none: a rigged model with no motion of its own plays those made for others.
 */
export function readModelMotion(bytes: Uint8Array): Motion {
  const parsed = parsedMotion(bytes)
  const bones = bonesOf(parsed.json)
  return { bones, clips: clipsOf(parsed, bones) }
}

/** A `.glb` or a `.gltf` (its buffer inside) read as a motion; refuses one with no animation. */
export function readMotion(bytes: Uint8Array): Motion {
  const motion = readModelMotion(bytes)
  if (motion.clips.every(clip => clip.tracks.length === 0))
    throw new MotionFileError('the file carries no animation of its joints')
  return motion
}

/** The skeleton and clips as a `.glb`: one node per joint, one animation per clip. */
export function writeMotion(motion: Motion): Uint8Array {
  const chunks: Uint8Array[] = []
  let length = 0
  const views: BufferView[] = []
  const accessors: Accessor[] = []
  const add = (values: ArrayLike<number>, type: 'SCALAR' | 'VEC3' | 'VEC4', bounds = false) => {
    const data = new Float32Array(Array.from(values))
    const bytes = new Uint8Array(data.buffer)
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength })
    chunks.push(bytes)
    length += bytes.byteLength
    const accessor: Accessor = {
      bufferView: views.length - 1,
      componentType: 5126,
      count: data.length / (WIDTH[type] ?? 1),
      type,
    }
    if (bounds) {
      accessor.min = [Math.min(...data)]
      accessor.max = [Math.max(...data)]
    }
    accessors.push(accessor)
    return accessors.length - 1
  }
  const index = new Map(motion.bones.map((bone, at) => [bone.name, at]))
  const nodes: GltfNode[] = motion.bones.map(bone => ({
    name: bone.name,
    translation: [...bone.t],
    rotation: [...bone.q],
    scale: [...bone.s],
  }))
  motion.bones.forEach((bone, at) => {
    const parent = nodes[bone.parent]
    if (parent) parent.children = [...(parent.children ?? []), at]
  })
  const animations: Animation[] = motion.clips.map(clip => {
    const samplers: Sampler[] = []
    const channels: Channel[] = []
    for (const track of clip.tracks) {
      const node = index.get(track.bone)
      if (node === undefined) continue
      samplers.push({
        input: add(track.times, 'SCALAR', true),
        output: add(track.values, track.path === 'rotation' ? 'VEC4' : 'VEC3'),
        interpolation:
          track.interpolation === 'step'
            ? 'STEP'
            : track.interpolation === 'cubic'
              ? 'CUBICSPLINE'
              : 'LINEAR',
      })
      channels.push({ sampler: samplers.length - 1, target: { node, path: track.path } })
    }
    const extras = withNotifyExtras(undefined, clip.notifies ?? [])
    return { name: clip.name, samplers, channels, ...(extras ? { extras } : {}) }
  })
  const json = {
    asset: { version: '2.0', generator: 'Trillion3D Editor' },
    scene: 0,
    scenes: [{ nodes: motion.bones.flatMap((bone, at) => (bone.parent < 0 ? [at] : [])) }],
    nodes,
    animations,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: length }],
  }
  return glb(json, chunks)
}
