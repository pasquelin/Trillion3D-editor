import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The service worker that serves the open project's files (`public/project-sw.js`), run against a
 * fake worker scope: who it asks for a file, and what it answers — with two editor tabs open on
 * the same project, and a picture decoded in a worker of one of them, which reads no project.
 */

const ORIGIN = 'https://editor.test'

type Answer = { status: number; bytes?: ArrayBuffer; type?: string }

/** A client of the scope: a tab of the editor, or a worker of one. */
type Client = {
  type: 'window' | 'worker'
  asked: string[]
  postMessage: (message: { path: string }, ports: MessagePort[]) => void
}

/** A client answering each file it is asked for as `answer` says; never, for null. */
function client(type: Client['type'], answer: (path: string) => Answer | null): Client {
  const asked: string[] = []
  return {
    type,
    asked,
    postMessage: ({ path }, [port]) => {
      asked.push(path)
      const said = answer(path)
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
  clients.windows = []
})

/** What the worker answers for `path`, fetched by the client `clientId`. */
function fetched(path: string, clientId: string): Promise<Response> {
  let answered: Promise<Response> | null = null
  fetchHandler({
    request: { url: `${ORIGIN}/@project/${encodeURIComponent(path)}` },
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
    const decoder = client('worker', () => null)
    const first = client('window', holding('wall'))
    const second = client('window', holding('wall'))
    clients.byId.set('decoder', decoder)
    clients.windows = [first, second]

    const response = await fetched('Textures/Wall.png', 'decoder')

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(await response.text()).toBe('wall')
    expect(decoder.asked).toEqual([])
    expect([first.asked, second.asked]).toEqual([['Textures/Wall.png'], []])
  })

  it('goes on to the next tab when one does not hold the file', async () => {
    const first = client('window', lacking)
    const second = client('window', holding('wall'))
    clients.byId.set(
      'decoder',
      client('worker', () => null),
    )
    clients.windows = [first, second]

    const response = await fetched('Textures/Wall.png', 'decoder')

    expect(await response.text()).toBe('wall')
    expect(second.asked).toEqual(['Textures/Wall.png'])
  })

  it('answers 404 when no tab holds it, and 503 with no tab open', async () => {
    clients.byId.set(
      'decoder',
      client('worker', () => null),
    )
    clients.windows = [client('window', lacking), client('window', lacking)]
    expect((await fetched('Textures/Gone.png', 'decoder')).status).toBe(404)

    clients.windows = []
    expect((await fetched('Textures/Wall.png', 'decoder')).status).toBe(503)
  })
})
