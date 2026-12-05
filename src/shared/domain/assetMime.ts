/**
 * A file's content type, by extension: the one table the editor reads, both for what the project's
 * URLs serve and for what goes up to the API — ported from AI Desktop Studio's `assetMime.ts`.
 */
const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.heic': 'image/heic',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/m4a',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'model/obj',
  '.fbx': 'application/vnd.autodesk.fbx',
  '.stl': 'model/stl',
  '.ply': 'model/ply',
  '.dae': 'model/vnd.collada+xml',
  '.usdz': 'model/vnd.usdz+zip',
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.ts': 'text/plain',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
}

/**
 * The project's own files, which the API never takes. Anything else absent from the table is
 * refused too rather than guessed: the upload endpoint validates the content type server-side,
 * and a wrong one fails after the whole file has gone up.
 */
const NEVER_UPLOADED = new Set(['.json', '.js', '.ts', '.bin', '.wasm'])

/** The content type of a file of extension `extension` (`.png`, any case); null for another. */
export const mimeTypeOfExtension = (extension: string): string | null =>
  MIME_BY_EXTENSION[extension.toLowerCase()] ?? null

/** The content type of a file about to go up, or `null` when the API does not take it. */
export function uploadMimeTypeOf(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.')
  const extension = fileName.slice(dot).toLowerCase()
  return dot === -1 || NEVER_UPLOADED.has(extension) ? null : mimeTypeOfExtension(extension)
}

/** The `kind` the upload endpoint sorts a file under; the API's word for a mesh is `3d`. */
export type UploadKind = 'image' | 'audio' | 'video' | '3d'

export function uploadKindOf(contentType: string): UploadKind {
  if (contentType.startsWith('image/')) return 'image'
  if (contentType.startsWith('audio/')) return 'audio'
  return contentType.startsWith('video/') ? 'video' : '3d'
}
