import { z } from 'zod'
import type { AssetKind } from '@/model/project'
import type { ModelFamily } from './model'
import type { ApiFailure } from './failure'

/**
 * What the account's library holds, as AI Desktop Studio's `shared/domain/cloudAsset.ts` and
 * `assetKind.ts` read it: an asset nothing on this machine holds yet, and the question of which
 * shelf it belongs on, which the API answers across three fields that disagree by design.
 */

/**
 * ADS's `CloudAssetType`, on its own here: the editor's `AssetType` is a project file's kind, and
 * these are the five the API can be asked for. Measured by ADS: the API has no animation class.
 */
export const CloudAssetType = z.enum(['image', 'video', 'audio', 'mesh', 'skybox'])
export type CloudAssetType = z.infer<typeof CloudAssetType>

export const CLOUD_ASSET_TYPES: readonly CloudAssetType[] = CloudAssetType.options

export function isCloudAssetType(value: string): value is CloudAssetType {
  return CloudAssetType.safeParse(value).success
}

/**
 * The project file each type lands as — the one reading of an asset's nature, whether a generation
 * or a download brings it in, and what a drop target is told it will receive. A sky is a picture,
 * filed with the skies by its family (`familyOfCloudAsset`).
 */
export const FILE_KIND_OF_TYPE: Record<CloudAssetType, AssetKind> = {
  image: 'texture',
  video: 'video',
  audio: 'audio',
  mesh: 'model',
  skybox: 'texture',
}

/** What the API says an asset may be seen by. No documented endpoint changes it. */
export type AssetPrivacy = 'private' | 'public' | 'unlisted'

/** The prompt and parameters an asset came from, when a generation made it. */
export type AssetGeneration = {
  modelId: string
  modelLabel: string
  prompt: string
  seed?: number
}

/**
 * An asset that lives in the library and not in the project. It is also the meeting point of two
 * API response schemas that do not match — `GET /assets` and `POST /search/assets` — so each
 * optional field here is one a search hit genuinely does not carry.
 */
export type CloudAsset = {
  id: string
  name: string
  type: CloudAssetType
  /** `metadata.type`, verbatim: what the API filters on, and what tells a texture from a photo. */
  remoteType: string
  ownerId: string
  createdAt: string
  updatedAt: string
  privacy: AssetPrivacy
  tags: string[]
  collectionIds: string[]
  /** The asset itself, signed and expiring. Never persisted, never a key: the id is what is kept. */
  url?: string
  /** Served from `/thumbnails/*`, which is public, unsigned and stable. */
  thumbnailUrl?: string
  width?: number
  height?: number
  bytes?: number
  /** Seconds, as `properties.duration` reports them. */
  durationSeconds?: number
  generation?: AssetGeneration
}

/**
 * How a listing comes back ordered. `relevance` is the index's own ranking, obtained by asking for
 * no order at all: the API refuses `score` as a sort field. It needs a `text` to mean anything.
 */
type CloudOrder = 'newest' | 'relevance'

export const CLOUD_ORDERS: readonly CloudOrder[] = ['newest', 'relevance']

/** What the browser asks the library for. `text` and `tags` force the search endpoint. */
export type CloudQuery = {
  text?: string
  tags?: readonly string[]
  types?: readonly CloudAssetType[]
  /** Opaque, straight from the previous page. */
  cursor?: string
  pageSize?: number
  order?: CloudOrder
}

export type CloudPage = {
  assets: readonly CloudAsset[]
  /** `null` at the end of the listing. There is no total to report: the API gives none. */
  cursor: string | null
  /** Why the page is short, as a generation's model page says it. */
  refused?: ApiFailure
  /**
   * The ids the API answered, when the kinds it cannot tell apart were filtered here: a page left
   * with no asset still moved the listing on. Absent, `assets` are all it answered.
   */
  seen?: readonly string[]
}

/** A tile's mark for where an asset lives: ADS's `AssetBadge`, the states the library draws. */
export type AssetBadge = 'remote-only' | 'synced' | 'fetching'

/** The kinds whose own file is a picture: a take or a clip keeps the thumbnail taken of it. */
const PICTURES: readonly CloudAssetType[] = ['image', 'skybox']

/**
 * The picture that stands for an asset, resized to `width` pixels when one is asked for, or `null`.
 * Measured by ADS: the signed policy names `…?p=100*`, so what is added after it stays signed. A
 * film or a model never falls back on its own file: an image element would download all of it to
 * fail, where the tile's glyph costs nothing.
 */
export function cloudPreviewUrl(asset: CloudAsset, width?: number): string | null {
  const drawable = PICTURES.includes(asset.type)
  const baseUrl = drawable ? (asset.url ?? asset.thumbnailUrl) : asset.thumbnailUrl
  if (baseUrl === undefined) return null
  if (width === undefined) return baseUrl
  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}width=${width}`
}

/** What the API says about an asset's nature, every field absent from some response. */
type RemoteTyping = {
  /** The media class, the coarse sort. */
  kind?: string
  /** The provenance, eighty values, and the only axis `GET /assets` filters on. */
  metadataType?: string
  /** The file itself: the only one left on a search hit, which drops `kind`. */
  mimeType?: string
}

/** Scenario's channels, in `metadata.type`: ADS's `CHANNEL_BY_PROVIDER_TYPE`, by name alone. */
const PBR_CHANNELS: ReadonlySet<string> = new Set([
  'texture-albedo',
  'texture-normal',
  'texture-height',
  'texture-metallic',
  'texture-ao',
  'texture-edge',
  'texture-smoothness',
  '3d-texture-albedo',
  '3d-texture-normal',
  '3d-texture-metallic',
  '3d-texture-roughness',
])

/** A picture of a material or one channel of one: `texture`, `upscale-texture`, `texture-normal`. */
function servesAMaterial(metadataType: string): boolean {
  return (
    PBR_CHANNELS.has(metadataType) ||
    metadataType === 'texture' ||
    metadataType.endsWith('-texture')
  )
}

/** Skyboxes announce themselves in `metadata.type` and nowhere else once they are plain LDR. */
function isSkyboxType(metadataType: string): boolean {
  return metadataType.startsWith('skybox') || metadataType === 'upscale-skybox'
}

/**
 * What a provenance produced, read off the end of its name: `img23d` a mesh, `video2audio` a take.
 * A rule rather than a list, since a search hit has no `kind` and the API adds types unannounced.
 * Order counts: `video23d` ends in both `23d` and `video`, and what it yields is the mesh.
 */
const OUTPUT_SUFFIXES: readonly { suffixes: readonly string[]; type: CloudAssetType }[] = [
  { suffixes: ['23d', '2splat', '-3d'], type: 'mesh' },
  { suffixes: ['2video', '-video'], type: 'video' },
  { suffixes: ['2audio', '-audio', 'voice-clone'], type: 'audio' },
]

function metadataAssetType(metadataType: string): CloudAssetType | null {
  if (isSkyboxType(metadataType)) return 'skybox'
  if (servesAMaterial(metadataType)) return 'image'
  for (const { suffixes, type } of OUTPUT_SUFFIXES) {
    if (suffixes.some(suffix => metadataType.endsWith(suffix))) return type
  }
  return null
}

const TYPE_BY_KIND: Record<string, CloudAssetType> = {
  image: 'image',
  // HDR images are what the skybox space consumes, and nothing else produces them.
  'image-hdr': 'skybox',
  video: 'video',
  audio: 'audio',
  '3d': 'mesh',
}

const TYPE_BY_MIME_PREFIX: Record<string, CloudAssetType> = {
  'image/': 'image',
  'video/': 'video',
  'audio/': 'audio',
  'model/': 'mesh',
  // The one 3D format the API accepts that is not served under `model/`.
  'application/vnd.autodesk.fbx': 'mesh',
}

/**
 * ADS's `assetTypeOfRemote`: which shelf an API asset belongs on, or `null` for a `json`, `text` or
 * `document` output, which is data about an asset. The order matters more than the tables: a kind
 * that was stated and is no medium settles it; a channel is a picture whatever its kind says; a
 * non-image kind is trusted next; then `metadata.type`, which rescues the LDR skies
 * (`kind: 'image'`) and every search hit; the mime type last.
 */
export function assetTypeOfRemote({
  kind,
  metadataType,
  mimeType,
}: RemoteTyping): CloudAssetType | null {
  const byKind = kind === undefined ? undefined : TYPE_BY_KIND[kind]
  // First, unlike ADS where it comes after `metadata.type`: data keeps the type of the job that
  // made it, and a 3D job's data read as a mesh is a file the editor fetches as glb and fails on —
  // a captioning result read as a picture likewise. The generation's outputs go through here too.
  if (kind !== undefined && byKind === undefined) return null

  if (metadataType !== undefined && servesAMaterial(metadataType)) return 'image'

  if (byKind !== undefined && byKind !== 'image') return byKind

  const byMetadata = metadataType === undefined ? null : metadataAssetType(metadataType)
  if (byMetadata !== null) return byMetadata

  if (byKind !== undefined) return byKind

  for (const [prefix, type] of Object.entries(TYPE_BY_MIME_PREFIX)) {
    if (mimeType?.startsWith(prefix)) return type
  }
  return null
}

/**
 * The generator's family a library asset was made in, as far as its folder goes: a texture lands
 * with the materials and a sky with the skyboxes exactly as if the generator had just made them
 * (`generatedFolder`). `undefined` where the file's kind already says the folder, a film's too.
 */
export function familyOfCloudAsset(
  asset: Pick<CloudAsset, 'type' | 'remoteType'>,
): ModelFamily | undefined {
  if (asset.type === 'skybox') return 'skybox'
  return servesAMaterial(asset.remoteType) ? 'texture' : undefined
}
