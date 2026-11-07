/*
 * Serves the open project's files at `/@project/<path>` so the engine can fetch textures, models
 * and scripts by URL, whatever store holds them (the browser's private storage or a folder of the
 * disk). The worker owns no file: it asks the page that fetched (`src/vfs/projectUrls.ts`), which
 * reads its project and answers over a message channel.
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
  const client = (clientId && (await self.clients.get(clientId))) || (await anyEditor())
  if (!client) return new Response('No editor page holds this project', { status: 503 })
  const channel = new MessageChannel()
  const answer = new Promise(resolve => {
    channel.port1.onmessage = event => resolve(event.data)
    setTimeout(() => resolve({ status: 504 }), 15000)
  })
  client.postMessage({ type: 't3d-project-file', path }, [channel.port2])
  const { status, bytes, type } = await answer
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

async function anyEditor() {
  const all = await self.clients.matchAll({ type: 'window' })
  return all[0] ?? null
}
