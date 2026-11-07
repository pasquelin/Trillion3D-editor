import { describe, expect, it, vi } from 'vitest'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { createThumbnailCache, type ThumbnailCacheDeps } from './thumbnailCache'

const rendered = (bytes = 16): Uint8Array => new Uint8Array(bytes).fill(7)

function project(seed: Record<string, Uint8Array> = {}) {
  const fs = memoryFileSystem(seed)
  const cache = (overrides: Partial<ThumbnailCacheDeps> = {}) =>
    createThumbnailCache({
      project: () => ({ fs, root: 'project-1' }),
      render: async () => rendered(),
      concurrency: () => 2,
      ...overrides,
    })
  return { fs, cache }
}

const held = async (fs: FileSystem): Promise<string[]> =>
  (await fs.list(THUMBNAILS_FOLDER)).map(entry => entry.path)

describe('createThumbnailCache', () => {
  it('renders a preview once and keeps it under the project index', async () => {
    const { cache } = project({ 'Audio/wind.ogg': new Uint8Array([1, 2, 3]) })
    const render = vi.fn(async () => rendered())
    const thumbnails = cache({ render })

    const first = await thumbnails.of('Audio/wind.ogg')
    const second = await thumbnails.of('Audio/wind.ogg')

    expect(first).toBe(second)
    expect(first).toContain(THUMBNAILS_FOLDER)
    expect(render).toHaveBeenCalledOnce()
  })

  // A film past what a tile reads is refused unread: its bytes were read whole to be let go.
  it('tells the renderer the size of the file, so a large one is refused unread', async () => {
    const { cache } = project({ 'Video/dusk.mp4': new Uint8Array(5) })
    const render = vi.fn(async () => null)

    await cache({ render }).of('Video/dusk.mp4')

    expect(render).toHaveBeenCalledWith('Video/dusk.mp4', 5)
  })

  it('renders again once the file behind it has changed', async () => {
    const { fs, cache } = project({ 'Audio/wind.ogg': new Uint8Array([1, 2, 3]) })
    const render = vi.fn(async () => rendered())
    const thumbnails = cache({ render })
    const before = await thumbnails.of('Audio/wind.ogg')

    await fs.write('Audio/wind.ogg', new Uint8Array([9, 9, 9, 9, 9, 9]))
    const after = await thumbnails.of('Audio/wind.ogg')

    expect(after).not.toBe(before)
    expect(render).toHaveBeenCalledTimes(2)
  })

  // The ink is drawn into the picture: the other theme's preview is another file.
  it('renders again once what the picture is drawn with has changed', async () => {
    const { cache } = project({ 'Audio/wind.ogg': new Uint8Array([1, 2, 3]) })
    let ink = '#37be37'
    const render = vi.fn(async () => rendered())
    const thumbnails = cache({ render, look: () => ink })

    const dark = await thumbnails.of('Audio/wind.ogg')
    ink = '#167b16'
    const light = await thumbnails.of('Audio/wind.ogg')

    expect(light).not.toBe(dark)
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('answers nothing for what it cannot draw, and writes nothing either', async () => {
    const { fs, cache } = project({ 'Models/chair.glb': new Uint8Array([1]) })
    await fs.mkdir('Textures')
    const thumbnails = cache({ render: async () => null })

    expect(await thumbnails.of('Models/chair.glb')).toBeNull()
    expect(await thumbnails.of('Textures')).toBeNull()
    expect(await thumbnails.of('Images/gone.jpg')).toBeNull()
    expect(await fs.stat(THUMBNAILS_FOLDER)).toBeNull()
  })

  it('takes a renderer that fails for one that could not draw', async () => {
    const { cache } = project({ 'Materials/Rust.mtlx': new Uint8Array([1]) })
    const thumbnails = cache({ render: async () => Promise.reject(new Error('no GPU')) })

    expect(await thumbnails.of('Materials/Rust.mtlx')).toBeNull()
  })

  it('asks the renderer once for a file it could not draw', async () => {
    const { fs, cache } = project({ 'Models/chair.glb': new Uint8Array([1]) })
    const render = vi.fn(async () => null)
    const thumbnails = cache({ render })

    await thumbnails.of('Models/chair.glb')
    await thumbnails.of('Models/chair.glb')
    expect(render).toHaveBeenCalledOnce()

    await fs.write('Models/chair.glb', new Uint8Array([4, 5, 6, 7]))
    await thumbnails.of('Models/chair.glb')

    expect(render).toHaveBeenCalledTimes(2)
  })

  it('refuses a path that walks out of the project', async () => {
    const { cache } = project()
    const render = vi.fn(async () => rendered())

    expect(await cache({ render }).of('../../.ssh/id_rsa')).toBeNull()
    expect(render).not.toHaveBeenCalled()
  })

  it('answers nothing while no project is open', async () => {
    const { cache } = project({ 'Audio/wind.ogg': new Uint8Array([1]) })
    expect(await cache({ project: () => null }).of('Audio/wind.ogg')).toBeNull()
  })

  it('drops the least recently read once the ceiling is passed', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const { fs, cache } = project({
      'Audio/one.ogg': bytes,
      'Audio/two.ogg': bytes,
      'Audio/three.ogg': bytes,
    })
    let clock = 0
    const thumbnails = cache({
      render: async () => rendered(64),
      maxBytes: 140,
      now: () => (clock += 1000),
    })

    const one = await thumbnails.of('Audio/one.ogg')
    const two = await thumbnails.of('Audio/two.ogg')
    // A HIT on the first: `two` becomes the stalest of the two, though it was written second.
    await thumbnails.of('Audio/one.ogg')
    await thumbnails.of('Audio/three.ogg')

    const left = await held(fs)
    expect(left).toContain(one)
    expect(left).not.toContain(two)
    expect(left).toHaveLength(2)
  })
})
