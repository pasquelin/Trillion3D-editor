import { livePictureUrl } from '@/stores/livePictures'
import { z } from 'zod'
import { fileRevision, openProjectId, projectFs } from '@/stores/project'
import type { AssetSource } from '@/runtime/build'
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
    if (data.project === openProjectId()) void answer(data.path, port)
    else port.postMessage({ status: 404 })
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

/** What the worker asks: a file of a project, by the project's id and the file's path. */
const FileQuestion = z.object({
  type: z.literal('t3d-project-file'),
  project: z.string(),
  path: z.string(),
})

const isFileQuestion = (data: unknown): data is z.infer<typeof FileQuestion> =>
  FileQuestion.safeParse(data).success

async function answer(path: string, port: MessagePort) {
  try {
    const bytes = await projectFs().read(normalizePath(path))
    const copy = bytes.slice().buffer
    port.postMessage({ status: 200, bytes: copy, type: contentTypeOf(path) }, [copy])
  } catch {
    port.postMessage({ status: 404 })
  }
}

/**
 * The URL of a project file of the open project, its own revision in the query so an edited file is
 * fetched again.
 */
export function projectUrl(path: string): string {
  const encoded = normalizePath(path).split('/').map(encodeURIComponent).join('/')
  const project = encodeURIComponent(openProjectId() ?? '')
  return `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}${PROJECT_PREFIX}${project}/${encoded}?r=${fileRevision(path)}`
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
    return projectUrl(path)
  },
  async read(path) {
    const clean = normalizePath(path)
    // Asked when read, never imported: the documents' kinds reach every feature, which reach this.
    const { heldDocument } = await import('@/features/document/documentKinds')
    const held = await heldDocument(clean)
    return held === undefined ? documentOfText(await readText(projectFs(), clean), clean) : held
  },
}
