import type { Blendables, Light, Material, Mesh, Object3D, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { cachedOn } from '@/engines/core/cachedOn'
import type { MaterialDesc } from '@/model/level'
import {
  MaterialAsset,
  propertiesOver,
  type MaterialDomain,
  type MaterialFile,
  type ParameterValue,
} from '@/model/materialAsset'
import { callsFunctions, flattenFunctions, functionPreview } from '@/model/materialParts'
import type { GraphFault } from '@/model/materialInspection'
import { readMaterialText } from '@/model/materialMtlx'
import {
  parametersOf,
  refusedValue,
  withOverrides,
  type MaterialParameter,
} from '@/model/materialParameters'
import { messageOf } from '@shared/guards'
import { applyMaterialFields, checkedParameters, fieldOf, warnRefused } from './objectFields'
import { blendingOf, blendsOwnWay } from './blendReading'
import type { AssetSource } from './build'
import { freeAfterFrame, type FrameWorld } from './afterFrame'
import { ownMaterialOf, wearOwn } from './dressing'
import { isMesh } from './meshes'
import { drawableMaterialFields } from './drawableFields'
import { buildGraph, graphTextures, resolveGraph, textureKey } from './materialGraph'
import {
  fieldsShape,
  materialRecipe,
  type MaterialMember,
  type MaterialParameterValue,
} from './materialParams'
import {
  bindClaim,
  bindCopy,
  claimTexture,
  disposeMaterial,
  releaseClaim,
  type TextureClaim,
} from './textureShelf'
import { underWay } from './worldWork'

/**
 * Material files worn by the scene — material assets, shared by every mesh that names one: the
 * editor's viewport, the material editor's preview, the play mode and the exported game.
 *
 * A file is read (an instance, then its parents), resolved into one material (`withOverrides`),
 * built once for every wearer of the same file and sidedness, and built again when a file of its
 * chain changes (`materialChanged`). A change of values alone — a colour, a parameter — is written
 * into the material in place, the graph's parameters through `set`: nothing compiles again.
 */

/** Reads a material file: the game fetches it, the editor hands the document it holds. */
type MaterialReader = (path: string, assets: AssetSource) => Promise<MaterialAsset>

/** An instance's chain is at most this deep, as a loop would otherwise never end. */
const MAX_DEPTH = 16

/** Each document the editor handed, parsed once: a held material is read at every rebuild. */
const parsedAssets = new WeakMap<object, MaterialAsset>()

/** A material as the game's files say it: MaterialX from a file, the editor's own held document. */
async function readMaterial(path: string, assets: AssetSource): Promise<MaterialAsset> {
  const value = await assets.read(path)
  if (typeof value === 'string') return readMaterialText(value, path).asset
  if (typeof value !== 'object' || value === null) throw new Error(`${path} is not a material`)
  return cachedOn(parsedAssets, value, () => MaterialAsset.parse(value))
}

type ResolvedMaterial = {
  /** The material as it draws: its graph's function calls flattened into plain nodes. */
  file: MaterialFile
  /** The file itself, then each parent and each function: a change to any changes what it draws. */
  chain: string[]
  /** What stopped a function call, on the call's node. */
  faults: GraphFault[]
}

/** Its graph's calls replaced by their functions' nodes, read through the same reader. */
async function flattened(
  resolved: { file: MaterialFile; chain: string[] },
  assets: AssetSource,
  read: MaterialReader,
): Promise<ResolvedMaterial> {
  const { file, chain } = resolved
  if (!file.graph || !callsFunctions(file.graph)) return { ...resolved, faults: [] }
  const flat = await flattenFunctions(file.graph, at => read(at, assets))
  return {
    file: { ...file, graph: flat.graph },
    chain: [...chain, ...flat.paths.filter(at => !chain.includes(at))],
    faults: flat.faults.map(fault => ({ node: fault.node, output: null, message: fault.message })),
  }
}

/**
 * A material file as one material: an instance's overrides written over its parents', a
 * function as its preview draws it.
 */
export async function resolveMaterial(
  path: string,
  assets: AssetSource,
  read: MaterialReader = readMaterial,
): Promise<ResolvedMaterial> {
  const chain: string[] = []
  const instances: Extract<MaterialAsset, { type: 'instance' }>[] = []
  let at = path
  for (;;) {
    if (chain.includes(at)) throw new Error(`${path}: its parents loop back to ${at}`)
    if (chain.length >= MAX_DEPTH) throw new Error(`${path}: more than ${MAX_DEPTH} parents deep`)
    chain.push(at)
    const asset = await read(at, assets)
    if (asset.type === 'function') {
      if (instances.length > 0) throw new Error(`${at} is a function, not a parent material`)
      return flattened({ file: functionPreview(asset), chain }, assets, read)
    }
    if (asset.type === 'material') {
      let file = asset
      for (const instance of instances.reverse())
        file = {
          ...withOverrides(file, instance.overrides),
          properties: propertiesOver(file.properties, instance.properties),
        }
      return flattened({ file, chain }, assets, read)
    }
    if (!asset.parent) throw new Error(`${at} is an instance with no parent material`)
    instances.push(asset)
    at = asset.parent
  }
}

/** A file's blend mode as the engine's fields: what is drawn through, and how it mixes. */
function blendFields(file: MaterialFile): Record<string, MaterialParameterValue> {
  const { blendMode, opacityMaskClipValue } = file.properties
  if (!blendsOwnWay(file)) return {}
  if (blendMode === 'opaque') return { transparent: false, alphaTest: 0 }
  if (blendMode === 'masked')
    return file.graph
      ? { transparent: false, alphaTest: 0, opacityMaskClipValue }
      : { transparent: false, alphaTest: opacityMaskClipValue }
  return { transparent: true, blending: blendingOf(blendMode) ?? 'normal' }
}

type MaterialBuild = {
  material: Material
  faults: GraphFault[]
  /** What decides whether a new build can be written into the material in place. */
  shape: string
  /** The fields written into the material, the graph's values beside them. */
  fields: Record<string, MaterialParameterValue>
  values: [string, number | number[]][]
  /** The pictures it reads, read or not: one written builds it again (`pictureChanged`). */
  pictures: string[]
  /** Its textures on the shared shelf: released with the material (`disposeMaterial`). */
  textures: TextureClaim
}

/** A fault of the file itself, on no node of its graph. */
const fileFault = (message: string): GraphFault => ({ node: null, output: null, message })

/**
 * The kind of engine material a file of its domain is made as, and the parameters it is made with:
 * a surface of the recipe's family (`given`), a light pattern, a post-process material where it
 * joins the image, or a volume voxelised into the fog, each of its own few. What a build writes in
 * place, too (`writeInPlace`).
 */
function domainRecipe(
  file: MaterialFile,
  given: Record<string, MaterialParameterValue>,
  member: MaterialMember,
): {
  kind: MaterialMember | Exclude<MaterialDomain, 'surface'>
  parameters: Record<string, MaterialParameterValue>
} {
  const { properties, surface } = file
  switch (file.domain) {
    case 'lightPattern':
      return {
        kind: 'lightPattern',
        parameters: {
          emissive: surface.emissive ?? '#ffffff',
          emissiveIntensity: surface.emissiveIntensity ?? 1,
        },
      }
    case 'postProcess':
      return {
        kind: 'postProcess',
        parameters: {
          blendableLocation: properties.blendableLocation,
          blendablePriority: properties.blendablePriority,
          blendableOutputAlpha: properties.blendableOutputAlpha,
        },
      }
    case 'volume':
      return {
        kind: 'volume',
        parameters: {
          albedo: surface.color,
          emissive: surface.emissive ?? '#000000',
          emissiveIntensity: surface.emissiveIntensity ?? 1,
        },
      }
    case 'surface':
      return { kind: member, parameters: given }
  }
}

/** The engine material of a resolved material file, its maps and its graph's images loaded. */
export async function buildMaterialFile(
  engine: Engine,
  file: MaterialFile,
  assets: AssetSource,
  doubleSided: boolean,
): Promise<MaterialBuild> {
  const recipe = materialRecipe(file.surface, doubleSided || file.properties.twoSided)
  const given: Record<string, MaterialParameterValue> = {
    ...recipe.parameters,
    ...drawableMaterialFields(recipe.parameters, blendFields(file)),
    // With a graph, the material's Shading Model: one for every pixel, or the graph's output.
    ...(file.graph && file.domain === 'surface'
      ? { shadingModel: file.properties.shadingModel }
      : {}),
  }
  const made = domainRecipe(file, given, recipe.member)
  // Made of the parameters the engine takes alone, its constructor checking none of them: the
  // others are the file's faults, said first, left to the kind's defaults.
  const checked = checkedParameters(made.kind, made.parameters)
  const fields = checked.parameters
  const resolved = file.graph ? resolveGraph(file.graph) : null
  const wanted = [
    ...recipe.maps.map(([, path]) => ({ path, linear: false })),
    ...(resolved ? graphTextures(resolved) : []),
  ]
  const loaded = new Map<string, Texture>()
  const textures: TextureClaim = new Set()
  const faults = checked.refused.map(fileFault)
  // Each picture by the URL it was read at, which carries its file's revision: a picture written
  // since is another shape, so the material is put on again rather than written in place — the
  // in-place write leaves its textures as they were.
  const urls = await Promise.all(
    wanted.map(async ({ path, linear }) => {
      try {
        const url = await assets.url(path)
        loaded.set(
          textureKey(path, linear),
          await claimTexture(engine, textures, path, url, linear),
        )
        return url
      } catch {
        faults.push(fileFault(`${path} could not be read`))
        return null
      }
    }),
  )
  let built: ReturnType<typeof buildGraph> | null
  let material: Material | undefined
  const maps: string[] = []
  try {
    built = resolved ? buildGraph(engine, resolved, file.domain, loaded) : null
    faults.push(...(built?.faults ?? []))
    material = engine.material[made.kind]({
      ...fields,
      ...(built?.graph ? { graph: built.graph } : {}),
    })
    // A slot the engine refuses throws before the claim is bound: the material made so far (it
    // holds no claim yet) is disposed and the claim given back.
    for (const [slot, path] of recipe.maps) {
      const texture = loaded.get(textureKey(path, false))
      if (!texture) continue
      material[slot] = texture
      maps.push(`${slot}=${path}`)
    }
  } catch (error) {
    material?.dispose()
    releaseClaim(textures)
    throw error
  }
  bindClaim(material, textures)
  // A switch written in place hides the mesh while the engine seats it again: only numbers and
  // colours are left to the in-place write (`fieldsShape`).
  const shape = JSON.stringify({
    member: made.kind,
    domain: file.domain,
    fields: fieldsShape(fields),
    graph: built?.shape ?? null,
    maps,
    urls,
  })
  const pictures = wanted.map(({ path }) => path)
  return { material, faults, shape, fields, values: built?.values ?? [], pictures, textures }
}

/**
 * Something that wears a material file — a mesh, or a light as its light pattern. The material
 * is shared with the wearers of the same file and sidedness in its scene, not across scenes: each
 * scene builds and lets go of its own, while their textures are the one shelf's (`textureShelf`).
 * A wearer that scripts changed has one of its own.
 */
type Wearer = {
  path: string
  doubleSided: boolean
  /** The file, then its parents, as the last build read them. */
  chain: string[]
  /** The file as the last build read it: a script's change builds from it, reading nothing. */
  resolved: ResolvedMaterial | null
  /** What scripts set on this wearer alone, over the file. */
  overrides: Record<string, ParameterValue>
  /** What wears it: a mesh, a light; nothing for an image's post-process material. */
  object: Object3D | null
  engine: Engine
  assets: AssetSource
  built: MaterialBuild | null
  /** The copy of its build it wears while a play writes its object's material
   *  (`ownMaterialFile`); null while it wears the build. */
  copy: Material | null
  /** Bumped by every build asked, so a slow one never overwrites a newer one. */
  asked: number
  /** Told the surface of each file read: where a mesh's maps go is its geometry's, no material's. */
  read?: (surface: MaterialDesc) => void
  wear(material: Material): void
  /** Its node not destroyed: whoever takes it out lets go of what it wears
   *  (`unwearMaterialFile`), hung or not hung yet, and an image's material is let go by its own. */
  alive(): boolean
  /** The world that draws its object: what it no longer wears is freed after a frame of it. */
  world: FrameWorld | undefined
  /** What the files its object wore before it built: still drawn there until its first build is
   *  put on in their place (`startWearing`). */
  replaces: Material[]
}

const wearers = new Set<Wearer>()

/** The wearer of each object — one at most: a new one lets go of the one before
 *  (`startWearing`) —, found without a walk of every wearer. Weak: a node no one let go of is held
 *  by its wearer alone (`wearers`), until its file's next build. */
const byObject = new WeakMap<Object3D, Wearer>()

/** What the files an object let go of built, kept on it until what takes their place is put on
 *  (`keepMaterialFileOn`); gone with a node no one let go of. */
const keptOn = new WeakMap<Object3D, Material[]>()

/** What `object`'s files built, handed back for the caller to release: what was kept on it, and
 *  what its wearer holds, that wearer let go (`forget`). */
function letGoOf(object: Object3D): Material[] {
  const kept = keptOn.get(object) ?? []
  keptOn.delete(object)
  const wearer = byObject.get(object)
  return wearer ? [...kept, ...forget(wearer)] : kept
}

/** How many wearers hold each shared material; one held by its wearer alone is not listed. */
const holders = new Map<Material, number>()

/** A wearer lets go of a material: freed once no wearer holds it. */
function release(material: Material): void {
  const left = (holders.get(material) ?? 1) - 1
  if (left > 0) return void holders.set(material, left)
  holders.delete(material)
  disposeMaterial(material)
}

/** A wearer let go: no build of it lands any more. What it holds — its build, and those it was to
 *  take the place of — is handed back, for the caller to release. */
function forget(wearer: Wearer): Material[] {
  wearers.delete(wearer)
  const { object } = wearer
  if (object && byObject.get(object) === wearer) byObject.delete(object)
  wearer.asked += 1
  const held = [...wearer.replaces]
  if (wearer.built) held.push(wearer.built.material)
  if (wearer.copy) held.push(wearer.copy)
  wearer.built = null
  wearer.copy = null
  wearer.replaces = []
  return held
}

/** A wearer let go: no build of it lands any more, and what it holds is freed. */
function drop(wearer: Wearer): void {
  for (const material of forget(wearer)) release(material)
}

/** `materials`, which their wearers hold no more, freed after `world`'s next frame, which may
 *  still draw them (`freeAfterFrame`), or at once without one. */
function releaseAfterFrame(materials: readonly Material[], world: FrameWorld | undefined): void {
  freeAfterFrame(
    materials.map(material => ({ dispose: () => release(material) })),
    world,
  )
}

/** What a play that writes a mesh's material carries from the copy it wore to the next one, as
 *  its file is built again: the values it wrote (`ownMaterialFile`). */
type KeptValues = (from: Material, to: Material) => void

/** The plays writing each object's material: while one does, it wears a copy of its own of its
 *  file's build (`ownMaterialFile`). Weak: a node gone takes its entry along. */
const owners = new WeakMap<Object3D, Set<KeptValues>>()

/** The one material `object` wears as its own, a mesh's, past a view's dressing: what a play wrote
 *  on before its file built. */
function wornBy(object: Object3D | null): Material | null {
  if (!object || !isMesh(object)) return null
  const material = ownMaterialOf(object)
  return Array.isArray(material) ? null : material
}

/**
 * Puts on `material`, `wearer`'s build: a copy of its own while a play writes its object's
 * material — the engine's copy (`clone`), the same program, nothing compiled, its textures held
 * by it too (`bindCopy`) —, what each play wrote on the copy it wore carried over, or on what the
 * mesh wore before this file's first build (its own material, another file's copy); the build
 * itself otherwise. The copy it wore goes after a frame of its world, which may still draw it.
 */
function dress(wearer: Wearer, material: Material): void {
  const plays = wearer.object ? owners.get(wearer.object) : undefined
  const last = wearer.copy
  let worn = material
  if (plays) {
    worn = material.clone()
    bindCopy(material, worn)
    const wrote = last ?? wornBy(wearer.object)
    if (wrote) for (const keep of plays) keep(wrote, worn)
  }
  wearer.copy = plays ? worn : null
  wearer.wear(worn)
  if (last) releaseAfterFrame([last], wearer.world)
}

/**
 * `object` wears a copy of its own of the material file it wears, while the play that asks it
 * writes its material: the other wearers of the file keep the build their scene shares, at no cost.
 * Made again from each build of the file that lands, `keep` carrying what the play wrote on the
 * last copy. An object that wears no file now wears its copy once it does. Returns what gives it
 * back: once no play holds it, the shared build is worn again, exactly, and the copy freed after a
 * frame.
 */
export function ownMaterialFile(object: Object3D, keep: KeptValues): () => void {
  const plays = cachedOn(owners, object, () => new Set<KeptValues>())
  plays.add(keep)
  const wearer = byObject.get(object)
  if (wearer?.built && !wearer.copy && wearer.alive()) dress(wearer, wearer.built.material)
  return () => {
    if (!plays.delete(keep) || plays.size > 0) return
    owners.delete(object)
    const worn = byObject.get(object)
    // A node destroyed with nothing let go of it keeps its copy until its wearer is dropped.
    if (worn?.built && worn.copy && worn.alive()) dress(worn, worn.built.material)
  }
}

/** What waits for the first build of the file each object wears to be put on (`onFirstBuild`). */
const firstBuilds = new WeakMap<Object3D, Set<() => void>>()

/**
 * Tells `told` once the first build of the material file `object` wears is put on — a material
 * of another kind, maybe, with fields the one worn until then lacks: what a sequence made before
 * waits for, to be made again. Null where nothing is to land: `object` wears no file, or its
 * file's build is on already. Returns what stops waiting.
 */
export function onFirstBuild(object: Object3D, told: () => void): (() => void) | null {
  const wearer = byObject.get(object)
  if (!wearer || wearer.built) return null
  const waiting = cachedOn(firstBuilds, object, () => new Set<() => void>())
  waiting.add(told)
  return () => void waiting.delete(told)
}

/**
 * A file read and built, as every wearer given it holds it: its values written once into the
 * material they hold (`written`), its faults told once (`told`).
 */
type Round = {
  resolved: ResolvedMaterial
  build: MaterialBuild
  /** The surface it was built from, a script's overrides on this wearer included. */
  surface: MaterialDesc
  /** Each material its values were written into, with the fields it holds since: the build's, any
   *  the engine refused there kept as they were. */
  written: WeakMap<Material, Record<string, MaterialParameterValue>>
  told: boolean
}

/** A build under way that the wearers built again with it join, and how many did. */
type Pending = { generation: number; round: Promise<Round>; takers: { count: number } }

/** The builds under way, by scene, then by file and sidedness. */
const pending = new WeakMap<Object3D, Map<string, Pending>>()

/** Bumped by every change of a file: a build started before it is no one's to join. */
let generation = 0

/** What the editor hears of each build: the faults its document shows on the nodes. */
type BuildListener = (path: string, faults: readonly GraphFault[]) => void
const listeners = new Set<BuildListener>()

export function onMaterialBuilt(listener: BuildListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function changedFields(
  held: Record<string, MaterialParameterValue>,
  next: Record<string, MaterialParameterValue>,
): Record<string, MaterialParameterValue> {
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => held[key] !== value))
}

/**
 * `next`'s values written into the material `held` wears, nothing compiled: its changed fields —
 * the pairs read against `next`'s, which they join — and its graph's values. The fields the
 * material holds since: `next`'s, any the engine refused kept as they were, so the next edit of
 * one writes it again; none refused, the usual case, the wearers share `next`'s.
 */
function writeInPlace(
  held: MaterialBuild,
  next: MaterialBuild,
  path: string,
): Record<string, MaterialParameterValue> {
  const changed = changedFields(held.fields, next.fields)
  // A refused field keeps what the material held (`kept` below says so to the next round).
  const refused = applyMaterialFields(held.material, changed, next.fields, held.fields)
  warnRefused(held.material, path, refused)
  const graph = held.material.graph
  for (const [name, value] of next.values) graph?.set(name, value)
  // Every name `next` has, `held` has too: they are part of the shape (`fieldsShape`).
  const kept = refused.map(fieldOf).map(name => [name, held.fields[name]])
  return kept.length ? { ...next.fields, ...Object.fromEntries(kept) } : next.fields
}

/** The wearer's file read (or, `reread` false, the one it last read) and built. */
async function built(wearer: Wearer, reread: boolean): Promise<Round> {
  const { engine, assets } = wearer
  const resolved =
    reread || !wearer.resolved ? await resolveMaterial(wearer.path, assets) : wearer.resolved
  const file =
    Object.keys(wearer.overrides).length > 0
      ? withOverrides(resolved.file, wearer.overrides)
      : resolved.file
  const build = await buildMaterialFile(engine, file, assets, wearer.doubleSided)
  build.faults.unshift(...resolved.faults)
  return { resolved, build, surface: file.surface, written: new WeakMap(), told: false }
}

/**
 * The build a wearer is given: the one its scene is making of the same file and sidedness, joined,
 * or a new one the next wearers built again join. One of its own for a wearer that scripts changed
 * or that hangs in no scene.
 */
function roundOf(wearer: Wearer, reread: boolean): Promise<Round> {
  const scene = sceneOf(wearer.object)
  if (!scene || !reread || Object.keys(wearer.overrides).length > 0) return built(wearer, reread)
  const inScene = cachedOn(pending, scene, () => new Map<string, Pending>())
  const key = `${wearer.doubleSided}|${wearer.path}`
  const known = inScene.get(key)
  if (known?.generation === generation) {
    known.takers.count += 1
    return known.round
  }
  const takers = { count: 1 }
  const forget = () => {
    if (inScene.get(key)?.round === round) inScene.delete(key)
  }
  const round = built(wearer, true).then(
    made => {
      // Counted before any taker holds it: no one joins once it has landed.
      forget()
      if (takers.count > 1) holders.set(made.build.material, takers.count)
      return made
    },
    (error: unknown) => {
      forget()
      throw error
    },
  )
  inScene.set(key, { generation, round, takers })
  return round
}

/** Builds the wearer again: its files read again, or (`reread` false) a script's change alone. */
async function rebuild(wearer: Wearer, reread = true): Promise<void> {
  const asked = ++wearer.asked
  // A wearer is hung in the task that dresses it: by now, its scene is known to share a build in.
  await Promise.resolve()
  if (asked !== wearer.asked) return
  // Its node destroyed with nothing let go of it: nothing is read or built for it, what it held is
  // freed, and it is built again no more.
  if (!wearer.alive()) return drop(wearer)
  let round: Round
  try {
    round = await roundOf(wearer, reread)
    wearer.resolved = round.resolved
    wearer.chain = round.resolved.chain
  } catch (error) {
    if (asked !== wearer.asked) return
    const message = messageOf(error)
    for (const listener of listeners) listener(wearer.path, [fileFault(message)])
    console.warn(`[trillion3d-editor] material ${wearer.path}: ${message}`)
    return
  }
  const next = round.build
  // Asked again since, or its wearer went meanwhile: what this build made is no one's.
  if (asked !== wearer.asked) return release(next.material)
  // Its node destroyed with nothing let go of it: dressed no more.
  if (!wearer.alive()) {
    drop(wearer)
    return release(next.material)
  }
  if (!round.told) {
    round.told = true
    for (const listener of listeners) listener(wearer.path, next.faults)
  }
  wearer.read?.(round.surface)
  const held = wearer.built
  if (held && held.shape === next.shape) {
    // Values alone moved: written into the material the wearers already hold, once for all of
    // them, nothing compiled.
    const fields = cachedOn(round.written, held.material, () =>
      writeInPlace(held, next, wearer.path),
    )
    // The textures are those of the material kept, which `next`'s release does not touch.
    wearer.built = { ...next, fields, material: held.material, textures: held.textures }
    release(next.material)
    // A copy of its own follows the edit: made again from the build, what its plays wrote kept.
    if (wearer.copy) dress(wearer, held.material)
    return
  }
  wearer.built = next
  dress(wearer, next.material)
  // What it wore until now — its last build, the files it took the place of — goes once a frame
  // drew this one.
  const off = held ? [...wearer.replaces, held.material] : wearer.replaces
  wearer.replaces = []
  releaseAfterFrame(off, wearer.world)
  if (!held && wearer.object) {
    const waiting = firstBuilds.get(wearer.object)
    firstBuilds.delete(wearer.object)
    for (const told of waiting ?? []) told()
  }
}

/**
 * The scene an object hangs in, through every node above it: none under an actor taken out of the
 * level, or destroyed with its run (whose nodes throw when read). It is hung in the task that
 * dresses it, before its first build lands.
 */
export function sceneOf(object: Object3D | null): Object3D | null {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node._alive) return null
    if ('isScene' in node) return node
  }
  return null
}

/**
 * Starts wearing `path`: built now, and again whenever a file of its chain changes, until let go
 * (`unwearMaterialFile`, an image's `release`) — an object not hung yet, or placed after its other
 * files are read (a light), wears it all the same. A file the object wore before builds for it no
 * more, and what it built stays on until this one's first build takes its place, then goes after
 * a frame of `world`. Returns what lets it go at once and the first build, which settles whatever
 * it makes of it.
 */
function startWearing(
  engine: Engine,
  object: Object3D | null,
  path: string,
  doubleSided: boolean,
  assets: AssetSource,
  wear: (material: Material) => void,
  read?: (surface: MaterialDesc) => void,
  world?: FrameWorld,
): { letGo: () => void; built: Promise<void> } {
  const replaces = object ? letGoOf(object) : []
  const wearer: Wearer = {
    path,
    doubleSided,
    chain: [path],
    resolved: null,
    overrides: {},
    object,
    engine,
    assets,
    built: null,
    copy: null,
    asked: 0,
    read,
    wear,
    alive: object ? () => object._alive : () => true,
    world,
    replaces,
  }
  wearers.add(wearer)
  if (object) byObject.set(object, wearer)
  // Read and built, but its object would not take it: said here, where every caller
  // hears it end (`wearBlendable`, `wearLightPattern`).
  const built = rebuild(wearer).catch((error: unknown) =>
    console.warn(`[trillion3d-editor] material ${path} could not be worn: ${messageOf(error)}`),
  )
  underWay(world, built)
  return { letGo: () => drop(wearer), built }
}

/**
 * A mesh dressed in a material file once it is built; what it wears shows until then — its own
 * material, or the file it wore before. `world` draws it: what it wears no more is freed after
 * a frame of it.
 */
export function wearMaterialFile(
  engine: Engine,
  mesh: Mesh,
  path: string,
  doubleSided: boolean,
  assets: AssetSource,
  read?: (surface: MaterialDesc) => void,
  world?: FrameWorld,
): void {
  const wear = (material: Material) => wearOwn(mesh, material)
  startWearing(engine, mesh, path, doubleSided, assets, wear, read, world)
}

/**
 * Lets go of the material files `object` wears: no build of them lands on it any more. What they
 * built, what they were to take the place of, and what files it left kept on it
 * (`keepMaterialFileOn`), is released after `world`'s next frame
 * (`freeAfterFrame`), which may still draw the object as it stood — taken out, or its own
 * material put back on — or at once without one.
 */
export function unwearMaterialFile(object: Object3D, world?: FrameWorld): void {
  releaseAfterFrame(letGoOf(object), world)
}

/**
 * Lets go of the material files `object` wears — no build of them lands on it any more — while
 * what they built stays on it, drawn until what takes its place is put on: a file it wears next
 * (`startWearing`), or its own material once its pictures are in, after which
 * `unwearMaterialFile` releases it.
 */
export function keepMaterialFileOn(object: Object3D): void {
  const kept = letGoOf(object)
  if (kept.length > 0) keptOn.set(object, kept)
}

/** A light's light pattern from a material file of that domain; `world` draws the light. */
export function wearLightPattern(
  engine: Engine,
  light: Light,
  path: string,
  assets: AssetSource,
  world?: FrameWorld,
): Promise<void> {
  const wear = (material: Material) => {
    light.lightPattern = material
  }
  return startWearing(engine, light, path, false, assets, wear, undefined, world).built
}

/** A post-process material file joined to an image, until it is let go. */
export type WornBlendable = {
  /** Joins the image with another weight: the material it holds is kept, nothing builds. */
  weigh(weight: number): void
  /** Takes it out of the image, and frees its build, one still on its way too. */
  release(): void
}

/**
 * A post-process material file joined to an image (`world.effects.blendables`) with its weight:
 * built, and built again on every change of its file, until it is let go. `world` waits for its
 * first build (`worldSettled`).
 */
export function wearBlendable(
  engine: Engine,
  blendables: Blendables,
  path: string,
  weight: number,
  assets: AssetSource,
  world?: FrameWorld,
): WornBlendable {
  let worn: Material | null = null
  const join = (material: Material) => {
    try {
      blendables.add(material, weight)
      worn = material
    } catch (error) {
      console.warn(`[trillion3d-editor] ${path} joins no image: ${messageOf(error)}`)
    }
  }
  const leave = () => {
    if (worn) blendables.remove(worn)
    worn = null
  }
  // An image's material is there until `release` lets it go.
  const { letGo, built } = startWearing(engine, null, path, false, assets, material => {
    leave()
    join(material)
  })
  underWay(world, built)
  return {
    weigh(next) {
      if (next === weight) return
      weight = next
      const held = worn
      leave()
      if (held) join(held)
    },
    release() {
      leave()
      letGo()
    },
  }
}

/** Another project opened: what was worn of the last one is let go. */
export function forgetMaterials(): void {
  generation += 1
  for (const wearer of [...wearers]) drop(wearer)
}

/** Every wearer `reads` picks, built again — a build under way is no one's to join. */
function rebuildWhere(reads: (wearer: Wearer) => boolean): void {
  generation += 1
  // Settled, not awaited: a wearer's own failure after its file is read is no one's to catch.
  void Promise.allSettled([...wearers].filter(reads).map(wearer => rebuild(wearer)))
}

/** A material file changed: every wearer whose chain holds it is built again, once per scene. */
export function materialChanged(path: string): void {
  rebuildWhere(wearer => wearer.chain.includes(path))
}

/**
 * A picture changed — written, or painted and not saved yet: every wearer whose last build read it
 * is built again, its textures read at the picture's new URL — what is painted shows on what
 * wears the material.
 */
export function pictureChanged(path: string): void {
  // One whose first build is still under way may have read it already: built again too.
  const reads = (wearer: Wearer) => wearer.built?.pictures.includes(path) ?? true
  if (![...wearers].some(reads)) return
  rebuildWhere(reads)
}

/**
 * The material file an object wears, as a script changes it: its parameters set on this wearer
 * alone, over the file, kept through the file's rebuilds. A graph
 * parameter's number or colour is written into the material at once; anything else (an image, a
 * switch, a base attribute) builds it again, a switch compiling it.
 */
export type WornMaterial = {
  readonly path: string
  /** Its parameters as this wearer draws them; empty until the file is first read. */
  parameters(): MaterialParameter[]
  /** Sets a parameter on this wearer; refused when the file has none of that name or type. */
  set(name: string, value: ParameterValue): void
  /** Gives every parameter back to the file. */
  reset(): void
}

/** What `object` wears from a material file, or null when it wears none. */
export function wornMaterial(object: Object3D): WornMaterial | null {
  const wearer = byObject.get(object)
  if (!wearer?.alive()) return null
  const drawn = () =>
    wearer.resolved ? withOverrides(wearer.resolved.file, wearer.overrides) : null
  return {
    path: wearer.path,
    parameters: () => {
      const file = drawn()
      return file ? parametersOf(file) : []
    },
    set(name, value) {
      const file = drawn()
      const parameter = file && parametersOf(file).find(one => one.name === name)
      if (file && !parameter) throw new Error(`${wearer.path} has no parameter "${name}"`)
      // One source of truth: the file's declared width, for `parameters()`, this check and the
      // overrides; the program catches up on its rebuild.
      const refused = parameter && refusedValue(parameter, value, parameter.value)
      if (refused) throw new Error(refused)
      wearer.overrides = { ...wearer.overrides, [name]: value }
      const material = wearer.built?.material
      const graph = material?.graph
      const program = wearer.built?.values.find(([held]) => held === name)?.[1]
      // The program built may not be at the file's width yet: a value of another length waits for
      // its rebuild rather than being written into it.
      const fits = Array.isArray(value)
        ? Array.isArray(program) && program.length === value.length
        : program !== undefined && !Array.isArray(program)
      // A graph's number or colour goes straight into the material, when this wearer holds it
      // alone and wears it: nothing is built. A material its scene shares is left to the others;
      // a copy a play writes (`ownMaterialFile`) is made again from the build.
      const alone = material !== undefined && !holders.has(material) && !wearer.copy
      if (graph && fits && alone && (typeof value === 'number' || Array.isArray(value))) {
        graph.set(name, value)
        return
      }
      void rebuild(wearer, false)
    },
    reset() {
      wearer.overrides = {}
      void rebuild(wearer, false)
    },
  }
}
