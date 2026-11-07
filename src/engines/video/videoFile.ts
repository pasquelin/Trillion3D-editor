import { THUMBNAIL_SIZE } from '@shared/domain/project'

/**
 * A film of the project in the page: what a sky plays and what its Content Browser tile shows. The
 * file is handed over whole, as a blob: the page's own URLs answer through a worker that may not
 * have started, and neither of these can wait on it.
 */
type LoadedVideo = { video: HTMLVideoElement; release(): void }

/** A decoder that never answers is a tile that never comes, and a slot of the pool held for it. */
const THUMBNAIL_WAIT_MS = 10_000

/** The file as a muted `<video>` holding its first frame. Refused when the browser cannot read it. */
export async function loadedVideo(bytes: Uint8Array, type?: string | null): Promise<LoadedVideo> {
  // `as`: the project's readers answer plain ArrayBuffers, never shared memory, so no copy is due.
  const whole = bytes as Uint8Array<ArrayBuffer>
  const url = URL.createObjectURL(new Blob([whole], type ? { type } : {}))
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const release = () => {
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
  try {
    await new Promise<void>((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      video.addEventListener(
        'error',
        () => reject(new Error(video.error?.message || 'The video cannot be played')),
        { once: true },
      )
      video.src = url
    })
  } catch (error) {
    release()
    throw error
  }
  return { video, release }
}

/**
 * The frame a film just loaded holds, its first, on a canvas with its longest side `longest`; null
 * for a film holding no picture, a `.webm` of sound alone.
 */
function firstFrame(video: HTMLVideoElement, longest: number): OffscreenCanvas | null {
  const own = Math.max(video.videoWidth, video.videoHeight)
  if (own === 0) return null
  const scale = longest / own
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')?.drawImage(video, 0, 0, width, height)
  return canvas
}

/** The PNG of a film's first frame, or null: an unreadable file, or a `.webm` of sound alone. */
export async function videoThumbnail(bytes: Uint8Array): Promise<Uint8Array | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), THUMBNAIL_WAIT_MS)
  })
  const opened = loadedVideo(bytes)
  // The wait ends either way: a decoder that answered leaves no timer behind it.
  const loaded = await Promise.race([opened, late]).finally(() => clearTimeout(timer))
  if (!loaded) {
    void opened.then(({ release }) => release()).catch(() => undefined)
    return null
  }
  const { video, release } = loaded
  try {
    const canvas = firstFrame(video, THUMBNAIL_SIZE)
    if (!canvas) return null
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    release()
  }
}
