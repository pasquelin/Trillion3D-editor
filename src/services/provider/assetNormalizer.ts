import { assetTypeOfRemote } from '@shared/domain/cloudAsset'
import type { AssetGeneration, AssetPrivacy, CloudAsset } from '@shared/domain/cloudAsset'
import { defined, isRecord } from '@shared/guards'
import { splitName } from '@/features/content/fileOps'
import { assetKindOf } from '@/model/project'
import { generatedName } from './collector'

/**
 * Turning an API asset into one the editor can show, from either of the two shapes it arrives in —
 * AI Desktop Studio's `assetNormalizer.ts`. `GET /assets` and `POST /search/assets` do not answer
 * with the same record: a search hit has no `kind`, no `properties`, and a `score` instead. Read
 * defensively: this is an API response, and the alternative to a guard is a crash on a field that
 * arrived one shape different.
 */

function text(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(entry => typeof entry === 'string') : []
}

/** A number, or a number written as a string: the API's `metadata` holds both. */
function numeric(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number(value) : value
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined
}

/** A text that is only an API asset id, as every one starts: no words to name a file after. */
function isAssetId(text: string): boolean {
  return text.startsWith('asset_')
}

/**
 * The prompt an output was made from, read off its metadata when it says. An asset id is no prompt:
 * measured 2026-11-06, Scenario Texture's output names the asset it was piped from there, and the
 * file would be called after it.
 */
function promptOfMetadata(metadata: Record<string, unknown>): string | undefined {
  const prompt = text(metadata, 'prompt')
  return prompt === undefined || isAssetId(prompt) ? undefined : prompt
}

/**
 * The name the asset was given, absent on what was generated. One that is only an asset id is
 * none: the API writes the id there for some outputs (measured 6 November 2026), and a file named
 * after it says nothing.
 */
function ownName(metadata: Record<string, unknown>): string | undefined {
  const name = text(metadata, 'name')
  return name === undefined || isAssetId(name) ? undefined : name
}

/**
 * The words a file of this asset is named after, a generation's and a download's alike: its own
 * name (an upload's, `robot.fbx`, without the extension the file will take again), else the prompt
 * it was made from. A dot among words is no extension: only a file's own is cut.
 */
export function fileWordsOf(metadata: unknown): string | undefined {
  if (!isRecord(metadata)) return undefined
  const name = ownName(metadata)
  if (name === undefined) return promptOfMetadata(metadata)
  return assetKindOf(name) === 'other' ? name : splitName(name)[0]
}

function privacyOf(value: unknown): AssetPrivacy {
  return value === 'public' || value === 'unlisted' ? value : 'private'
}

/** `{ assetId, url }` on `thumbnail` and `preview` alike. Only the URL is of use here. */
function nestedUrl(value: unknown): string | undefined {
  return isRecord(value) ? text(value, 'url') : undefined
}

/** Without a model there is no generation: an uploaded file has none. */
function generationOf(metadata: Record<string, unknown>): AssetGeneration | undefined {
  const modelId = text(metadata, 'modelId')
  if (modelId === undefined) return undefined
  const seed = numeric(metadata.seed)
  return {
    modelId,
    // The API never names its models: the id is all a listing can say.
    modelLabel: modelId,
    prompt: promptOfMetadata(metadata) ?? '',
    ...defined({ seed }),
  }
}

/**
 * What an asset is called. The API has no top-level name: it lives in `metadata`, absent on what
 * was generated, where the prompt stands in through the same cut a generation's file takes. The
 * id is the last resort, so a cell is never blank.
 */
function nameOf(metadata: Record<string, unknown>, id: string): string {
  const name = ownName(metadata)
  if (name !== undefined) return name
  const prompt = promptOfMetadata(metadata)
  return prompt === undefined ? id : generatedName({ prompt, label: id, index: 0, total: 1 })
}

function cloudAssetOf(value: unknown): CloudAsset | null {
  if (!isRecord(value)) return null
  const id = text(value, 'id')
  if (id === undefined) return null
  const metadata = isRecord(value.metadata) ? value.metadata : {}
  const remoteType = text(metadata, 'type') ?? 'unknown'
  const mimeType = text(value, 'mimeType')
  const type = assetTypeOfRemote({
    kind: text(value, 'kind') ?? text(metadata, 'kind'),
    metadataType: remoteType,
    ...defined({ mimeType }),
  })
  if (type === null) return null
  const properties = isRecord(value.properties) ? value.properties : undefined

  return {
    id,
    name: nameOf(metadata, id),
    type,
    remoteType,
    ownerId: text(value, 'ownerId') ?? '',
    createdAt: text(value, 'createdAt') ?? '',
    updatedAt: text(value, 'updatedAt') ?? text(value, 'createdAt') ?? '',
    privacy: privacyOf(value.privacy),
    tags: strings(value.tags),
    collectionIds: strings(value.collectionIds),
    ...defined({
      url: text(value, 'url'),
      thumbnailUrl: nestedUrl(value.thumbnail),
      width: numeric(properties?.width) ?? numeric(metadata.width),
      height: numeric(properties?.height) ?? numeric(metadata.height),
      bytes: numeric(properties?.size),
      durationSeconds: numeric(properties?.duration),
      generation: generationOf(metadata),
    }),
  }
}

function originOf(url: string): string | null {
  return URL.parse(url)?.origin ?? null
}

/**
 * The same asset, carrying the public thumbnail the CDN serves for it. A search hit has only its
 * own signed URL, the full file, which cannot be resized past its signature for a video or a
 * model; measured by ADS: 28 MB for one upscaled texture against 1.6 KB for its thumbnail, and
 * `/thumbnails/{id}` answers for a private asset of the account too. The origin is read off the
 * signed URL: it is the same CDN by construction.
 */
function withPublicThumbnail(asset: CloudAsset): CloudAsset {
  if (asset.thumbnailUrl !== undefined || asset.url === undefined) return asset
  const origin = originOf(asset.url)
  return origin === null ? asset : { ...asset, thumbnailUrl: `${origin}/thumbnails/${asset.id}` }
}

/** From `GET /assets` and `POST /assets/get-bulk`. */
export const cloudAssetOfListing = cloudAssetOf

/** From `POST /search/assets`, whose hits carry neither `kind`, `properties` nor `thumbnail`. */
export function cloudAssetOfHit(value: unknown): CloudAsset | null {
  const asset = cloudAssetOf(value)
  return asset === null ? null : withPublicThumbnail(asset)
}
