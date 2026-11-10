/**
 * AI Desktop Studio's mascot for the templates: `HeroMedium.glb` (ADS `resources/characters`) with
 * the five shipped clips its `character` animation graph plays (`resources/animations/<Name>`),
 * retargeted onto Hero and merged into one glTF, then compiled by the native compiler into
 * `public/characters/Hero/` (a `files.json` lists it for the template copy). The merged glTF is
 * kept there as `Hero.glb`, the compiled folder's own source: the model opens as a scene from it,
 * its bones and clips with it.
 *
 * The clips are retargeted here because the compiler refuses a glTF without meshes, so a clip
 * cannot be compiled on its own, and the engine has no retarget at run time. Same method as ADS
 * (`engines/scene/retarget.ts`): each bone's world turn is the clip's delta from its rest applied
 * to Hero's rest (`restSource⁻¹ · restTarget`), the hips' travel scaled by the torso lengths, and
 * the root held in place on X and Z (`rootMotion.ts`, `heldInPlace`).
 *
 *   node scripts/build-hero.ts [path to AI Desktop Studio]
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { findCompiler, listFiles } from '../bridge/compile.ts'
import { compilerOnly } from '../src/shared/compilerOutput.ts'
import {
  compose,
  invertAffine,
  mmul,
  positionOf,
  qinv,
  qmul,
  qnorm,
  qslerp,
  transformPoint,
  type Mat,
  type Quat,
  type Vec,
} from '../src/runtime/animation/quat.ts'
import { writeFileList } from './build-engine.ts'
import { ROOT } from './engine.ts'

const ADS = resolve(process.argv[2] ?? resolve(ROOT, '../AI Desktop Studio'))
const OUT = resolve(ROOT, 'public/characters/Hero')
/** The clips the `character` graph names, by their ADS bundled names: they ship inside Hero. */
const CLIPS = ['Idle', 'Walk', 'StrafeLeft', 'StrafeRight', 'Jump']
const FPS = 30

type GltfNode = {
  name?: string
  children?: number[]
  translation?: Vec
  rotation?: Quat
  scale?: Vec
  mesh?: number
}
type Accessor = {
  bufferView?: number
  byteOffset?: number
  componentType: number
  count: number
  type: string
  min?: number[]
  max?: number[]
}
type BufferView = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
type Sampler = { input: number; output: number; interpolation?: string }
type Channel = { sampler: number; target: { node: number; path: string } }
type Animation = { name?: string; samplers: Sampler[]; channels: Channel[] }
type Gltf = {
  nodes: GltfNode[]
  accessors: Accessor[]
  bufferViews: BufferView[]
  buffers: { byteLength: number }[]
  animations?: Animation[]
  [key: string]: unknown
}
type Glb = { json: Gltf; bin: Buffer }

function readGlb(path: string): Glb {
  const data = readFileSync(path)
  if (data.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a GLB`)
  const length = data.readUInt32LE(8)
  let at = 12
  let json: Gltf | null = null
  let bin = Buffer.alloc(0)
  while (at < length) {
    const size = data.readUInt32LE(at)
    const kind = data.readUInt32LE(at + 4)
    const chunk = data.subarray(at + 8, at + 8 + size)
    if (kind === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'))
    else if (kind === 0x004e4942) bin = Buffer.from(chunk)
    at += 8 + size
  }
  if (!json) throw new Error(`${path} has no JSON chunk`)
  return { json, bin }
}

function writeGlb({ json, bin }: Glb): Buffer {
  const pad = (buffer: Buffer, fill: number) =>
    Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)])
  const text = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20)
  const body = pad(bin, 0)
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + text.length + 8 + body.length, 8)
  const chunk = (kind: number, payload: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(payload.length, 0)
    head.writeUInt32LE(kind, 4)
    return Buffer.concat([head, payload])
  }
  return Buffer.concat([header, chunk(0x4e4f534a, text), chunk(0x004e4942, body)])
}

const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

function readFloats({ json, bin }: Glb, index: number): number[][] {
  const accessor = json.accessors[index]
  if (!accessor || accessor.bufferView === undefined || accessor.componentType !== 5126)
    throw new Error(`accessor ${index} is not plain float data`)
  const view = json.bufferViews[accessor.bufferView]
  if (!view) throw new Error(`accessor ${index} has no buffer view`)
  const width = WIDTH[accessor.type] ?? 1
  const stride = view.byteStride ?? width * 4
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  return Array.from({ length: accessor.count }, (_, at) =>
    Array.from({ length: width }, (_, k) => bin.readFloatLE(start + at * stride + k * 4)),
  )
}

type Pose = { t: Vec; q: Quat; s: Vec }
const restOf = (node: GltfNode): Pose => ({
  t: node.translation ?? [0, 0, 0],
  q: node.rotation ?? [0, 0, 0, 1],
  s: node.scale ?? [1, 1, 1],
})

/** Parents before children, from the scene roots down. */
function ordered(json: Gltf): { order: number[]; parent: Map<number, number> } {
  const parent = new Map<number, number>()
  json.nodes.forEach((node, at) => node.children?.forEach(child => parent.set(child, at)))
  const order: number[] = []
  const visit = (at: number) => {
    order.push(at)
    json.nodes[at]?.children?.forEach(visit)
  }
  json.nodes.forEach((_, at) => parent.has(at) || visit(at))
  return { order, parent }
}

/** World matrices and turns of every node for the local poses given. */
function worldOf(json: Gltf, poses: Pose[]) {
  const { order, parent } = ordered(json)
  const matrix: Mat[] = []
  const turn: Quat[] = []
  for (const at of order) {
    const pose = poses[at] ?? { t: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }
    const up = parent.get(at)
    const local = compose(pose.t, pose.q, pose.s)
    matrix[at] = up === undefined ? local : mmul(matrix[up] ?? local, local)
    turn[at] = up === undefined ? pose.q : qnorm(qmul(turn[up] ?? [0, 0, 0, 1], pose.q))
  }
  return { matrix, turn, parent }
}

/** A clip's local poses at `time`, sampled from its channels (linear, as the shipped clips are). */
function sample(glb: Glb, animation: Animation, rest: Pose[], time: number): Pose[] {
  const poses = rest.map(pose => ({ t: pose.t, q: pose.q, s: pose.s }))
  for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler]
    const pose = poses[channel.target.node]
    if (!sampler || !pose) continue
    const times = readFloats(glb, sampler.input).map(one => one[0] ?? 0)
    const values = readFloats(glb, sampler.output)
    let next = times.findIndex(one => one >= time)
    if (next < 0) next = times.length - 1
    const before = Math.max(0, next - 1)
    const span = (times[next] ?? 0) - (times[before] ?? 0)
    const k =
      span > 0 && sampler.interpolation !== 'STEP' ? (time - (times[before] ?? 0)) / span : 0
    const a = values[before] ?? []
    const b = values[next] ?? []
    const mix = (k2: number) => a.map((v, i) => v + ((b[i] ?? v) - v) * k2)
    const clamped = Math.max(0, Math.min(1, time <= (times[0] ?? 0) ? 0 : k))
    if (channel.target.path === 'rotation')
      pose.q = qslerp(a as Quat, b as Quat, clamped) // a rotation accessor holds VEC4 values
    else if (channel.target.path === 'translation') pose.t = mix(clamped) as Vec // VEC3 values
  }
  return poses
}

type Track = { node: number; path: 'rotation' | 'translation'; values: number[] }

function retarget(hero: Glb, clip: Glb): { times: number[]; tracks: Track[] } {
  const animation = clip.json.animations?.[0]
  if (!animation) throw new Error('the clip holds no animation')
  const heroNames = hero.json.nodes.map(node => node.name ?? '')
  const clipNames = clip.json.nodes.map(node => node.name ?? '')
  const heroRest = hero.json.nodes.map(restOf)
  const clipRest = clip.json.nodes.map(restOf)
  const heroAtRest = worldOf(hero.json, heroRest)
  const clipAtRest = worldOf(clip.json, clipRest)

  const pairs = heroNames
    .map((name, at) => ({ at, from: clipNames.indexOf(name) }))
    .filter(pair => pair.from >= 0 && heroNames[pair.at] !== '')
  const hips = { at: heroNames.indexOf('Hips'), from: clipNames.indexOf('Hips') }
  const head = { at: heroNames.indexOf('Head'), from: clipNames.indexOf('Head') }
  const length = (matrix: Mat[], a: number, b: number) => {
    const [pa, pb] = [positionOf(matrix[a] ?? []), positionOf(matrix[b] ?? [])]
    return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2])
  }
  const scale =
    length(heroAtRest.matrix, hips.at, head.at) / length(clipAtRest.matrix, hips.from, head.from)

  const offset = new Map<number, Quat>()
  for (const { at, from } of pairs)
    offset.set(
      at,
      qmul(qinv(clipAtRest.turn[from] ?? [0, 0, 0, 1]), heroAtRest.turn[at] ?? [0, 0, 0, 1]),
    )

  const duration = Math.max(
    ...animation.samplers.map(s => Math.max(...readFloats(clip, s.input).map(one => one[0] ?? 0))),
  )
  const frames = Math.max(2, Math.round(duration * FPS) + 1)
  const times = Array.from({ length: frames }, (_, at) => (duration * at) / (frames - 1))
  const { order, parent } = ordered(hero.json)
  const tracks: Track[] = pairs.map(({ at }) => ({ node: at, path: 'rotation', values: [] }))
  const hipTrack: Track = { node: hips.at, path: 'translation', values: [] }
  const hipParent = parent.get(hips.at)
  const toHipParent = invertAffine(
    hipParent === undefined
      ? compose([0, 0, 0], [0, 0, 0, 1], [1, 1, 1])
      : (heroAtRest.matrix[hipParent] ?? []),
  )
  const clipHipRest = positionOf(clipAtRest.matrix[hips.from] ?? [])
  const heroHipRest = positionOf(heroAtRest.matrix[hips.at] ?? [])

  for (const time of times) {
    const clipNow = worldOf(clip.json, sample(clip, animation, clipRest, time))
    const turns: Quat[] = []
    const locals = new Map<number, Quat>()
    for (const at of order) {
      const up = parent.get(at)
      const above: Quat = up === undefined ? [0, 0, 0, 1] : (turns[up] ?? [0, 0, 0, 1])
      const pair = pairs.find(one => one.at === at)
      if (!pair) {
        turns[at] = qnorm(qmul(above, heroRest[at]?.q ?? [0, 0, 0, 1]))
        continue
      }
      const world = qnorm(
        qmul(clipNow.turn[pair.from] ?? [0, 0, 0, 1], offset.get(at) ?? [0, 0, 0, 1]),
      )
      turns[at] = world
      locals.set(at, qnorm(qmul(qinv(above), world)))
    }
    for (const track of tracks) track.values.push(...(locals.get(track.node) ?? [0, 0, 0, 1]))
    const moved = positionOf(clipNow.matrix[hips.from] ?? [])
    const world: Vec = [
      heroHipRest[0] + (moved[0] - clipHipRest[0]) * scale,
      heroHipRest[1] + (moved[1] - clipHipRest[1]) * scale,
      heroHipRest[2] + (moved[2] - clipHipRest[2]) * scale,
    ]
    hipTrack.values.push(...transformPoint(toHipParent, world))
  }
  // ADS `heldInPlace`: the root keeps its first X and Z, its height moves.
  const [x0, , z0] = hipTrack.values
  for (let at = 0; at < hipTrack.values.length; at += 3) {
    hipTrack.values[at] = x0 ?? 0
    hipTrack.values[at + 2] = z0 ?? 0
  }
  return { times, tracks: [...tracks, hipTrack] }
}

/** Appends float data as a new accessor of `hero`; returns its index. */
function addAccessor(glb: Glb, values: number[], type: 'SCALAR' | 'VEC3' | 'VEC4', bounds = false) {
  const data = Buffer.alloc(values.length * 4)
  values.forEach((value, at) => data.writeFloatLE(value, at * 4))
  const offset = glb.bin.length
  glb.bin = Buffer.concat([glb.bin, data])
  glb.json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length })
  const accessor: Accessor = {
    bufferView: glb.json.bufferViews.length - 1,
    componentType: 5126,
    count: values.length / (WIDTH[type] ?? 1),
    type,
  }
  if (bounds) {
    accessor.min = [Math.min(...values)]
    accessor.max = [Math.max(...values)]
  }
  glb.json.accessors.push(accessor)
  const buffer = glb.json.buffers[0]
  if (buffer) buffer.byteLength = glb.bin.length
  return glb.json.accessors.length - 1
}

/** The compiled files a page serves: the bridge's own listing, without the file list itself. */
async function listed(root: string): Promise<string[]> {
  return (await listFiles(root)).map(file => file.path).filter(path => path !== 'files.json')
}

function compiler(): string {
  const manifest: { trillion3d?: { repository?: string } } = JSON.parse(
    readFileSync(resolve(ROOT, 'package.json'), 'utf8'),
  )
  const found = findCompiler(process.env, manifest.trillion3d?.repository ?? null)
  if (!found) throw new Error('No trillion3d-compiler: build it in the engine checkout')
  return found
}

async function main() {
  const hero = readGlb(join(ADS, 'resources/characters/HeroMedium.glb'))
  hero.json.animations = []
  for (const name of CLIPS) {
    const clip = readGlb(join(ADS, 'resources/animations', name, 'animation.glb'))
    const { times, tracks } = retarget(hero, clip)
    const input = addAccessor(hero, times, 'SCALAR', true)
    const samplers: Sampler[] = []
    const channels: Channel[] = []
    for (const track of tracks) {
      const output = addAccessor(hero, track.values, track.path === 'rotation' ? 'VEC4' : 'VEC3')
      samplers.push({ input, output, interpolation: 'LINEAR' })
      channels.push({
        sampler: samplers.length - 1,
        target: { node: track.node, path: track.path },
      })
    }
    hero.json.animations.push({ name, samplers, channels })
    console.log(`${name}: ${times.length} frames, ${tracks.length} tracks`)
  }

  const work = await mkdtemp(join(tmpdir(), 't3d-hero-'))
  const source = join(work, 'Hero.glb')
  await writeFile(source, writeGlb(hero))
  await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  // Its source beside what it compiles to: the folder's own model (`modelSourceIn`).
  await writeFile(join(OUT, 'Hero.glb'), writeGlb(hero))
  const jobs = {
    workers: 1,
    jobs: [{ id: 'Hero', source, cache: OUT, resourceBaseUrl: './' }],
  }
  await writeFile(join(work, 'jobs.json'), JSON.stringify(jobs))
  const summary = execFileSync(compiler(), ['--jobs', join(work, 'jobs.json')], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const result: { status?: string; jobs?: { pointer?: { pointer?: string } }[] } =
    JSON.parse(summary)
  if (result.status !== 'ready') throw new Error(`compile failed: ${summary.slice(0, 600)}`)
  const pointer = result.jobs?.[0]?.pointer?.pointer ?? ''
  // A worn body, never ground: the compiler cooks every drawn node as a static collider, and
  // Hero's 27 caught the character's capsule inside them. No `physics.json`, no collision.
  for (const path of await listed(OUT))
    if (path.endsWith('/physics.json')) await rm(join(OUT, path))
  // The compiler's lock stays out, as the bridge leaves it out of what it sends a page.
  await writeFileList(OUT, compilerOnly)
  await rm(work, { recursive: true, force: true })
  console.log(
    `Hero: ${(await listed(OUT)).length} files, manifest ${relative(OUT, pointer).split(sep).join('/')}`,
  )
}

await main()
