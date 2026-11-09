import { bytesToBase64 } from '@shared/base64'
import { uploadKindOf, uploadMimeTypeOf, type UploadKind } from '@shared/domain/assetMime'
import { isRecord } from '@shared/guards'
import { cachedOn } from '@/engines/core/cachedOn'
import { onceByKey, type OnceByKey } from '@/helpers/onceByKey'
import { basename, type FileSystem } from '@/vfs/types'

/**
 * A project file a form names, as the value it carries: `project:Images/ref.png`. Marked so the
 * resolver tells it from an id the API already knows (`asset_…`) — the two must never be sent
 * for each other: a path means nothing to the API, and a generation sent with one is paid for and
 * answers as though no reference had been given.
 */
const PROJECT_FILE_PREFIX = 'project:'

export const projectFileValue = (path: string): string => `${PROJECT_FILE_PREFIX}${path}`

export const projectPathOfValue = (value: string): string | null =>
  value.startsWith(PROJECT_FILE_PREFIX) ? value.slice(PROJECT_FILE_PREFIX.length) : null

/** Past this a picture no longer travels as base64 and goes up in parts. */
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024

type AssetInputDeps = {
  /** How many times the editor wrote the file: an edited file goes up again. */
  revisionOf: (path: string) => number
  /** Sends a small file up as base64, answering the id the API keeps it under. */
  small: (name: string, base64: string) => Promise<string>
  /** Sends a file up in parts, under the type and the kind the API sorts it by. */
  multipart: (file: {
    name: string
    bytes: Uint8Array
    contentType: string
    kind: UploadKind
  }) => Promise<string>
}

/** Every project file a value names, nested lists and objects walked. */
function projectPathsIn(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === 'string') {
    const path = projectPathOfValue(value)
    if (path !== null) into.add(path)
  } else if (Array.isArray(value)) {
    for (const held of value) projectPathsIn(held, into)
  } else if (isRecord(value)) {
    for (const held of Object.values(value)) projectPathsIn(held, into)
  }
  return into
}

/** Every project file a body names: what a generation will upload, and what it is made from. */
export const projectPathsOf = (body: unknown): ReadonlySet<string> =>
  projectPathsIn(body, new Set())

function rewritten(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    const path = projectPathOfValue(value)
    return path === null ? value : (ids.get(path) ?? value)
  }
  if (Array.isArray(value)) return value.map(held => rewritten(held, ids))
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, rewritten(held, ids)]))
}

/**
 * Rewrites every project file a body names into the id its cloud knows it by — ported from AI
 * Desktop Studio's `rewriteAssetIds`, whose local ids are the editor's project paths. Each file
 * goes up once per account, per project and per version, the distinct ones together: a retry of
 * the same body, or the next generation from the same reference, sends nothing again.
 */
export function createAssetInputResolver(deps: AssetInputDeps) {
  const send = async (fs: FileSystem, path: string): Promise<string> => {
    const name = basename(path)
    // Refused here rather than sent: a wrong type fails after the whole file has gone up.
    const contentType = uploadMimeTypeOf(name)
    if (!contentType) throw new Error(`The API takes no file of this type: ${name}`)
    const bytes = await fs.read(path)
    const kind = uploadKindOf(contentType)
    // Sound and video never travel as base64, whatever their size: the small route takes pictures.
    return kind === 'audio' || kind === 'video' || bytes.byteLength > MAX_UPLOAD_BYTES
      ? await deps.multipart({ name, bytes, contentType, kind })
      : await deps.small(name, bytesToBase64(bytes))
  }
  // One cache per project — the same path in another project is another file — keyed by path and
  // version: the editor's own writes, and the file's size and date, which a file moved or copied
  // over it changes without a write. A refused upload is asked again next time, not remembered.
  const sentIn = new WeakMap<FileSystem, OnceByKey<string>>()
  const sendOnce = async (fs: FileSystem, path: string): Promise<string> => {
    const info = await fs.stat(path)
    const version = `${deps.revisionOf(path)}:${info?.size ?? 0}:${info?.modified ?? 0}`
    const sent = cachedOn(sentIn, fs, () =>
      onceByKey(key => send(fs, key.slice(0, key.lastIndexOf('#')))),
    )
    return await sent.get(`${path}#${version}`)
  }

  /** `files`: the project the body was written in, whichever is open when it is sent. */
  return async (
    body: Record<string, unknown>,
    files: FileSystem,
  ): Promise<Record<string, unknown>> => {
    const paths = [...projectPathsOf(body)]
    const ids = new Map(
      await Promise.all(
        paths.map(async (path): Promise<[string, string]> => [path, await sendOnce(files, path)]),
      ),
    )
    // `as`: `rewritten` keeps an object an object; the body's own keys come back unchanged.
    return rewritten(body, ids) as Record<string, unknown>
  }
}
