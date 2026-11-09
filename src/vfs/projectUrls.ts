import { livePictureUrl } from '@/stores/livePictures'
import { z } from 'zod'
import { fileRevision, openProjectId, projectFs } from '@/stores/project'
import type { AssetSource } from '@/runtime/build'
import { modelImageFile, modelImageOf } from '@/model/modelImage'
import { documentOfText } from '@/runtime/assetRead'
import { extname, normalizePath, readText } from './types'

/**
 * Project files as URLs: `/@project/<project id>/<path>`, answered by `public/project-sw.js`,
 * which asks this page for the bytes — this page alone answering for its own project. A model's
 * manifest names its pages relatively, so a real URL base is what lets the engine stream a
 * compiled model straight out of the project.
 */

export const PROJECT_PREFIX = '/@project/'

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.ts': 'text/plain',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
}

export const contentTypeOf = (path: string) => TYPES[extname(path)] ?? 'application/octet-stream'

let ready: Promise<void> | null = null

/** Registers the worker once and answers its questions for as long as the page lives. */
export function startProjectUrls(): Promise<void> {
  ready ??= register()
  return ready
}

async function register(): Promise<void> {
  if (!('serviceWorker' in navigator)) throw new Error('This browser has no service workers')
  navigator.serviceWorker.addEventListener('message', event => {
    const data: unknown = event.data
    const port = event.ports[0]
    if (!port || !isFileQuestion(data)) return
    void answer(data, port)
  })
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}project-sw.js`, {
    scope: import.meta.env.BASE_URL,
  })
  await navigator.serviceWorker.ready
  if (!navigator.serviceWorker.controller)
    await new Promise<void>(resolve =>
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }),
    )
}

/**
 * What the worker asks: a file of a project, by the project's id and the file's path. A worker
 * installed before projects were named asks without one, meaning the open project.
 */
const FileQuestion = z.object({
  type: z.literal('t3d-project-file'),
  project: z.string().optional(),
  path: z.string(),
})

type FileQuestion = z.infer<typeof FileQuestion>

const isFileQuestion = (data: unknown): data is FileQuestion => FileQuestion.safeParse(data).success

/** A file's bytes and kind: a picture inside a model (`Models/Car.glb#images/2.png`) out of it. */
export async function projectFileBytes(path: string): Promise<{ bytes: Uint8Array; type: string }> {
  const inModel = modelImageOf(path)
  if (!inModel) return { bytes: await projectFs().read(path), type: contentTypeOf(path) }
  // Asked when read, never imported: the image feature reaches the project, which reaches this.
  const { readModelPicture } = await import('@/features/image/modelPictures')
  const { bytes } = await readModelPicture(path)
  return { bytes, type: inModel.mime ?? contentTypeOf(path) }
}

/**
 * Answers the worker's question over `port`, echoing the project asked: 404 at once for another
 * project's file; for the open project's, « mine » at once, then the bytes once read — the worker
 * gives a page that holds the project long to read, one that says nothing very little. A worker
 * that names no project is answered for the open one, in one message, as it expects.
 */
async function answer({ project, path }: FileQuestion, port: MessagePort): Promise<void> {
  const open = openProjectId()
  if (project !== undefined && project !== open) return port.postMessage({ status: 404, project })
  if (project !== undefined) port.postMessage({ status: 'mine', project })
  try {
    if (open === undefined) throw new Error('No project is open')
    const { bytes, type } = await projectFileBytes(normalizePath(path))
    const copy = bytes.slice().buffer
    port.postMessage({ status: 200, bytes: copy, type, project }, [copy])
  } catch {
    port.postMessage({ status: 404, project })
  }
}

/**
 * The URL of a file of project `project` — the open one unless told —, its own revision in the
 * query so an edited file is fetched again (a picture inside a model, its model's). Null with no
 * project: no page serves a file of none, and a URL naming none would be fetched for nothing. A
 * caller that keeps the URL keeps the project's id with it, or a project opened since breaks its
 * picture.
 */
export function projectUrl(path: string, project = openProjectId()): string | null {
  if (project === undefined) return null
  const encoded = normalizePath(path).split('/').map(encodeURIComponent).join('/')
  const base = `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}${PROJECT_PREFIX}`
  return `${base}${encodeURIComponent(project)}/${encoded}?r=${fileRevision(modelImageFile(path))}`
}

/** The URL of a file of the open project, for a reader that cannot do without: none, refused. */
export function openProjectUrl(path: string): string {
  const url = projectUrl(path)
  if (url === null) throw new Error(`No project is open: ${path} has no URL`)
  return url
}

/**
 * What the engine builders read project files through, in the editor: a picture being painted as
 * its tab draws it (`livePictures`), anything else as its file holds it.
 */
export const editorAssets: AssetSource = {
  async url(path) {
    const painted = livePictureUrl(normalizePath(path))
    if (painted !== undefined) return painted
    await startProjectUrls()
    return openProjectUrl(path)
  },
  async read(path) {
    const clean = normalizePath(path)
    // Asked when read, never imported: the documents' kinds reach every feature, which reach this.
    const { heldDocument } = await import('@/features/document/documentKinds')
    const held = await heldDocument(clean)
    return held === undefined ? documentOfText(await readText(projectFs(), clean), clean) : held
  },
}
