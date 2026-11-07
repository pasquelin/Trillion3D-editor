import { z } from 'zod'
import { NEUTRAL_ADJUSTMENTS, readAdjustments } from '@shared/domain/adjustments'
import {
  anglesFromDirection,
  clampElevation,
  directionFromAngles,
  normalizeAzimuth,
  POLE_LIMIT,
} from '@shared/domain/angles'
import type { AssetType } from '@shared/domain/asset'
import { colourFromLinearRgb, linearRgbOf, readColor } from '@shared/domain/color'
import { isUnder } from '@shared/domain/folder'
import {
  createSkyboxContent,
  DEFAULT_ENVIRONMENT,
  DEFAULT_SUN,
  type SkyboxContent,
} from '@shared/domain/skybox'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import { isRecord, readBoolean, readNumber, readPositive, readString } from '@shared/guards'
import { parsedJson } from '@shared/text'
import { dirname, extname } from '@/vfs/types'
import { Color } from './level'
import { linkFrom, pathFrom } from './materialMtlx'
import { assetKindOf, SKYBOX_EXTENSION } from './project'

/**
 * A sky as its file holds it — AI Desktop Studio's `gltfSky.ts`, `skyboxState.ts` and the pieces of
 * `shared/domain/gltf.ts` it reads, so one `.gltf` opens in both. The split is ADS's: the standard
 * part is what another application reads, a directional light for the sun and a node rotation for
 * the horizon, and the state rides whole in `extras`.
 *
 * ADS's state names its picture by a catalogue id the editor has none of, and writes the picture's
 * path on the Horizon node as well. Here that path alone says it: no `source` rides in the state,
 * and ADS relinks from the path, as it does for a sky copied into another project.
 */

/** A 360° video, which a sky plays as the engine's own examples do. ADS's skies are pictures. */
export const isSkyVideo = (path: string): boolean => assetKindOf(path) === 'video'

/** What a sky can hang, and what a drop on one and its picker are asked for. */
export const SKY_SOURCE_KINDS: readonly AssetType[] = ['texture', 'video']

/**
 * A picture a sky can hang: any picture of the project, or an OpenEXR panorama, which a sky decodes
 * itself (`openPicture`). Not a picture to the rest of the project: no texture slot or tile reads
 * one, and a terrain's heightmap is one too.
 */
const isSkyPicture = (path: string): boolean =>
  assetKindOf(path) === 'texture' || extname(path) === '.exr'

/** Any picture of the project, or a 360° video. */
export const isSkySource = (path: string): boolean => isSkyPicture(path) || isSkyVideo(path)

/**
 * Whether a level's path names a sky document rather than what hangs by itself. By its extension,
 * not by its folder: a game does not know where the project keeps its skies, and no `.gltf` hangs.
 */
export const isSkyDocument = (path: string): boolean => extname(path) === SKYBOX_EXTENSION

/**
 * What a level may hang (`LevelSettings.skybox`): a sky document, or what a sky hangs. By the
 * editor's kinds, as the slot offers and takes them (`skybox`, `SKY_SOURCE_KINDS`): a `.gltf` outside
 * the skyboxes folder is a model, which a game would fail to read as a sky.
 */
export const canHang = (path: string): boolean =>
  assetKindOf(path) === 'skybox' || isSkySource(path)

/**
 * Whether opening a file means its sky — ADS's `filingTypeOf`: a picture filed under the skyboxes
 * folder is a skybox, where the extension alone would read it as an image. A face of a set an
 * export wrote (`faces`, the project's `exportedFaces`) is one sixth of a sky: that stays a picture.
 */
export const opensAsSky = (
  path: string,
  skyboxFolder: string,
  faces: ReadonlySet<string>,
): boolean => isSkyPicture(path) && isUnder(path, skyboxFolder) && !faces.has(path)

/** ADS's ranges (`SkyboxInspector`): what the panel's sliders and an agent's input are bound to. */
const SUN_ANGLE_STEP = 0.01
/** Radians, just short of the poles, where the azimuth stops meaning anything. */
export const SUN_ELEVATION = { min: -POLE_LIMIT, max: POLE_LIMIT, step: SUN_ANGLE_STEP }
/** Radians, one turn from +Z towards +X. */
export const SUN_AZIMUTH = { min: 0, max: Math.PI * 2, step: SUN_ANGLE_STEP }
export const SUN_INTENSITY = { min: 0, max: 10, step: 0.05 }
export const ENVIRONMENT_INTENSITY = { min: 0, max: 4, step: 0.05 }

/**
 * What a sky's file may say once read. The dials stay unbounded numbers: a slider's range is what a
 * person and an agent can ask for, and a file from elsewhere past it is read as it stands, as ADS's
 * `readAdjustments` does.
 */
export const SkyboxContentSchema: z.ZodType<SkyboxContent> = z.object({
  source: z.object({ path: z.string().min(1) }).nullable(),
  adjustments: z.object({
    exposure: z.number(),
    contrast: z.number(),
    saturation: z.number(),
    temperature: z.number(),
    tint: z.number(),
    rotationY: z.number(),
    blur: z.number(),
  }),
  sun: z.object({
    elevation: z.number().min(SUN_ELEVATION.min).max(SUN_ELEVATION.max),
    azimuth: z.number().min(SUN_AZIMUTH.min).max(SUN_AZIMUTH.max),
    intensity: z.number().min(0),
    color: Color,
  }),
  environment: z.object({ intensity: z.number().min(0), showBackground: z.boolean() }),
  generation: z
    .object({
      modelId: z.string(),
      modelLabel: z.string(),
      prompt: z.string(),
      seed: z.number().optional(),
    })
    .optional(),
})

const GLTF_VERSION = '2.0'

/** The one extension a sky writes, and what ADS's file layer reads a sun from. */
export const KHR_LIGHTS_PUNCTUAL = 'KHR_lights_punctual'

/** Who wrote the file. ADS reads no value of it; this one names the application that did. */
const GLTF_GENERATOR = 'Trillion3D Editor'

/** ADS's `DOCUMENT_ID_KEY` and `DOCUMENT_KIND_KEY`: a `.gltf` may be a scene, and says which. */
const DOCUMENT_ID_KEY = 'documentId'
const DOCUMENT_KIND_KEY = 'documentKind'

/** Where the picture hangs and what carries the horizon rotation, and the sun's node. */
const HORIZON_NODE = 'Horizon'
const SUN_NODE = 'Sun'

type GltfQuaternion = readonly [number, number, number, number]

type GltfExtras = Record<string, unknown>

type GltfNode = {
  name: string
  rotation: GltfQuaternion
  extensions?: Record<string, unknown>
  extras?: GltfExtras
}

/** One light of `KHR_lights_punctual`. `color` is LINEAR, as the extension states. */
type GltfPunctualLight = {
  type: 'directional' | 'point' | 'spot'
  name: string
  color: readonly number[]
  intensity: number
}

/** A sky's file, in the order ADS's file layer writes it: identity first, so a listing reads it. */
type SkyFile = {
  asset: { version: string; generator: string; extras: GltfExtras }
  scene: number
  scenes: readonly { extras: GltfExtras; name: string; nodes: readonly number[] }[]
  nodes: readonly GltfNode[]
  extensionsUsed: readonly string[]
  extensions: Record<string, unknown>
  extras: GltfExtras
}

/** Whether a payload is glTF at all: `asset.version` is the one field the specification requires. */
function isGltfDocument(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && isRecord(value.asset) && typeof value.asset.version === 'string'
}

/**
 * A sky file's text as the glTF it holds. Refused when it is JSON but no glTF: a save would write a
 * sky over what it does not understand, and a game would hang nothing from it.
 */
export function gltfOfSkyText(text: string, path: string): Record<string, unknown> {
  const payload: unknown = JSON.parse(text)
  if (!isGltfDocument(payload)) throw new Error(`${path} is not a glTF file`)
  return payload
}

/** What rides under ADS's key of an `extras`, or nothing — never a partial object. */
function gltfStudioExtras(extras: unknown): Record<string, unknown> {
  if (!isRecord(extras)) return {}
  const studio = extras[STUDIO_METADATA_KEY]
  return isRecord(studio) ? studio : {}
}

/**
 * The lights the extension declares, in the order nodes index them. Mapped rather than filtered:
 * a node names its light by position, and an entry dropped would shift every light after it.
 */
function gltfPunctualLights(document: unknown): Record<string, unknown>[] {
  if (!isRecord(document) || !isRecord(document.extensions)) return []
  const held = document.extensions[KHR_LIGHTS_PUNCTUAL]
  if (!isRecord(held) || !Array.isArray(held.lights)) return []
  return held.lights.map(light => (isRecord(light) ? light : {}))
}

/**
 * The rotation taking `+Z` onto a unit direction. A directional light travels down its node's
 * `-Z`, so a sun standing in direction `d` is a node whose `+Z` is `d`.
 */
function quaternionTowards({ x, y, z }: { x: number; y: number; z: number }): GltfQuaternion {
  const length = Math.hypot(x, y, z)
  if (length === 0) return [0, 0, 0, 1]
  const [unitX, unitY, unitZ] = [x / length, y / length, z / length]
  // Antiparallel: the cross product is nothing, and the formula would answer the zero quaternion.
  if (unitZ <= -1 + 1e-9) return [0, 1, 0, 0]
  const norm = Math.hypot(unitY, unitX, 0, 1 + unitZ)
  return [-unitY / norm, unitX / norm, 0, (1 + unitZ) / norm]
}

/** The direction a rotation aims `+Z` at — the way back from a file written anywhere. */
export function directionOfQuaternion(rotation: readonly number[]): {
  x: number
  y: number
  z: number
} {
  const [x, y, z, w] = [rotation[0] ?? 0, rotation[1] ?? 0, rotation[2] ?? 0, rotation[3] ?? 1]
  return { x: 2 * (y * w + z * x), y: 2 * (z * y - x * w), z: 1 - 2 * (x * x + y * y) }
}

const quaternionAboutY = (radians: number): GltfQuaternion => [
  0,
  Math.sin(radians / 2),
  0,
  Math.cos(radians / 2),
]

/** The angle a rotation about Y stands for, read back into `[0, 2PI)`. */
const angleAboutY = (rotation: readonly number[]): number =>
  normalizeAzimuth(2 * Math.atan2(rotation[1] ?? 0, rotation[3] ?? 1))

/** The scene a document opens on, or nothing: what carries ADS's identity and its name. */
function gltfDefaultScene(document: unknown): Record<string, unknown> | null {
  if (!isRecord(document) || !Array.isArray(document.scenes)) return null
  const at = typeof document.scene === 'number' ? document.scene : 0
  const scene = document.scenes[at]
  return isRecord(scene) ? scene : null
}

/** The keys an `extras` holds beside ADS's own: a save recomposes it, and drops them. */
function gltfForeignExtras(extras: unknown): string[] {
  return isRecord(extras) ? Object.keys(extras).filter(key => key !== STUDIO_METADATA_KEY) : []
}

/** The `asset` fields a save writes back. A `copyright` another application set is not one. */
const COMPOSED_ASSET = new Set(['version', 'generator', 'extras'])

function gltfForeignAsset(document: unknown): string[] {
  const asset = isRecord(document) ? document.asset : null
  if (!isRecord(asset)) return []
  return Object.keys(asset)
    .filter(key => !COMPOSED_ASSET.has(key))
    .map(key => `asset.${key}`)
}

/** Every extension a document names, read from both sides, but the one a sky writes back. */
function gltfForeignExtensions(document: unknown): string[] {
  const used =
    isRecord(document) && Array.isArray(document.extensionsUsed)
      ? document.extensionsUsed.map(String)
      : []
  const declared =
    isRecord(document) && isRecord(document.extensions) ? Object.keys(document.extensions) : []
  return [...new Set([...used, ...declared])].filter(name => name !== KHR_LIGHTS_PUNCTUAL)
}

/** What a sky's file says beside the sky. */
type SkyFileOptions = {
  /** The document's name, which is what a reader shows for the scene. */
  name: string
  /**
   * Where the picture sits, relative to the document's own folder, or `null` for a sky with none.
   * Referenced and never embedded, and not in `images`: glTF knows JPEG and PNG and nothing else,
   * and an entry no `texture` points at is what the official validator calls an unused object.
   */
  sourceUri: string | null
  /** Who this document is to ADS, so a sky saved here keeps its tab and its place there. */
  documentId: string
}

export function gltfSkyOf(
  content: SkyboxContent,
  { name, sourceUri, documentId }: SkyFileOptions,
): SkyFile {
  const { source: _source, ...state } = content
  const stamp = {
    [STUDIO_METADATA_KEY]: { [DOCUMENT_ID_KEY]: documentId, [DOCUMENT_KIND_KEY]: 'skybox' },
  }
  const lights: readonly GltfPunctualLight[] = [
    {
      type: 'directional',
      name: SUN_NODE,
      color: linearRgbOf(content.sun.color),
      // The studio's own dial, and NOT the lux the extension asks for: ADS measured three.js writing
      // and reading it unchanged, and a reference illuminance would be invented.
      intensity: content.sun.intensity,
    },
  ]
  return {
    asset: { version: GLTF_VERSION, generator: GLTF_GENERATOR, extras: stamp },
    scene: 0,
    scenes: [{ extras: stamp, name, nodes: [0, 1] }],
    nodes: [
      {
        name: HORIZON_NODE,
        rotation: quaternionAboutY(content.adjustments.rotationY),
        ...(sourceUri ? { extras: { [STUDIO_METADATA_KEY]: { source: sourceUri } } } : {}),
      },
      {
        name: SUN_NODE,
        rotation: quaternionTowards(directionFromAngles(content.sun)),
        extensions: { [KHR_LIGHTS_PUNCTUAL]: { light: 0 } },
      },
    ],
    extensionsUsed: [KHR_LIGHTS_PUNCTUAL],
    extensions: { [KHR_LIGHTS_PUNCTUAL]: { lights } },
    extras: { [STUDIO_METADATA_KEY]: state },
  }
}

/** The root members `gltfSkyOf` composes. `extensionsRequired` is not one: it is never written. */
const COMPOSED = new Set([
  'asset',
  'scene',
  'scenes',
  'nodes',
  'extensionsUsed',
  'extensions',
  'extras',
])

const countOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0)

/**
 * What a sky's file holds beyond what a save would write back. A composed member is not a
 * reproduced one: a save writes one scene, two nodes and one light, whatever the file held. glTF is
 * an index-linked graph, so those parts cannot be carried across: such a file refuses to be saved.
 */
export function skyHoldsMore(document: unknown): string[] {
  if (!isGltfDocument(document)) return []
  const held = Object.keys(document).filter(key => !COMPOSED.has(key))
  if (countOf(document.scenes) > 1) held.push('scenes')
  if (countOf(document.nodes) > 2) held.push('nodes')
  // A light sharing a node brings no extra node, so the node count alone would miss it.
  if (gltfPunctualLights(document).length > 1) held.push('lights')
  held.push(...gltfForeignExtras(document.extras).map(key => `extras.${key}`))
  held.push(
    ...gltfForeignExtras(gltfDefaultScene(document)?.extras).map(key => `scene.extras.${key}`),
  )
  held.push(...gltfForeignAsset(document))
  held.push(...gltfForeignExtensions(document))
  return held
}

const nodesOf = (payload: unknown): Record<string, unknown>[] =>
  isRecord(payload) && Array.isArray(payload.nodes) ? payload.nodes.filter(isRecord) : []

/** The uri the file points its picture at, or `''` — what a sky is linked from. */
export function skySourceUri(payload: unknown): string {
  const horizon = nodesOf(payload).find(node => readString(node, 'name', '') === HORIZON_NODE)
  return readString(gltfStudioExtras(horizon?.extras), 'source', '')
}

/** The id ADS's file layer stamped on the file, or `''` for a file that carries none. */
export function skyDocumentId(payload: unknown): string {
  const asset = isRecord(payload) ? payload.asset : null
  return readString(gltfStudioExtras(isRecord(asset) ? asset.extras : null), DOCUMENT_ID_KEY, '')
}

/**
 * ADS's `mediaLinkOf`: a project path, as a URL a document at `documentPath` points at. The link a
 * material writes (`linkFrom`), each segment encoded, as a URL is.
 */
export const skyLinkOf = (sourcePath: string, documentPath: string): string =>
  linkFrom(dirname(documentPath), sourcePath).split('/').map(encodeURIComponent).join('/')

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    // A stray per cent is not an escape, and a link nobody can decode still names its file.
    return segment
  }
}

/**
 * ADS's `mediaLinkFrom` and `mediaPathOf`: the project path a link names, or `null` when it names
 * somewhere else entirely — another machine's disk, or above the project, says nothing of where the
 * file sits here. Read as a material reads its links (`pathFrom`), once each segment is decoded.
 */
export function skyPathOfLink(link: string, documentPath: string): string | null {
  // Written on Windows, a link names its media with backslashes.
  const target = link.replaceAll('\\', '/')
  if (target.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(target)) return null
  const decoded = target.split('/').map(decodedSegment).join('/')
  return pathFrom(dirname(documentPath), decoded) || null
}

function readSun(raw: unknown): SkyboxContent['sun'] {
  if (!isRecord(raw)) return { ...DEFAULT_SUN }
  return {
    // Clamped and wrapped as a drag leaves them: an elevation at the pole loses its azimuth, and
    // `asin` of an out-of-range value poisons every later frame.
    elevation: clampElevation(readNumber(raw, 'elevation', DEFAULT_SUN.elevation)),
    azimuth: normalizeAzimuth(readNumber(raw, 'azimuth', DEFAULT_SUN.azimuth)),
    intensity: readPositive(raw, 'intensity', DEFAULT_SUN.intensity),
    color: readColor(raw, 'color', DEFAULT_SUN.color),
  }
}

function readEnvironment(raw: unknown): SkyboxContent['environment'] {
  if (!isRecord(raw)) return { ...DEFAULT_ENVIRONMENT }
  return {
    intensity: readPositive(raw, 'intensity', DEFAULT_ENVIRONMENT.intensity),
    showBackground: readBoolean(raw, 'showBackground', DEFAULT_ENVIRONMENT.showBackground),
  }
}

/**
 * Provenance, or nothing. A model id is what makes the rest worth showing, and a seed of nothing is
 * a generation never seeded: absent rather than zero.
 */
function readGeneration(raw: unknown): SkyboxContent['generation'] {
  if (!isRecord(raw)) return undefined
  const modelId = readString(raw, 'modelId', '')
  if (!modelId) return undefined
  const seed = raw.seed
  return {
    modelId,
    modelLabel: readString(raw, 'modelLabel', modelId),
    prompt: readString(raw, 'prompt', ''),
    ...(typeof seed === 'number' && Number.isFinite(seed) ? { seed } : {}),
  }
}

/**
 * The state in a file's `extras`, ADS's `parseSkybox`: a shape merely wrong opens on an empty sky.
 * The source is the Horizon node's to say (`skyFromGltf`), whatever an id here may name.
 */
export function parseSkybox(content: unknown): SkyboxContent {
  if (!isRecord(content)) return createSkyboxContent()
  const generation = readGeneration(content.generation)
  return {
    source: null,
    adjustments: readAdjustments(content.adjustments),
    sun: readSun(content.sun),
    environment: readEnvironment(content.environment),
    ...(generation ? { generation } : {}),
  }
}

/** Which light of the root list a node carries, or `-1` for a node carrying none. */
function lightIndexOf(node: Record<string, unknown>): number {
  const extensions = node.extensions
  if (!isRecord(extensions)) return -1
  const held = extensions[KHR_LIGHTS_PUNCTUAL]
  return isRecord(held) && typeof held.light === 'number' ? held.light : -1
}

const IDENTITY_ROTATION = [0, 0, 0, 1]

/** A node's own rotation, the identity for one that has none, which is what glTF says. */
function rotationOf(node: Record<string, unknown> | undefined): number[] {
  const rotation = node?.rotation
  if (!Array.isArray(rotation)) return IDENTITY_ROTATION
  return IDENTITY_ROTATION.map((fallback, index) => {
    const held: unknown = rotation[index]
    return typeof held === 'number' ? held : fallback
  })
}

/** A light's colour, or white. By index with a fallback: filtered, a bad channel shifts the rest. */
function colourIn(colour: unknown): string {
  if (!Array.isArray(colour)) return DEFAULT_SUN.color
  return colourFromLinearRgb(
    [0, 1, 2].map(at => {
      const held: unknown = colour[at]
      return typeof held === 'number' ? held : 1
    }),
  )
}

/**
 * A sky rebuilt from the standard part alone, its sun looked for by the light it carries: a file
 * written elsewhere calls its nodes whatever it likes. A sun whose node states no rotation keeps the
 * default rather than the angles an identity stands for, due north on the horizon.
 */
function foreignSky(payload: unknown): SkyboxContent {
  const nodes = nodesOf(payload)
  const lights = gltfPunctualLights(payload)
  const at = lights.findIndex(light => readString(light, 'type', '') === 'directional')
  const light = at === -1 ? undefined : lights[at]
  const sun = at === -1 ? undefined : nodes.find(node => lightIndexOf(node) === at)
  const horizon = nodes.find(node => readString(node, 'name', '') === HORIZON_NODE)
  return {
    ...createSkyboxContent(),
    adjustments: { ...NEUTRAL_ADJUSTMENTS, rotationY: angleAboutY(rotationOf(horizon)) },
    sun:
      light && sun?.rotation
        ? {
            ...readSun(anglesFromDirection(directionOfQuaternion(rotationOf(sun)), DEFAULT_SUN)),
            intensity: readPositive(light, 'intensity', DEFAULT_SUN.intensity),
            color: colourIn(light.color),
          }
        : { ...DEFAULT_SUN },
  }
}

/**
 * A sky read back off the file at `documentPath`. A file of ours or ADS's answers from `extras`,
 * which holds the dials no glTF field has; a file from anywhere else from the standard part alone,
 * and what the standard cannot say is simply absent. Either way the Horizon node names the picture.
 */
export function skyFromGltf(payload: unknown, documentPath: string): SkyboxContent {
  const studio = gltfStudioExtras(isRecord(payload) ? payload.extras : null)
  const held = Object.keys(studio).length > 0 ? parseSkybox(studio) : foreignSky(payload)
  const uri = skySourceUri(payload)
  const path = uri ? skyPathOfLink(uri, documentPath) : null
  return path ? { ...held, source: { path } } : held
}

/** The project path a sky's file names its picture by, or `null`; a reference to read. */
export function skySourceIn(text: string, documentPath: string): string | null {
  const uri = skySourceUri(parsedJson(text))
  return uri ? skyPathOfLink(uri, documentPath) : null
}

/**
 * A sky's file after a move: its picture's new place, written relative to where the file is now.
 * `formerPath` is where the file was when its link was written, since a link says nothing without
 * it. `null` when the link stands as it is, or names somewhere else.
 */
export function followSkyText(
  text: string,
  documentPath: string,
  formerPath: string,
  follow: (path: string) => string | undefined,
): string | null {
  const payload = parsedJson(text)
  const uri = skySourceUri(payload)
  const source = uri ? skyPathOfLink(uri, formerPath) : null
  if (source === null || !isRecord(payload) || !Array.isArray(payload.nodes)) return null
  const link = skyLinkOf(follow(source) ?? source, documentPath)
  if (link === uri) return null
  const nodes = payload.nodes.map((node: unknown) =>
    isRecord(node) && node.name === HORIZON_NODE
      ? {
          ...node,
          extras: {
            ...(isRecord(node.extras) ? node.extras : {}),
            [STUDIO_METADATA_KEY]: { source: link },
          },
        }
      : node,
  )
  return JSON.stringify({ ...payload, nodes })
}
