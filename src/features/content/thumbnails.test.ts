// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { foliageType } from '@/features/foliage/foliageDefaults'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { foliageTypeAssetText } from '@/model/foliageAsset'
import type { ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { readText, type FileEntry, type FileSystem } from '@/vfs/types'
import {
  isClearThumbnail,
  noteListed,
  pictureUrlOf,
  thumbnailKindOf,
  thumbnailOf,
  useThumbnails,
} from './thumbnails'

const { materialThumbnail, modelThumbnail } = vi.hoisted(() => ({
  materialThumbnail: vi.fn(() => Promise.resolve(new Uint8Array([2]))),
  modelThumbnail: vi.fn(() => Promise.resolve(new Uint8Array([1]))),
}))
vi.mock('@/engine/assetThumbnails', () => ({ materialThumbnail, modelThumbnail }))

describe('which files the Content Browser draws a picture of', () => {
  it('draws a sound, a film, a material, a compiled model, a foliage type and a particle system', () => {
    expect(thumbnailKindOf('Audio/Wind.ogg')).toBe('sound')
    expect(thumbnailKindOf('Video/Dusk.mp4')).toBe('video')
    expect(thumbnailKindOf('Video/Dusk.webm')).toBe('video')
    expect(thumbnailKindOf('Materials/Rust.mtlx')).toBe('material')
    expect(thumbnailKindOf('Models/Hero/native/full/manifest.json')).toBe('model')
    expect(thumbnailKindOf('Models/Grass.foliage.json')).toBe('foliageType')
    expect(thumbnailKindOf('Effects/Fire.particles.json')).toBe('particleSystem')
    // A sky keeps its glyph: no renderer of a model is handed its glTF.
    expect(thumbnailKindOf('Skyboxes/Dusk.gltf')).toBeNull()
  })

  // No loader of the page reads a source format: the compiled model is what has a picture.
  it('leaves a model the compiler has not made, and the kinds that keep their glyph', () => {
    expect(thumbnailKindOf('Models/chair.fbx')).toBeNull()
    expect(thumbnailKindOf('Scenes/Main.scene.json')).toBeNull()
    expect(thumbnailKindOf('Scripts/player.ts')).toBeNull()
  })

  // An added glow over nothing would vanish from a clear picture: an effect keeps its floor.
  it('draws a material and a model alone, a sound and an effect on their ground', () => {
    expect(isClearThumbnail('Materials/Rust.mtlx')).toBe(true)
    expect(isClearThumbnail('Models/Hero/native/full/manifest.json')).toBe(true)
    expect(isClearThumbnail('Models/Grass.foliage.json')).toBe(true)
    expect(isClearThumbnail('Audio/Wind.ogg')).toBe(false)
    expect(isClearThumbnail('Effects/Fire.particles.json')).toBe(false)
    expect(isClearThumbnail('Images/facade.jpg')).toBe(false)
  })
})

/** The asks answered, and the frame that tells the store what landed. */
const flush = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise(resolve => setTimeout(resolve, 0))
  await new Promise(resolve => requestAnimationFrame(resolve))
}

/** Where a file's picture is served, or nothing. */
const shownAt = (path: string): string | undefined => {
  const url = pictureUrlOf(path)
  return url && new URL(url).pathname
}

describe('the picture standing for a file', () => {
  beforeEach(() => {
    // Served by the worker under the open project's id (`projectUrls.ts`).
    useProjectStore.setState({
      fs: null,
      record: { id: 'p1', name: 'Test', storage: 'opfs', created: 0, opened: 0 },
    })
    useThumbnails.setState({ drawn: {}, moved: {} })
  })

  it('is an image itself, when the page decodes it', () => {
    expect(shownAt('Images/Brick.png')).toBe('/@project/p1/Images/Brick.png')
    expect(shownAt('Images/Brick.JPG')).toBe('/@project/p1/Images/Brick.JPG')
  })

  // A sky slot and the picker handed these to `<img>`, which showed a broken picture.
  it('is none for an image no page decodes, a 3D file, or a kind that keeps its glyph', () => {
    expect(pictureUrlOf('Images/Sky.hdr')).toBeUndefined()
    expect(pictureUrlOf('Images/Brick.ktx2')).toBeUndefined()
    expect(pictureUrlOf('Models/chair.glb')).toBeUndefined()
    expect(pictureUrlOf('Scripts/player.ts')).toBeUndefined()
  })

  it('is the thumbnail of what a renderer draws, once drawn', () => {
    expect(pictureUrlOf('Video/Dusk.mp4')).toBeUndefined()

    useThumbnails.setState({ drawn: { 'Video/Dusk.mp4': `${THUMBNAILS_FOLDER}/dusk.png` } })

    expect(shownAt('Video/Dusk.mp4')).toBe(`/@project/p1/${THUMBNAILS_FOLDER}/dusk.png`)
  })

  // One URL for every surface: a tile of the browser and a slot showed one image under two, and it
  // was fetched and decoded twice.
  it('is shown at the image itself, stamped with the editor’s writes alone', () => {
    const url = new URL(pictureUrlOf('Images/Brick.png') ?? '')

    expect(url.pathname).toBe('/@project/p1/Images/Brick.png')
    expect([...url.searchParams.keys()]).toEqual(['r'])
  })

  // A return to the page asked every slot's image again, read and decoded whole, though unchanged.
  it('is shown at the same URL on coming back to the page', () => {
    const before = pictureUrlOf('Images/Brick.png')
    useThumbnails.setState(state => ({ returns: state.returns + 1 }))

    expect(pictureUrlOf('Images/Brick.png')).toBe(before)
  })
})

describe('an image of a picked folder', () => {
  const BRICK = 'Images/Brick.png'
  /** The folder itself, written behind the editor's back. */
  let disk: FileSystem
  let fs: FileSystem
  let stat: MockInstance<FileSystem['stat']>
  const reads = () => stat.mock.calls.filter(([one]) => one === BRICK).length
  const back = () => window.dispatchEvent(new Event('focus'))
  /** A moment later, so the file's time on disk moves. */
  const later = () => new Promise(resolve => setTimeout(resolve, 2))
  const listed = (modified: number): FileEntry[] => [
    { path: BRICK, name: 'Brick.png', kind: 'file', size: 3, modified },
  ]

  beforeEach(() => {
    useProjectStore.setState({ fs: null, record: null })
    disk = memoryFileSystem({ [BRICK]: 'png' })
    fs = watchedFileSystem(disk)
    stat = vi.spyOn(fs, 'stat')
    // `as`: the pictures read the record's id and where the project lives alone.
    useProjectStore.setState({ fs, record: { id: 'project', storage: 'folder' } as ProjectRecord })
  })

  // A return to the page read and decoded every slot's image whole: a read of its time tells.
  it('keeps its URL on coming back when nothing changed, its time read once per return', async () => {
    const first = pictureUrlOf(BRICK)
    pictureUrlOf(BRICK)
    await flush()

    back()
    pictureUrlOf(BRICK)
    pictureUrlOf(BRICK)
    await flush()

    expect(reads()).toBe(2)
    expect(pictureUrlOf(BRICK)).toBe(first)
  })

  it('moves its URL on coming back once the file changed on disk, and once only', async () => {
    const first = pictureUrlOf(BRICK)
    await flush()
    await later()
    await disk.write(BRICK, 'png, edited elsewhere')

    back()
    pictureUrlOf(BRICK)
    await flush()
    const moved = pictureUrlOf(BRICK)
    back()
    pictureUrlOf(BRICK)
    await flush()

    expect(moved).not.toBe(first)
    expect(pictureUrlOf(BRICK)).toBe(moved)
  })

  // Each image's time, told on its own, redrew the Content Browser's list once per image moved.
  it('tells the store once for the images seen moved in one frame', async () => {
    const STONE = 'Images/Stone.png'
    await disk.write(STONE, 'png')
    pictureUrlOf(BRICK)
    pictureUrlOf(STONE)
    await flush()
    await later()
    await disk.write(BRICK, 'png, edited elsewhere')
    await disk.write(STONE, 'png, edited elsewhere')
    back()
    const told = vi.fn()
    const stop = useThumbnails.subscribe(told)

    pictureUrlOf(BRICK)
    pictureUrlOf(STONE)
    await flush()
    stop()

    expect(told).toHaveBeenCalledOnce()
    expect(Object.keys(useThumbnails.getState().moved).sort()).toEqual([BRICK, STONE])
  })

  // The write moved the revision on the URL: its new time, read after, is no second change.
  it('moves its URL once when the editor writes it', async () => {
    const first = pictureUrlOf(BRICK)
    await flush()
    await later()
    await fs.write(BRICK, 'png, saved')

    const written = pictureUrlOf(BRICK)
    await flush()

    expect(reads()).toBe(2)
    expect(written).not.toBe(first)
    expect(pictureUrlOf(BRICK)).toBe(written)
  })

  // The Content Browser's listing holds every time it shows: no read of its own per tile.
  it('takes its time from the listing, and moves its URL when a listing says it moved', async () => {
    const { returns } = useThumbnails.getState()
    noteListed(listed(1), returns)
    const first = pictureUrlOf(BRICK)
    await flush()

    expect(reads()).toBe(0)
    noteListed(listed(2), returns)
    expect(pictureUrlOf(BRICK)).not.toBe(first)
  })

  // Read before the return, a listing may predate what changed: the read after the return tells.
  it('leaves a listing read across a return to the read after it', async () => {
    const { returns } = useThumbnails.getState()
    const first = pictureUrlOf(BRICK)
    await flush()

    back()
    noteListed(listed(1), returns)
    pictureUrlOf(BRICK)
    await flush()

    expect(reads()).toBe(2)
    expect(pictureUrlOf(BRICK)).toBe(first)
  })

  // The browser's own storage changes through the editor alone, whose writes the URL carries.
  it('is not read when the project lives in the browser', async () => {
    // `as`: the pictures read the record's id and where the project lives alone.
    useProjectStore.setState({ record: { id: 'project', storage: 'opfs' } as ProjectRecord })

    pictureUrlOf(BRICK)
    await flush()

    expect(reads()).toBe(0)
  })
})

describe('when a picture is asked again', () => {
  const WIND = 'Audio/Wind.ogg'
  const RUST = 'Materials/Rust.mtlx'
  let fs: FileSystem
  let stat: MockInstance<FileSystem['stat']>
  /** How many times the cache read the file: once per ask. */
  const asks = (path: string) => stat.mock.calls.filter(([read]) => read === path).length

  beforeEach(() => {
    useProjectStore.setState({ fs: null, record: null })
    fs = watchedFileSystem(memoryFileSystem({ [WIND]: 'ogg', [RUST]: 'mtlx' }))
    stat = vi.spyOn(fs, 'stat')
    // `as`: the cache reads the record's id and where the project lives alone.
    useProjectStore.setState({ fs, record: { id: 'project', storage: 'folder' } as ProjectRecord })
  })

  // A surface redraws often: each draw asking again would read the file each time.
  it('once the editor writes the file, and not before', async () => {
    pictureUrlOf(WIND)
    pictureUrlOf(WIND)
    await flush()
    expect(asks(WIND)).toBe(1)

    await fs.write(WIND, 'ogg, longer')
    pictureUrlOf(WIND)
    await flush()
    expect(asks(WIND)).toBe(2)
  })

  /** An instance is drawn with its parent: what may have moved it asks its tile again. */
  it('for a material, once what it can be drawn with may have moved, and nothing else then', async () => {
    pictureUrlOf(WIND)
    pictureUrlOf(RUST)
    await flush()

    useThumbnails.setState(state => ({ looks: state.looks + 1 }))
    pictureUrlOf(WIND)
    pictureUrlOf(RUST)
    await flush()

    expect(asks(WIND)).toBe(1)
    expect(asks(RUST)).toBe(2)
  })

  // A picked folder changes behind the editor's back: only the cache's own key can tell. Asked
  // once at the return, not at every draw after it.
  it('once the page is come back to', async () => {
    pictureUrlOf(WIND)
    await flush()
    const returns = useThumbnails.getState().returns

    window.dispatchEvent(new Event('focus'))
    pictureUrlOf(WIND)
    pictureUrlOf(WIND)
    await flush()

    expect(useThumbnails.getState().returns).toBe(returns + 1)
    expect(asks(WIND)).toBe(2)
  })

  // The browser's own storage changes through the editor alone: nothing to ask again.
  it('not when the project lives in the browser', () => {
    // `as`: the listener reads where the project lives alone.
    useProjectStore.setState({ record: { id: 'project', storage: 'opfs' } as ProjectRecord })
    const returns = useThumbnails.getState().returns

    window.dispatchEvent(new Event('focus'))

    expect(useThumbnails.getState().returns).toBe(returns)
  })
})

describe('a foliage type’s picture', () => {
  const MESH = 'Models/Grass/native/full/manifest.json'
  const open = (mesh: string) =>
    useProjectStore.setState({
      fs: memoryFileSystem({
        [MESH]: '{}',
        'Models/Grass.foliage.json': foliageTypeAssetText(foliageType({ id: 'grass', mesh })),
      }),
      // `as`: the cache reads the record's id alone.
      record: { id: 'project' } as ProjectRecord,
    })

  beforeEach(() => vi.clearAllMocks())

  it('is nothing while the type has no mesh', async () => {
    open('')

    expect(await thumbnailOf('Models/Grass.foliage.json')).toBeNull()
    expect(modelThumbnail).not.toHaveBeenCalled()
  })

  // Shot under its own key too, it would be a second full shot of the same model.
  it('is its mesh’s, shot once for both', async () => {
    open(MESH)

    const type = await thumbnailOf('Models/Grass.foliage.json')

    expect(type).not.toBeNull()
    expect(await thumbnailOf(MESH)).toBe(type)
    expect(modelThumbnail).toHaveBeenCalledTimes(1)
  })
})

describe('asking for pictures', () => {
  const tiles = ['Materials/a.mtlx', 'Materials/b.mtlx', 'Materials/c.mtlx']

  beforeEach(() => {
    useProjectStore.setState({ fs: null, record: null })
    useThumbnails.setState({ drawn: {} })
  })

  it('holds one answer per file, however many times it was asked again', async () => {
    for (let looks = 0; looks < 50; looks += 1) {
      useThumbnails.setState({ looks })
      for (const path of tiles) pictureUrlOf(path)
    }
    await flush()

    expect(Object.keys(useThumbnails.getState().drawn).sort()).toEqual(tiles)
  })

  // Every tile on screen, every write: the store is told only what changes a tile.
  it('tells nobody when the answer is the picture already shown', async () => {
    useThumbnails.setState({ looks: 1000 })
    for (const path of tiles) pictureUrlOf(path)
    await flush()
    useThumbnails.setState({ looks: 1001 })
    const told = vi.fn()
    const stop = useThumbnails.subscribe(told)

    for (const path of tiles) pictureUrlOf(path)
    await flush()

    expect(told).not.toHaveBeenCalled()
    stop()
  })

  // Each landing on its own copied `drawn` and redrew every list: forty tiles, forty redraws.
  it('tells the store once for the pictures landed in one frame', async () => {
    useThumbnails.setState({ looks: 2000 })
    const told = vi.fn()
    const stop = useThumbnails.subscribe(told)

    for (const path of tiles) pictureUrlOf(path)
    await flush()

    expect(told).toHaveBeenCalledOnce()
    expect(Object.keys(useThumbnails.getState().drawn).sort()).toEqual(tiles)
    stop()
  })
})

describe('what asks a material’s tile again', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const looksAfter = async (write: (fs: FileSystem) => Promise<void>): Promise<number> => {
    const fs = watchedFileSystem(memoryFileSystem({ 'Models/m/a.txt': 'x' }))
    const before = useThumbnails.getState().looks
    await write(fs)
    await vi.advanceTimersByTimeAsync(100)
    return useThumbnails.getState().looks - before
  }

  it('is not a scene, a script, or a thumbnail written', async () => {
    expect(
      await looksAfter(async fs => {
        await fs.write('Scenes/Main.scene.json', '{}')
        await fs.write('Scripts/a.ts', '')
        await fs.write(`${THUMBNAILS_FOLDER}/key.png`, new Uint8Array([1]))
      }),
    ).toBe(0)
  })

  it('is a material or an image written, once for a burst', async () => {
    expect(
      await looksAfter(async fs => {
        await fs.write('Materials/a.mtlx', '')
        await fs.write('Textures/a.png', new Uint8Array([1]))
      }),
    ).toBe(1)
  })

  it('is a folder taken away, which may have held one', async () => {
    expect(await looksAfter(fs => fs.remove('Models/m'))).toBe(1)
  })

  // A compile prunes its pages by the hundred: no material cites them.
  it('is not a compiled model’s cache pruned', async () => {
    expect(
      await looksAfter(async fs => {
        await fs.write('Models/m/native/full/page0.json', '{}')
        await fs.remove('Models/m/native/full/page0.json')
        await fs.remove('Models/m/native')
      }),
    ).toBe(0)
  })
})

describe('what a material is drawn with', () => {
  const BASE = 'Materials/Base.mtlx'
  const RUST = 'Materials/Rust.mtlx'
  let fs: FileSystem

  beforeEach(() => {
    useProjectStore.setState({ fs: null, record: null })
    fs = watchedFileSystem(
      memoryFileSystem({
        [BASE]: materialText(newMaterial(), BASE),
        [RUST]: materialText(newInstance(BASE), RUST),
      }),
    )
    // `as`: the cache reads the record's id alone.
    useProjectStore.setState({ fs, record: { id: 'project' } as ProjectRecord })
  })

  it('follows its parent, so an instance is drawn again when that changes', async () => {
    const before = await thumbnailOf(RUST)
    await fs.write(BASE, `${await readText(fs, BASE)}\n`)

    expect(before).not.toBeNull()
    expect(await thumbnailOf(RUST)).not.toBe(before)
  })

  // A burst of `looks` asks every material shown again: only what it cites can have moved.
  it('reads the material once until it is written, weighing what it cites at every ask', async () => {
    const read = vi.spyOn(fs, 'read')
    const reads = (path: string) => read.mock.calls.filter(([one]) => one === path).length

    await thumbnailOf(RUST)
    await thumbnailOf(RUST)
    expect(reads(RUST)).toBe(1)

    await fs.write(RUST, `${await readText(fs, RUST)}\n`)
    await thumbnailOf(RUST)
    expect(reads(RUST)).toBe(3)
  })
})
