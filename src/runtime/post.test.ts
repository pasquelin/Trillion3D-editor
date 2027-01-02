import type { EffectPass, Material, World } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newMaterial, type MaterialAsset } from '@/model/materialAsset'
import { testEngine } from '@/testing/engine-fixtures'
import type { AssetSource } from './build'
import { forgetMaterials, onMaterialBuilt } from './materialFiles'
import { createPost } from './post'
import { encodeRgbe } from '@shared/domain/rgbe'

/** What the editor hands for a material it holds; none, and a read fails as a missing file. */
let held: ((path: string) => Promise<unknown>) | null = null
const holding = (read: typeof held) => {
  held = read
}
const assets: AssetSource = {
  url: async path => `memory:${path}`,
  read: async path => {
    if (!held) throw new Error(`No material at ${path}`)
    return held(path)
  },
}
const GRADE = 'Materials/Grade.mtlx'
const GLOW = 'Materials/Glow.mtlx'
const POST: MaterialAsset = { ...newMaterial(), domain: 'postProcess' }

/** The image a post writes: its four fields, its passes, and the blendables it joins. */
function image() {
  const passes: EffectPass[] = []
  const blendables = new testEngine.Blendables()
  const world = {
    exposure: 1,
    toneMapping: 'filmic',
    vignette: 0.4,
    sharpness: 0,
    effects: {
      passes,
      blendables,
      add: (pass: EffectPass) => void passes.push(pass),
      remove: (pass: EffectPass) => void passes.splice(passes.indexOf(pass), 1),
    },
  }
  // `as`: a post reads and writes these members of a world alone.
  return { world: world as unknown as World, blendables }
}

/** How many builds of each file landed since. */
function counting() {
  const builds: Record<string, number> = {}
  const off = onMaterialBuilt(path => void (builds[path] = (builds[path] ?? 0) + 1))
  return { of: (path: string) => builds[path] ?? 0, off }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20))

/** Pictures the page fetches, by the project path their URL ends on. */
function serving(pictures: Record<string, Uint8Array<ArrayBuffer>>) {
  vi.stubGlobal('fetch', async (url: string) => {
    const found = pictures[url.replace('memory:', '')]
    return found ? new Response(found) : new Response(null, { status: 404 })
  })
}

/** A picture of range `size` across, of one grey. */
const pictureOf = (size: number, grey: number) =>
  new Uint8Array(encodeRgbe(new Float32Array(size * size * 4).fill(grey), size, size))

afterEach(() => {
  holding(null)
  vi.unstubAllGlobals()
  forgetMaterials()
})

describe("a level's post on the image", () => {
  it('builds its post-process materials once, and keeps them while the rest changes', async () => {
    holding(async () => POST)
    const { world, blendables } = image()
    const post = createPost(testEngine, world, assets)
    post.apply({ exposure: 1, materials: [{ path: GRADE, weight: 1 }] })
    await expect.poll(() => blendables.size).toBe(1)
    const built = counting()

    for (let tick = 1; tick <= 5; tick++) {
      post.apply({
        exposure: 1 + tick / 10,
        vignette: tick / 10,
        materials: [{ path: GRADE, weight: 1 }],
      })
      expect(blendables.size).toBe(1)
    }
    await settle()

    expect(built.of(GRADE)).toBe(0)
    expect(world.exposure).toBeCloseTo(1.5)
    built.off()
  })

  it('weighs a material again without building it', async () => {
    holding(async () => POST)
    const { world, blendables } = image()
    const post = createPost(testEngine, world, assets)
    post.apply({ materials: [{ path: GRADE, weight: 1 }] })
    await expect.poll(() => blendables.size).toBe(1)
    const built = counting()

    post.apply({ materials: [{ path: GRADE, weight: 0.25 }] })
    await settle()

    expect(blendables.entries.map(one => one.weight)).toEqual([0.25])
    expect(built.of(GRADE)).toBe(0)
    built.off()
  })

  it('builds only the material added, and frees the one taken away', async () => {
    holding(async () => POST)
    const { world, blendables } = image()
    const post = createPost(testEngine, world, assets)
    post.apply({ materials: [{ path: GRADE, weight: 1 }] })
    await expect.poll(() => blendables.size).toBe(1)
    const [grade] = blendables.entries
    const built = counting()

    post.apply({ materials: [{ path: GLOW, weight: 1 }] })
    await expect.poll(() => blendables.size).toBe(1)
    await settle()

    expect(built.of(GLOW)).toBe(1)
    expect(built.of(GRADE)).toBe(0)
    expect(blendables.entries[0]?.material).not.toBe(grade?.material)
    built.off()
  })

  it('frees the builds it lets go, one landing after it went too', async () => {
    let open = () => {}
    const gate = new Promise<void>(resolve => (open = resolve))
    holding(async () => {
      await gate
      return POST
    })
    const proto: Material = Object.getPrototypeOf(testEngine.material.postProcess({}))
    const dispose = vi.spyOn(proto, 'dispose')
    const { world, blendables } = image()
    const post = createPost(testEngine, world, assets)

    post.apply({ materials: [{ path: GRADE, weight: 1 }] })
    // The build under way, its file being read.
    await settle()
    post.apply({})
    open()
    await settle()

    expect(blendables.size).toBe(0)
    expect(dispose).toHaveBeenCalledTimes(1)
    dispose.mockRestore()
  })
})

describe('the fields a post writes on a pass', () => {
  it('puts a field back as it was once a post leaves it, and says what the pass refuses', () => {
    const { world } = image()
    const glow = testEngine.effect.bloom()
    world.effects.add(glow)
    const before = glow.intensity
    const post = createPost(testEngine, world)

    expect(post.apply({ bloom: { intensity: before + 1 } })).toEqual([])
    expect(glow.intensity).toBe(before + 1)
    post.apply({})
    expect(glow.intensity).toBe(before)
    expect(post.apply({ bloom: { intensity: -1 } })).toEqual([
      expect.stringMatching(/^bloom\.intensity: /),
    ])
    expect(glow.intensity).toBe(before)
  })

  it('sets the world’s own motion blur, and gives it back', () => {
    const { world } = image()
    const blur = testEngine.effect.motionBlur()
    world.effects.add(blur)
    const { amount } = blur
    const post = createPost(testEngine, world)

    expect(post.apply({ motionBlur: { amount: 0.5, cameraMotion: false } })).toEqual([])
    expect([blur.amount, blur.cameraMotion]).toEqual([0.5, false])
    expect(post.apply({ motionBlur: { amount: 3 } })).toEqual([
      expect.stringMatching(/^motionBlur\.amount: /),
    ])
    expect([blur.amount, blur.cameraMotion]).toEqual([amount, true])
    post.apply({ motionBlur: { max: 1 } })
    post.undo()
    expect(blur.max).toBe(5)
  })

  // A structured setting goes through its member both ways: what it held comes back whole.
  it('puts a structured setting back as it was once a post leaves it', () => {
    const { world } = image()
    const glow = testEngine.effect.bloom()
    world.effects.add(glow)
    const before = glow.convolution.intensity
    const post = createPost(testEngine, world)

    expect(post.apply({ bloom: { convolution: { intensity: before + 1 } } })).toEqual([])
    expect(glow.convolution.intensity).toBe(before + 1)
    post.apply({})
    expect(glow.convolution.intensity).toBe(before)
  })

  // A field of it the post never wrote — one a script changed meanwhile — stays as it is.
  it('gives back only the fields of a structured setting the post wrote', () => {
    const { world } = image()
    const glow = testEngine.effect.bloom()
    world.effects.add(glow)
    const before = glow.convolution.intensity
    const post = createPost(testEngine, world)

    post.apply({ bloom: { convolution: { intensity: before + 1 } } })
    glow.convolution = { size: glow.convolution.size / 2 }
    const scripted = glow.convolution.size
    post.apply({})
    expect(glow.convolution).toMatchObject({ intensity: before, size: scripted })
  })
})

describe('a bloom made by a convolution', () => {
  const STAR = 'Images/Star.hdr'
  const glowing = () => {
    const { world } = image()
    const glow = testEngine.effect.bloom()
    world.effects.add(glow)
    const said: string[] = []
    const post = createPost(testEngine, world, assets, (path, reading) => {
      said.push(`${path} ${reading}`)
    })
    return { glow, said, post }
  }

  // The engine refuses the method without its kernel: it waits for the picture, no refusal said.
  it('starts once its kernel is read, its settings with it', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, post } = glowing()
    const bloom = { method: 'convolution', convolution: { size: 0.5 } }

    expect(post.apply({ bloom, bloomKernel: STAR })).toEqual([])
    expect(glow.method).toBe('gaussian')
    await expect.poll(() => glow.method).toBe('convolution')
    expect(glow.convolution).toMatchObject({ size: 0.5, kernel: { width: 8, height: 8 } })
    expect(glow.convolution.kernel?.pixels[0]).toBeCloseTo(2, 1)
  })

  it('keeps the kernel read while a slider moves, and gives the pass back as it was', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, post } = glowing()
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })
    await expect.poll(() => glow.method).toBe('convolution')
    const read = glow.convolution.kernel

    post.apply({ bloom: { method: 'convolution', intensity: 2 }, bloomKernel: STAR })
    expect(glow.convolution.kernel).toBe(read)
    expect(glow.method).toBe('convolution')
    post.undo()
    expect(glow.method).toBe('gaussian')
    expect(glow.convolution.kernel).toBeUndefined()
  })

  it('reads a picture written again, and lands none the scene no longer names', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, post } = glowing()
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })
    await expect.poll(() => glow.method).toBe('convolution')

    serving({ [STAR]: pictureOf(4, 2) })
    post.pictureChanged(STAR)
    await expect.poll(() => glow.convolution.kernel?.width).toBe(4)
    post.pictureChanged(STAR)
    post.apply({})
    await settle()
    expect(glow.convolution.kernel).toBeUndefined()
  })

  it('says once that the convolution names no kernel, not at each step of a slider', () => {
    const { glow, post } = glowing()

    const bare = (gaussianIntensity: number) =>
      post.apply({ bloom: { method: 'convolution', gaussianIntensity } })
    const said = [expect.stringMatching(/^bloom\.method: .*bloomKernel/)]
    expect(bare(1)).toEqual(said)
    expect(bare(2)).toEqual([])
    expect(glow.method).toBe('gaussian')
    expect(glow.gaussianIntensity).toBe(2)
    // Cured, then without its kernel again: said again.
    expect(post.apply({ bloom: { method: 'gaussian' } })).toEqual([])
    expect(bare(2)).toEqual(said)
  })

  it('says the kernel cannot be read, once, the Gaussian blurs left to draw', async () => {
    serving({})
    const { glow, said, post } = glowing()
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })
    await expect.poll(() => said).toEqual([`${STAR} reading`, `${STAR} failed`])

    expect(post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })).toEqual([])
    await settle()
    expect(said).toHaveLength(2)
    expect(glow.method).toBe('gaussian')
  })

  it('lands the kernel alone: what a script set while it was read stays', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, post } = glowing()
    post.apply({ bloom: { method: 'convolution', intensity: 2 }, bloomKernel: STAR })
    glow.intensity = 5
    await expect.poll(() => glow.method).toBe('convolution')

    expect(glow.intensity).toBe(5)
    post.undo()
    expect(glow.method).toBe('gaussian')
  })

  it('draws with the picture it had while that one is read again', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, post } = glowing()
    const scene = { bloom: { method: 'convolution' }, bloomKernel: STAR }
    post.apply(scene)
    await expect.poll(() => glow.method).toBe('convolution')
    const read = glow.convolution.kernel

    serving({ [STAR]: pictureOf(4, 2) })
    post.pictureChanged(STAR)
    // A slider moved meanwhile writes the bloom again.
    post.apply(scene)
    expect(glow.method).toBe('convolution')
    expect(glow.convolution.kernel).toBe(read)
    await expect.poll(() => glow.convolution.kernel?.width).toBe(4)
  })

  it('goes back to the Gaussian blurs where the picture written again cannot be read', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, said, post } = glowing()
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })
    await expect.poll(() => glow.method).toBe('convolution')

    serving({})
    post.pictureChanged(STAR)
    await expect.poll(() => said.at(-1)).toBe(`${STAR} failed`)
    expect(glow.method).toBe('gaussian')
    expect(glow.convolution.kernel).toBeUndefined()

    serving({ [STAR]: pictureOf(4, 2) })
    post.pictureChanged(STAR)
    await expect.poll(() => glow.method).toBe('convolution')
  })

  it('says nothing of a picture that failed once another was named', async () => {
    const OTHER = 'Images/Other.hdr'
    serving({ [OTHER]: pictureOf(8, 2) })
    const { said, post } = glowing()
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: STAR })
    post.apply({ bloom: { method: 'convolution' }, bloomKernel: OTHER })
    await expect.poll(() => said).toContain(`${OTHER} read`)
    await settle()
    expect(said).not.toContain(`${STAR} failed`)
  })

  it('reads no picture for the Gaussian blurs', async () => {
    serving({ [STAR]: pictureOf(8, 2) })
    const { glow, said, post } = glowing()
    post.apply({ bloom: { intensity: 2 }, bloomKernel: STAR })
    await settle()
    expect(said).toEqual([])
    expect(glow.convolution.kernel).toBeUndefined()
  })
})
