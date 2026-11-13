import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoadedModel } from 'trillion3d'

type Live = typeof import('./liveModelImages')
type Hook = typeof import('@/runtime/modelLoadHook')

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
  manifestUrl = 'a?r=1',
) {
  const fake = {
    record: Object.assign(record, {
      manifestUrl,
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
let hook: Hook
/** Lets go of the models followed. */
let unfollow = () => {}
/** A model loaded into a world's scene, as the runtime says it. */
const load = (manifest: string, loaded: LoadedModel, scene: object = WORLD) =>
  hook.modelLoaded(manifest, loaded, scene)
const WORLD = {}

beforeEach(async () => {
  vi.resetModules()
  live = await import('./liveModelImages')
  hook = await import('@/runtime/modelLoadHook')
  unfollow = live.followLoadedModels()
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
    for (const one of [gone, off, first, second, other, without]) load(CRATE, one.loaded)
    const given = picture()

    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(given), async () => [CRATE])

    expect(gone.fake.setImage).not.toHaveBeenCalled()
    expect(off.fake.setImage).not.toHaveBeenCalled()
    expect(first.fake.setImage).toHaveBeenCalledWith(0, given)
    expect(second.fake.setImage).not.toHaveBeenCalled()
    expect(other.fake.setImage).toHaveBeenCalledTimes(1)
    expect(without.fake.setImage).not.toHaveBeenCalled()
    expect(given.close).not.toHaveBeenCalled()

    // The next picture in, the one before is let go.
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [CRATE])
    expect(given.close).toHaveBeenCalled()
  })

  it('reaches a record loaded while it shows once, and none once it ended', async () => {
    const shown = picture()
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(shown), async () => [CRATE])
    const world = {}
    const later = model(world, [0])
    const copy = model(world, [0])
    load(CRATE, later.loaded)
    load(CRATE, copy.loaded)
    expect(later.fake.setImage).toHaveBeenCalledWith(0, shown)
    // Its record wears the picture already: a copy loaded after asks nothing more.
    expect(copy.fake.setImage).not.toHaveBeenCalled()

    await live.endModelImage(PAINTED)
    expect(later.fake.resetImage).toHaveBeenCalledWith(0)
    expect(shown.close).toHaveBeenCalled()
    const after = model({}, [0])
    load(CRATE, after.loaded)
    expect(after.fake.setImage).not.toHaveBeenCalled()
  })

  it('reaches a record whose copies are all off their scene, and lets it go at the end', async () => {
    const lone = model({}, [0], 'detached')
    load(CRATE, lone.loaded)
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [CRATE])
    expect(lone.fake.setImage).toHaveBeenCalledTimes(1)
    // Its manifest no longer listed: the record it reached is reached again.
    await live.showModelImage(PAINTED, [], 0, asBitmap(picture()), async () => [])
    expect(lone.fake.setImage).toHaveBeenCalledTimes(2)
    await live.endModelImage(PAINTED)
    expect(lone.fake.resetImage).toHaveBeenCalledWith(0)
  })

  it('reaches no model of another manifest', async () => {
    const elsewhere = model({}, [0])
    load('Models/Barrel/manifest.json', elsewhere.loaded)
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [CRATE])
    expect(elsewhere.fake.setImage).not.toHaveBeenCalled()
  })

  // A world closing meanwhile: said, the other models shown.
  it('shows the others when one model refuses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const refusing = model({}, [0])
    refusing.fake.setImage.mockRejectedValueOnce(new Error('gone'))
    const taking = model({}, [0])
    load(CRATE, refusing.loaded)
    load(CRATE, taking.loaded)

    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [CRATE])

    expect(taking.fake.setImage).toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('shows every compile still standing, and forgets a world once it is disposed', async () => {
    const old = model({}, [0], 'standing', 'a?r=1')
    const closing = model({}, [0])
    const scene = {}
    load(CRATE, old.loaded)
    load(CRATE, closing.loaded, scene)
    // The recompiled model, another revision of the same manifest, loaded in the other world.
    const fresh = model({}, [0], 'standing', 'a?r=2')
    const kept = model(fresh.fake.record, [0], 'standing', 'a?r=2')
    load(CRATE, fresh.loaded)
    load(CRATE, kept.loaded)
    hook.worldClosed(scene)

    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [CRATE])

    // An older compile still drawn (a foliage cell read before the recompile): its images keep
    // their place, so it shows the picture too.
    expect(old.fake.setImage).toHaveBeenCalledTimes(1)
    expect(closing.fake.setImage).not.toHaveBeenCalled()
    // The new compile, and its copy of the same record, once.
    expect(fresh.fake.setImage).toHaveBeenCalledTimes(1)
    expect(kept.fake.setImage).not.toHaveBeenCalled()
  })

  it('shows the picture at once on a model compiled after the last stroke', async () => {
    const compiled = ['Models/Crate/native/low/manifest.json']
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [
      CRATE,
      ...compiled,
    ])
    const late = model({}, [0])
    const elsewhere = model({}, [0])
    load(compiled[0] ?? '', late.loaded)
    load('Models/Barrel/manifest.json', elsewhere.loaded)
    await vi.waitFor(() => expect(late.fake.setImage).toHaveBeenCalledTimes(1))
    expect(elsewhere.fake.setImage).not.toHaveBeenCalled()
  })

  it('shows it on a model compiled once another was loaded since the stroke', async () => {
    const compiled: string[] = [CRATE]
    await live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), async () => [...compiled])
    load('Models/Barrel/manifest.json', model({}, [0]).loaded)
    await new Promise(done => setTimeout(done))
    compiled.push('Models/Crate/native/low/manifest.json')
    const late = model({}, [0])
    load('Models/Crate/native/low/manifest.json', late.loaded)

    await vi.waitFor(() => expect(late.fake.setImage).toHaveBeenCalledTimes(1))
  })

  it('reads again for a model compiled while an older read was under way', async () => {
    const compiled: string[] = [CRATE]
    const answers: (() => void)[] = []
    const compiledFrom = () => {
      const list = [...compiled]
      return new Promise<readonly string[]>(answer => answers.push(() => answer(list)))
    }
    const first = live.showModelImage(PAINTED, [CRATE], 0, asBitmap(picture()), compiledFrom)
    answers.shift()?.()
    await first
    load('Models/Barrel/manifest.json', model({}, [0]).loaded)
    compiled.push('Models/Crate/native/low/manifest.json')
    const late = model({}, [0])
    load('Models/Crate/native/low/manifest.json', late.loaded)
    answers.shift()?.()
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    answers.shift()?.()

    await vi.waitFor(() => expect(late.fake.setImage).toHaveBeenCalledTimes(1))
  })

  it('follows nothing once the models are not watched', () => {
    unfollow()
    expect(() => load(CRATE, model({}, [0]).loaded)).not.toThrow()
  })
})
