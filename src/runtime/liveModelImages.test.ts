import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoadedModel } from 'trillion3d'

type Live = typeof import('./liveModelImages')

const CRATE = 'Models/Crate/manifest.json'
const PAINTED = 'Models/Crate.glb#image/0.png'

/**
 * A loaded model of `record` — a manifest in a world — whose compile kept `images`,
 * standing in its world, else `destroyed` (its world keeping it) or `detached` (off its scene).
 */
function model(
  record: object,
  images: number[],
  state: 'standing' | 'destroyed' | 'detached' = 'standing',
) {
  const fake = {
    record: Object.assign(record, {
      metadata: { texturePreviews: images.map(image => ({ image })) },
    }),
    _alive: state !== 'destroyed',
    _link: state === 'standing' ? {} : null,
    setImage: vi.fn<(index: number, image: unknown) => Promise<void>>(async () => undefined),
    resetImage: vi.fn<(index: number) => Promise<void>>(async () => undefined),
  }
  // `as`: the members a live image reads of a loaded model, the rest never touched.
  return { fake, loaded: fake as unknown as LoadedModel }
}

const picture = () => ({ close: vi.fn() })

// `as`: the `close` a live image calls of a decoded picture, the rest the engine's.
const asBitmap = (fake: ReturnType<typeof picture>) => fake as unknown as ImageBitmap

/** The module afresh for each test: what a test loaded or showed stays in it. */
let live: Live

beforeEach(async () => {
  vi.resetModules()
  live = await import('./liveModelImages')
})

afterEach(() => vi.restoreAllMocks())

describe('a model image shown live', () => {
  it('reaches one standing model of each record that kept the image, as it was decoded', async () => {
    const world = {}
    const gone = model(world, [0], 'destroyed')
    const off = model(world, [0], 'detached')
    const first = model(world, [0])
    const second = model(world, [0])
    const other = model({}, [0])
    const without = model({}, [1])
    for (const one of [gone, off, first, second, other, without])
      live.modelLoaded(CRATE, one.loaded)
    const given = picture()

    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(given))

    expect(gone.fake.setImage).not.toHaveBeenCalled()
    expect(off.fake.setImage).not.toHaveBeenCalled()
    expect(first.fake.setImage).toHaveBeenCalledWith(0, given)
    expect(second.fake.setImage).not.toHaveBeenCalled()
    expect(other.fake.setImage).toHaveBeenCalledTimes(1)
    expect(without.fake.setImage).not.toHaveBeenCalled()
    expect(given.close).not.toHaveBeenCalled()

    // The next picture in, the one before is let go.
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()))
    expect(given.close).toHaveBeenCalled()
  })

  it('reaches a record loaded while it shows once, and none once it ended', async () => {
    const shown = picture()
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(shown))
    const world = {}
    const later = model(world, [0])
    const copy = model(world, [0])
    live.modelLoaded(CRATE, later.loaded)
    live.modelLoaded(CRATE, copy.loaded)
    expect(later.fake.setImage).toHaveBeenCalledWith(0, shown)
    // Its record wears the picture already: a copy loaded after asks nothing more.
    expect(copy.fake.setImage).not.toHaveBeenCalled()

    await live.endModelImage(PAINTED)
    expect(later.fake.resetImage).toHaveBeenCalledWith(0)
    expect(shown.close).toHaveBeenCalled()
    const after = model({}, [0])
    live.modelLoaded(CRATE, after.loaded)
    expect(after.fake.setImage).not.toHaveBeenCalled()
  })

  it('reaches a record whose copies are all off their scene, and lets it go at the end', async () => {
    const lone = model({}, [0], 'detached')
    live.modelLoaded(CRATE, lone.loaded)
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()))
    expect(lone.fake.setImage).toHaveBeenCalledTimes(1)
    // Its manifest no longer listed: the record it reached is reached again.
    await live.showModelImage(PAINTED, [], 0, asBitmap(picture()))
    expect(lone.fake.setImage).toHaveBeenCalledTimes(2)
    await live.endModelImage(PAINTED)
    expect(lone.fake.resetImage).toHaveBeenCalledWith(0)
  })

  it('reaches no model of another manifest', async () => {
    const elsewhere = model({}, [0])
    live.modelLoaded('Models/Barrel/manifest.json', elsewhere.loaded)
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()))
    expect(elsewhere.fake.setImage).not.toHaveBeenCalled()
  })

  // A world closing meanwhile: said, the other models shown.
  it('shows the others when one model refuses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const refusing = model({}, [0])
    refusing.fake.setImage.mockRejectedValueOnce(new Error('gone'))
    const taking = model({}, [0])
    live.modelLoaded(CRATE, refusing.loaded)
    live.modelLoaded(CRATE, taking.loaded)

    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()))

    expect(taking.fake.setImage).toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
