import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The service worker that serves the open project's files (`public/project-sw.js`), run against a
 * fake worker scope: who it asks for a file, and what it answers — with two editor tabs open on
 * the same project or on two, a page that never answers, and a picture decoded in a worker of one
 * of them, which reads no project.
 */

const ORIGIN = 'https://editor.test'

type Answer = { status: number; bytes?: ArrayBuffer; type?: string }

const PROJECT = 'project-a'

/** A client of the scope: a tab of the editor, or a worker of one. */
type Client = {
  type: 'window' | 'worker'
  asked: string[]
  postMessage: (message: { project: string; path: string }, ports: MessagePort[]) => void
}

/**
 * A client answering each file it is asked for as `answer` says; never, for null. A tab holding
 * `holds` answers 404 at once for another project's file, as `projectUrls.ts` does.
 */
function client(
  type: Client['type'],
  answer: (path: string) => Answer | null,
  holds = PROJECT,
): Client {
  const asked: string[] = []
  return {
    type,
    asked,
    postMessage: ({ project, path }, [port]) => {
      asked.push(path)
      const said = project === holds ? answer(path) : { status: 404 }
      if (said) port?.postMessage(said)
    },
  }
}

const holding = (bytes: string) => (): Answer => ({
  status: 200,
  bytes: new TextEncoder().encode(bytes).buffer,
  type: 'image/png',
})
const lacking = (): Answer => ({ status: 404 })

let fetchHandler: (event: unknown) => void = () => undefined
const clients: { byId: Map<string, Client>; windows: Client[] } = { byId: new Map(), windows: [] }

beforeAll(async () => {
  vi.stubGlobal('self', {
    location: { origin: ORIGIN },
    skipWaiting: () => undefined,
    clients: {
      get: async (id: string) => clients.byId.get(id),
      matchAll: async () => clients.windows,
      claim: async () => undefined,
    },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      if (type === 'fetch') fetchHandler = handler
    },
  })
  // Read as the browser runs it: a script of its own, outside the app's modules.
  const script = '../../public/project-sw.js'
  await import(/* @vite-ignore */ script)
})

beforeEach(() => {
  clients.byId.clear()
  // A worker of a tab — a picture decoded off its thread —, which reads no project.
  clients.byId.set(
    'decoder',
    client('worker', () => null),
  )
  clients.windows = []
})

afterEach(() => {
  vi.useRealTimers()
})

/** What the worker answers for `path` of `project`, fetched by the client `clientId`. */
function fetched(path: string, clientId: string, project = PROJECT): Promise<Response> {
  let answered: Promise<Response> | null = null
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  fetchHandler({
    request: { url: `${ORIGIN}/@project/${encodeURIComponent(project)}/${encoded}?r=0` },
    clientId,
    respondWith: (response: Promise<Response>) => (answered = response),
  })
  if (!answered) throw new Error(`${path} was not answered`)
  return answered
}

describe('the project’s files served to the engine', () => {
  it('asks a tab’s own request of that tab alone', async () => {
    const first = client('window', holding('first'))
    const second = client('window', holding('second'))
    clients.byId.set('tab-2', second)
    clients.windows = [first, second]

    const response = await fetched('Textures/Wall.png', 'tab-2')

    expect(await response.text()).toBe('second')
    expect(first.asked).toEqual([])
  })

  // Two tabs on the same project: either one holds the file, the first that answers serves it.
  it('asks the tabs for a worker’s request, never the worker, which reads no project', async () => {
    const decoder = clients.byId.get('decoder')
    const first = client('window', holding('wall'))
    const second = client('window', holding('wall'))
    clients.windows = [first, second]

    const response = await fetched('Textures/Wall.png', 'decoder')

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(await response.text()).toBe('wall')
    expect(decoder?.asked).toEqual([])
  })

  it('takes the tab that holds the file when another does not', async () => {
    const first = client('window', lacking)
    const second = client('window', holding('wall'))
    clients.windows = [first, second]

    const response = await fetched('Textures/Wall.png', 'decoder')

    expect(await response.text()).toBe('wall')
    expect(second.asked).toEqual(['Textures/Wall.png'])
  })

  // Asked all at once: a page that never answers — stuck, or no editor — delays no file.
  it('serves a worker’s request while another page never answers', async () => {
    vi.useFakeTimers()
    const stuck = client('window', () => null)
    clients.windows = [stuck, client('window', holding('wall'))]

    const response = await fetched('Textures/Wall.png', 'decoder')

    expect(await response.text()).toBe('wall')
    expect(stuck.asked).toEqual(['Textures/Wall.png'])
  })

  it('answers 404 once a page that never answers is given up, the others lacking the file', async () => {
    vi.useFakeTimers()
    clients.windows = [client('window', () => null), client('window', lacking)]

    const response = fetched('Textures/Gone.png', 'decoder')
    await vi.advanceTimersByTimeAsync(5000)

    expect((await response).status).toBe(404)
  })

  // Each project's file of the same path is its own, whichever tab answers first.
  it('serves each project’s file from the tab holding that project', async () => {
    const first = client('window', holding('wall of a'), 'project-a')
    const second = client('window', holding('wall of b'), 'project-b')
    clients.windows = [first, second]

    const ofA = await fetched('Textures/Wall.png', 'decoder', 'project-a')
    const ofB = await fetched('Textures/Wall.png', 'decoder', 'project-b')

    expect(await ofA.text()).toBe('wall of a')
    expect(await ofB.text()).toBe('wall of b')
  })

  it('answers 404 to a tab asking a file of a project it no longer holds', async () => {
    const tab = client('window', holding('wall of b'), 'project-b')
    clients.byId.set('tab', tab)
    clients.windows = [tab]

    expect((await fetched('Textures/Wall.png', 'tab', 'project-a')).status).toBe(404)
  })

  it('answers 404 when no tab holds it, and 503 with no tab open', async () => {
    clients.windows = [client('window', lacking), client('window', lacking)]
    expect((await fetched('Textures/Gone.png', 'decoder')).status).toBe(404)

    clients.windows = []
    expect((await fetched('Textures/Wall.png', 'decoder')).status).toBe(503)
  })
})
