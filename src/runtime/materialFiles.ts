import type {
  Blendables,
  Light,
  Material,
  MaterialGraph,
  Mesh,
  Object3D,
  Texture,
} from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { cachedOn } from '@/engines/core/cachedOn'
import type { MaterialDesc } from '@/model/level'
import {
  MaterialAsset,
  propertiesOver,
  type MaterialFile,
  type ParameterValue,
} from '@/model/materialAsset'
import { callsFunctions, flattenFunctions, functionPreview } from '@/model/materialFunctions'
import { readMaterialText } from '@/model/materialMtlx'
import {
  fitsParameter,
  parametersOf,
  withOverrides,
  type MaterialParameter,
} from '@/model/materialParameters'
import { applyMaterialFields, checkedParameters, fieldOf, warnRefused } from './objectFields'
import type { AssetSource } from './build'
import { drawableMaterialFields } from './drawableFields'
import {
  buildGraph,
  graphTextures,
  resolveGraph,
  textureKey,
  type GraphFault,
} from './materialGraph'
import { fieldsShape, materialRecipe, type MaterialParameterValue } from './materialParams'
import { messageOf } from '@shared/guards'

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
  if (file.surface.kind === 'shadow') return {}
  switch (blendMode) {
    case 'opaque':
      return { transparent: false, alphaTest: 0 }
    case 'masked':
      return file.graph
        ? { transparent: false, alphaTest: 0, opacityMaskClipValue }
        : { transparent: false, alphaTest: opacityMaskClipValue }
    case 'translucent':
      return { transparent: true, blending: 'normal' }
    case 'additive':
      return { transparent: true, blending: 'additive' }
    case 'modulate':
      return { transparent: true, blending: 'multiply' }
  }
}

/**
 * The textures a scene's wearers have read, by image, colour space and URL — kept across their
 * rebuilds, so a parameter moved does not read its images again. Never shared between scenes:
 * each world draws on its own device, and an engine object worn in two worlds is drawn in one of
 * them only (`ecarts-moteur.md`).
 */
export type TextureShelf = Map<string, Promise<Texture>>

/**
 * Pictures of earlier revisions taken off a shelf: freed once the wearers that read them have
 * been built again from the new one (`pictureChanged`) — freed sooner, a material still drawn
 * would sample nothing for a frame.
 */
const retired: Promise<Texture>[] = []

/** `url` is the one the build was shaped by (`buildMaterialFile`): the two never disagree. */
function textureOf(
  engine: Engine,
  shelf: TextureShelf,
  path: string,
  url: string,
  linear: boolean,
): Promise<Texture> {
  const picture = `${textureKey(path, linear)}@`
  const key = `${picture}${url}`
  let loading = shelf.get(key)
  if (!loading) {
    // An earlier revision of the picture is no one's to read again once this one is asked for.
    for (const [held, old] of shelf)
      if (held.startsWith(picture)) {
        shelf.delete(held)
        retired.push(old)
      }
    loading = engine.loader.texture(url).then(texture => {
      texture.wrapS = 'repeat'
      texture.wrapT = 'repeat'
      if (linear) texture.colorSpace = 'linear'
      return texture
    })
    // A picture that failed is asked again the next time, not kept as a failure.
    loading.catch(() => shelf.delete(key))
    shelf.set(key, loading)
  }
  return loading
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
}

/**
 * The engine material of a domain: a surface of the recipe's family, a light function, a
 * post-process material where it joins the image, or a volume voxelised into the fog. Made of the
 * parameters the engine takes alone (`checkedParameters`), its constructor checking none: those
 * refused are said in `refused`. A surface's `fields` were tried already.
 */
function domainMaterial(
  engine: Engine,
  file: MaterialFile,
  fields: Record<string, MaterialParameterValue>,
  member: ReturnType<typeof materialRecipe>['member'],
  graph: MaterialGraph | undefined,
  refused: string[],
): Material {
  const worn = graph ? { graph } : {}
  const { properties, surface } = file
  const checked = (kind: string, parameters: Record<string, MaterialParameterValue>) => {
    const tried = checkedParameters(kind, parameters)
    refused.push(...tried.refused)
    return tried.parameters
  }
  switch (file.domain) {
    case 'lightFunction':
      return engine.material.lightFunction({
        ...checked('lightFunction', {
          emissive: surface.emissive ?? '#ffffff',
          emissiveIntensity: surface.emissiveIntensity ?? 1,
        }),
        ...worn,
      })
    case 'postProcess':
      return engine.material.postProcess({
        ...checked('postProcess', {
          blendableLocation: properties.blendableLocation,
          blendablePriority: properties.blendablePriority,
          blendableOutputAlpha: properties.blendableOutputAlpha,
        }),
        ...worn,
      })
    case 'volume':
      return engine.material.volume({
        ...checked('volume', {
          albedo: surface.color,
          emissive: surface.emissive ?? '#000000',
          emissiveIntensity: surface.emissiveIntensity ?? 1,
        }),
        ...worn,
      })
    case 'surface':
      return engine.material[member]({ ...fields, ...worn })
  }
}

/** The engine material of a resolved material file, its maps and its graph's images loaded. */
export async function buildMaterialFile(
  engine: Engine,
  file: MaterialFile,
  assets: AssetSource,
  doubleSided: boolean,
  shelf: TextureShelf = new Map(),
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
  // A surface is made of the fields the engine takes alone, its constructor checking none of them:
  // the others are the file's faults, left to the kind's defaults. Another domain's material is
  // made of its own few (`domainMaterial`).
  const surfaced =
    file.domain === 'surface'
      ? checkedParameters(recipe.member, given)
      : { parameters: given, refused: [] }
  const fields = surfaced.parameters
  const resolved = file.graph ? resolveGraph(file.graph) : null
  const wanted = [
    ...recipe.maps.map(([, path]) => ({ path, linear: false })),
    ...(resolved ? graphTextures(resolved) : []),
  ]
  const loaded = new Map<string, Texture>()
  const faults: GraphFault[] = []
  const refused = [...surfaced.refused]
  // Each picture by the URL it was read at, which carries its file's revision: a picture written
  // since is another shape, so the material is put on again rather than written in place — the
  // in-place write leaves its textures as they were.
  const urls = await Promise.all(
    wanted.map(async ({ path, linear }) => {
      try {
        const url = await assets.url(path)
        loaded.set(textureKey(path, linear), await textureOf(engine, shelf, path, url, linear))
        return url
      } catch {
        faults.push({ node: null, output: null, message: `${path} could not be read` })
        return null
      }
    }),
  )
  const built = resolved ? buildGraph(engine, resolved, file.domain, loaded) : null
  faults.push(...(built?.faults ?? []))
  const graph = built?.graph ?? undefined
  const material = domainMaterial(engine, file, fields, recipe.member, graph, refused)
  // What the engine refused of the file, said with its other faults.
  faults.push(...refused.map(message => ({ node: null, output: null, message })))
  const maps: string[] = []
  for (const [slot, path] of recipe.maps) {
    const texture = loaded.get(textureKey(path, false))
    if (!texture) continue
    material[slot] = texture
    maps.push(`${slot}=${path}`)
  }
  // A switch written in place hides the mesh while the engine seats it again: only numbers and
  // colours are left to the in-place write (`fieldsShape`).
  const shape = JSON.stringify({
    member: recipe.member,
    domain: file.domain,
    fields: fieldsShape(fields),
    graph: built?.shape ?? null,
    maps,
    urls,
  })
  const pictures = wanted.map(({ path }) => path)
  return { material, faults, shape, fields, values: built?.values ?? [], pictures }
}

/**
 * Something that wears a material file — a mesh, or a light as its light function. The material
 * is shared with the wearers of the same file and sidedness in its scene, never across scenes:
 * each world draws on its own device, and a material worn in two would be dark in one of them.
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
  /** Its images while it hangs in no scene, whose shelf it reads otherwise. */
  shelf: TextureShelf
  /** Bumped by every build asked, so a slow one never overwrites a newer one. */
  asked: number
  /** Told the surface of each file read: where a mesh's maps go is its geometry's, no material's. */
  read?: (surface: MaterialDesc) => void
  wear(material: Material): void
  /** Still there: hung in a scene, or an image's material not let go. */
  alive(): boolean
}

const wearers = new Set<Wearer>()

/** How many wearers hold each shared material; one held by its wearer alone is not listed. */
const holders = new Map<Material, number>()

/** A wearer lets go of a material: freed once no wearer holds it. */
function release(material: Material): void {
  const left = (holders.get(material) ?? 1) - 1
  if (left > 0) return void holders.set(material, left)
  holders.delete(material)
  material.dispose()
}

/** A wearer let go: no build of it lands any more, and the material built for it is freed. */
function drop(wearer: Wearer): void {
  wearers.delete(wearer)
  wearer.asked += 1
  if (wearer.built) release(wearer.built.material)
  wearer.built = null
}

/** Each scene's images, read once for all its wearers. */
const shelves = new WeakMap<Object3D, TextureShelf>()

const shelfOf = (scene: Object3D): TextureShelf => cachedOn(shelves, scene, () => new Map())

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
async function built(wearer: Wearer, reread: boolean, shelf: TextureShelf): Promise<Round> {
  const { engine, assets } = wearer
  const resolved =
    reread || !wearer.resolved ? await resolveMaterial(wearer.path, assets) : wearer.resolved
  const file =
    Object.keys(wearer.overrides).length > 0
      ? withOverrides(resolved.file, wearer.overrides)
      : resolved.file
  const build = await buildMaterialFile(engine, file, assets, wearer.doubleSided, shelf)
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
  const shelf = scene ? shelfOf(scene) : wearer.shelf
  if (!scene || !reread || Object.keys(wearer.overrides).length > 0)
    return built(wearer, reread, shelf)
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
  const round = built(wearer, true, shelf).then(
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
  let round: Round
  try {
    round = await roundOf(wearer, reread)
    wearer.resolved = round.resolved
    wearer.chain = round.resolved.chain
  } catch (error) {
    if (asked !== wearer.asked) return
    const message = messageOf(error)
    for (const listener of listeners) listener(wearer.path, [{ node: null, output: null, message }])
    console.warn(`[trillion3d-editor] material ${wearer.path}: ${message}`)
    return
  }
  const next = round.build
  // Asked again since, or its wearer went meanwhile: what this build made is no one's.
  if (asked !== wearer.asked) return release(next.material)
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
    wearer.built = { ...next, fields, material: held.material }
    release(next.material)
    return
  }
  wearer.built = next
  wearer.wear(next.material)
  if (held) release(held.material)
}

/**
 * The scene an object hangs in, through every node above it: none under an actor taken out of the
 * level, or destroyed with its run (whose nodes throw when read). It is hung in the task that
 * dresses it, before its first build lands.
 */
function sceneOf(object: Object3D | null): Object3D | null {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node._alive) return null
    if ('isScene' in node) return node
  }
  return null
}

/** Whether an object hangs in a scene: one that does not wears nothing more. */
const attached = (object: Object3D): boolean => sceneOf(object) !== null

/**
 * Starts wearing `path`: built now, and again whenever a file of its chain changes, while `object`
 * hangs in a scene — an image's material, with none, until let go. Returns what lets it go at once.
 */
function startWearing(
  engine: Engine,
  object: Object3D | null,
  path: string,
  doubleSided: boolean,
  assets: AssetSource,
  wear: (material: Material) => void,
  read?: (surface: MaterialDesc) => void,
): () => void {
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
    shelf: new Map(),
    asked: 0,
    read,
    wear,
    alive: object ? () => attached(object) : () => true,
  }
  wearers.add(wearer)
  void rebuild(wearer)
  return () => drop(wearer)
}

/** A mesh dressed in a material file once it is built; its own material shows until then. */
export function wearMaterialFile(
  engine: Engine,
  mesh: Mesh,
  path: string,
  doubleSided: boolean,
  assets: AssetSource,
  read?: (surface: MaterialDesc) => void,
): void {
  const wear = (material: Material) => {
    mesh.material = material
  }
  startWearing(engine, mesh, path, doubleSided, assets, wear, read)
}

/** Lets go of the material file `mesh` wears, which stays in the scene: another file, or its own
 *  material, takes its place. */
export function unwearMaterialFile(mesh: Mesh): void {
  for (const wearer of [...wearers]) if (wearer.object === mesh) drop(wearer)
}

/** A light's light function from a material file of that domain. */
export function wearLightFunction(
  engine: Engine,
  light: Light,
  path: string,
  assets: AssetSource,
): void {
  startWearing(engine, light, path, false, assets, material => {
    light.lightFunction = material
  })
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
 * built, and built again on every change of its file, until it is let go.
 */
export function wearBlendable(
  engine: Engine,
  blendables: Blendables,
  path: string,
  weight: number,
  assets: AssetSource,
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
  const letGo = startWearing(engine, null, path, false, assets, material => {
    leave()
    join(material)
  })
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

/** Lets go every wearer no longer hung in a scene: a run of the level ended, an actor left it. */
export function releaseDetachedMaterials(): void {
  for (const wearer of [...wearers]) if (!wearer.alive()) drop(wearer)
}

/** Another project opened: what was worn of the last one is let go. */
export function forgetMaterials(): void {
  generation += 1
  for (const wearer of [...wearers]) drop(wearer)
  freeRetired()
}

/** The pictures of earlier revisions, freed: nothing built reads them any more. */
function freeRetired(): void {
  for (const old of retired.splice(0))
    void old.then(
      texture => texture.dispose(),
      () => {},
    )
}

/** Every wearer `reads` picks, built again — a build under way is no one's to join. */
function rebuildWhere(reads: (wearer: Wearer) => boolean): Promise<unknown> {
  generation += 1
  releaseDetachedMaterials()
  return Promise.allSettled([...wearers].filter(reads).map(wearer => rebuild(wearer)))
}

/** A material file changed: every wearer whose chain holds it is built again, once per scene. */
export function materialChanged(path: string): void {
  void rebuildWhere(wearer => wearer.chain.includes(path))
}

/**
 * A picture changed — written, or painted and not saved yet: every wearer whose last build read it
 * is built again, its textures read at the picture's new URL — what is painted shows on what
 * wears the material.
 */
export function pictureChanged(path: string): void {
  // One whose first build is still under way may have read it already: built again too.
  const reads = (wearer: Wearer) => wearer.built?.pictures.includes(path) ?? true
  if (![...wearers].some(reads)) return freeRetired()
  const settling = rebuildWhere(reads)
  const asked = generation
  // A newer change asked builds of its own since: the last one to settle frees what they left.
  void settling.then(() => {
    if (generation === asked) freeRetired()
  })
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
  const wearer = [...wearers].find(one => one.object === object && one.alive())
  if (!wearer) return null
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
      if (parameter && !fitsParameter(parameter.type, value))
        throw new Error(`"${name}" is a ${parameter.type} parameter`)
      wearer.overrides = { ...wearer.overrides, [name]: value }
      const material = wearer.built?.material
      const graph = material?.graph
      const live = wearer.built?.values.some(([held]) => held === name)
      // A graph's number or colour goes straight into the material, when this wearer holds it
      // alone: nothing is built. A material its scene shares is left to the others.
      const alone = material !== undefined && !holders.has(material)
      if (graph && live && alone && (typeof value === 'number' || Array.isArray(value))) {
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
