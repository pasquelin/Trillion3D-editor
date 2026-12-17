import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { endLivePicture, showLivePicture } from '@/stores/livePictures'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { contentTypeOf, editorAssets, projectUrl, startProjectUrls } from './projectUrls'

/**
 * Project files as URLs: what the engine reads a picture by, the URLs handed out, and what the page
 * answers its worker (`public/project-sw.js`) asking for a file — a worker that names the project,
 * or one installed before projects were named, which names none.
 */

const WALL = 'Textures/Wall.png'

/** What the page posts: a status, the project it echoes, the bytes of a file found. */
type Said = { status: unknown; project?: unknown; bytes?: unknown }

/** A port the page answers on: every message it posts, in order. */
type Port = { said: Said[]; postMessage: (message: Said) => void }

let asked: (data: unknown, port: Port) => void = () => undefined

beforeAll(async () => {
  vi.stubGlobal('location', { origin: 'https://editor.test' })
  vi.stubGlobal('navigator', {
    serviceWorker: {
      addEventListener: (
        type: string,
        listener: (event: { data: unknown; ports: Port[] }) => void,
      ) => {
        if (type === 'message') asked = (data, port) => listener({ data, ports: [port] })
      },
      register: async () => undefined,
      ready: Promise.resolve(),
      controller: {},
    },
  })
  await startProjectUrls()
})

afterAll(() => vi.unstubAllGlobals())

beforeEach(() =>
  useProjectStore.setState({
    record: { id: 'project-a', name: 'A', storage: 'opfs', created: 0, opened: 0 },
    fs: memoryFileSystem({ [WALL]: 'wall of a' }),
  }),
)

afterEach(() => endLivePicture('Images/Wall.png'))

/** What the page answers a question, once it has said its last: « mine » first, if it says so. */
async function answers(question: Record<string, unknown>) {
  const port: Port = { said: [], postMessage: message => port.said.push(message) }
  asked({ type: 't3d-project-file', path: WALL, ...question }, port)
  await vi.waitFor(() => expect(port.said.at(-1)?.status).not.toBe('mine'))
  await vi.waitFor(() => expect(port.said.length).toBeGreaterThan(0))
  return port.said
}

const text = (bytes: unknown) =>
  bytes instanceof ArrayBuffer ? new TextDecoder().decode(bytes) : null

describe('the URL the engine reads a picture by', () => {
  // Read off the file alone, a picture being painted showed in the scene only once saved.
  it('is the picture as its tab draws it while it is painted and unsaved', async () => {
    showLivePicture('Images/Wall.png', new Uint8Array([137, 80, 78, 71]))

    expect(await editorAssets.url('/Images/Wall.png')).toMatch(/^blob:/)
  })
})

describe('a project file’s URL', () => {
  it('names the project, which a model’s pages, named relatively, keep', () => {
    const url = new URL(projectUrl(WALL) ?? '')
    expect(url.pathname).toBe(`/@project/project-a/${WALL}`)
    expect(new URL('page-0.bin', url).pathname).toBe('/@project/project-a/Textures/page-0.bin')
  })

  it('is none with no project open', () => {
    useProjectStore.setState({ record: null, fs: null })
    expect(projectUrl(WALL)).toBeNull()
  })
})

describe('what the page answers its worker', () => {
  it('says « mine » at once, then the file, each echoing the project', async () => {
    const said = await answers({ project: 'project-a' })

    expect(said.map(message => message.status)).toEqual(['mine', 200])
    expect(said).toMatchObject([{ project: 'project-a' }, { project: 'project-a' }])
    expect(text(said[1]?.bytes)).toBe('wall of a')
  })

  it('answers 404 at once for another project’s file, echoing it', async () => {
    expect(await answers({ project: 'project-b' })).toEqual([{ status: 404, project: 'project-b' }])
  })

  // A worker installed before projects were named waits for one answer, the open project's.
  it('answers a worker that names no project for the open one, in one message', async () => {
    const said = await answers({})

    expect(said.map(message => message.status)).toEqual([200])
    expect(text(said[0]?.bytes)).toBe('wall of a')
  })
})

describe('contentTypeOf', () => {
  it('serves a project file by the same table the API reads, a video or a model included', () => {
    expect(contentTypeOf('Films/Intro.MP4')).toBe('video/mp4')
    expect(contentTypeOf('Models/Car.glb')).toBe('model/gltf-binary')
    expect(contentTypeOf('Scripts/main.ts')).toBe('text/plain')
    expect(contentTypeOf('Data/blob.xyz')).toBe('application/octet-stream')
  })
})
