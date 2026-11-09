/*
 * Serves the open project's files at `/@project/<project id>/<path>` so the engine can fetch
 * textures, models and scripts by URL, whatever store holds them (the browser's private storage or
 * a folder of the disk). The worker owns no file: it asks the page that fetched
 * (`src/vfs/projectUrls.ts`) — for a worker of a page, every editor page at once —, which reads
 * its project and answers over a message channel. The project's id is in the path, not the query,
 * so a model's pages, named relatively by its manifest, keep it; a page holding another project
 * answers 404 at once, and two tabs on two projects never serve each other a file of the same path.
 */
const PREFIX = '/@project/'

/**
 * How long a page is waited for: an editor page answers at once — 404 for another project's file,
 * the bytes read off its project's storage for its own —; any other page of the origin never does.
 */
const ANSWER_MS = 5000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return
  const rest = url.pathname.slice(PREFIX.length)
  const cut = rest.indexOf('/')
  const project = cut > 0 ? decodeURIComponent(rest.slice(0, cut)) : ''
  const path = decodeURIComponent(rest.slice(cut + 1))
  event.respondWith(serve(event.clientId, project, path))
})

async function serve(clientId, project, path) {
  if (!project) return new Response('No project is named in this address', { status: 404 })
  const asked = clientId ? await self.clients.get(clientId) : undefined
  // A worker of the page — a picture decoded off its thread — has no project to read: the pages
  // are asked instead, all at once, the first that holds the file serving it.
  const pages = asked?.type === 'window' ? [asked] : await self.clients.matchAll({ type: 'window' })
  if (pages.length === 0) return new Response('No editor page holds this project', { status: 503 })
  const { status, bytes, type } = await firstFound(pages.map(page => ask(page, project, path)))
  if (status !== 200) return new Response(null, { status })
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': type || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })
}

/**
 * The first answer holding the file; else, once every page answered, 404 when a page said it has
 * no such file, 504 when none said anything.
 */
function firstFound(answers) {
  return new Promise(resolve => {
    let left = answers.length
    let missing = { status: 504 }
    for (const answer of answers)
      void answer.then(answered => {
        if (answered.status === 200) resolve(answered)
        else if (answered.status === 404) missing = answered
        left -= 1
        if (left === 0) resolve(missing)
      })
  })
}

/** Asks one page for a file of project `project`, over a channel of its own. */
function ask(client, project, path) {
  const channel = new MessageChannel()
  const answer = new Promise(resolve => {
    const late = setTimeout(() => resolve({ status: 504 }), ANSWER_MS)
    channel.port1.onmessage = event => {
      clearTimeout(late)
      resolve(event.data)
    }
  })
  client.postMessage({ type: 't3d-project-file', project, path }, [channel.port2])
  return answer
}
