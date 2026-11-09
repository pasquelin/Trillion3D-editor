/*
 * Serves the open project's files at `/@project/<path>` so the engine can fetch textures, models
 * and scripts by URL, whatever store holds them (the browser's private storage or a folder of the
 * disk). The worker owns no file: it asks the page that fetched (`src/vfs/projectUrls.ts`) — for a
 * worker of a page, the editor's pages —, which reads its project and answers over a message
 * channel.
 */
const PREFIX = '/@project/'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return
  const path = decodeURIComponent(url.pathname.slice(PREFIX.length))
  event.respondWith(serve(event.clientId, path))
})

async function serve(clientId, path) {
  const asked = clientId ? await self.clients.get(clientId) : undefined
  // A worker of the page — a picture decoded off its thread — has no project to read: the pages
  // are asked instead, in turn, until one holds the file.
  const pages = asked?.type === 'window' ? [asked] : await self.clients.matchAll({ type: 'window' })
  if (pages.length === 0) return new Response('No editor page holds this project', { status: 503 })
  let answered = { status: 404 }
  for (const page of pages) {
    answered = await ask(page, path)
    if (answered.status === 200) break
  }
  const { status, bytes, type } = answered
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

/** Asks one page for a file of its project, over a channel of its own. */
function ask(client, path) {
  const channel = new MessageChannel()
  const answer = new Promise(resolve => {
    channel.port1.onmessage = event => resolve(event.data)
    setTimeout(() => resolve({ status: 504 }), 15000)
  })
  client.postMessage({ type: 't3d-project-file', path }, [channel.port2])
  return answer
}
