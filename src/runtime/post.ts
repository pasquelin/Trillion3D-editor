import type { Post } from '@game'
import type { Bloom, FilmCamera, DepthOfField, EffectPass, MotionBlur, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { PostSettings } from '@/model/level'
import { messageOf, writeOrNote } from '@shared/guards'
import { readBloomKernel, type BloomKernel, type HearKernel } from './bloomKernel'
import type { AssetSource } from './build'
import { wearBlendable, type WornBlendable } from './materialFiles'
import { warnRefused, writePassFields } from './objectFields'

/**
 * A level's `settings.post` on a world — its exposure, display curve, vignette and sharpening,
 * the world's bloom pass's options and its kernel's picture, its motion blur pass's, a depth of
 * field pass, and the post-process material files joined to the image (with an asset source to read
 * them) — in the game AND in the editor's viewport, so what is seen while editing is what is
 * played. Written again on each change, over the world as it was before any: what an earlier post
 * set and the new one does not goes back. A material file the new post still names is kept as it is
 * joined, built once (a slider moved elsewhere neither compiles it again nor takes it out of the
 * image while it would).
 *
 * The depth of field pass has one owner, this post: the film camera on air that focuses is handed
 * it (`focusBy`, `cameraFocus.ts`), and its lens takes the pass over the level's — the engine
 * draws one pass per world, which its film camera drives (`FilmCamera.depthOfField`), and a
 * camera's own post-process takes no depth of field (`docs/fr/ecarts-moteur.md`) —; once it is
 * taken back, the pass is the level's again, as if the camera had never been there.
 */
type LivePost = {
  /** Writes `post`; returns the fields the engine refused, with its reasons. */
  apply(post: PostSettings | undefined): string[]
  /**
   * The film camera on air whose lens drives the pass, null for none: the one before is taken it
   * and what it wrote given back, the level's pass left as it stands. A pass is made for a camera
   * that focuses over a level that has none, and taken away with it.
   */
  focusBy(camera: FilmCamera | null): void
  /** The picture at `path` was written: the bloom's kernel read from it is read again. */
  pictureChanged(path: string): void
  /** The scripts' `game.post`. */
  readonly handle: Post
  /** The world back as it was, the depth of field pass and the material files taken away. */
  undo(): void
}

const isBloom = (pass: EffectPass): pass is Bloom => pass.kind === 'bloom'

const isMotionBlur = (pass: EffectPass): pass is MotionBlur => pass.kind === 'motionBlur'

/** A bloom kernel's picture by its project path, `image` null until it is read, or where it cannot
 *  be. Written again, it keeps the image it had until the new one is in. */
type KernelPicture = { path: string; image: BloomKernel | null }

/** Why the bloom's convolution does not draw, where the post names no kernel. */
const KERNELLESS =
  'method: a convolution needs the picture post.bloomKernel names, the Gaussian blurs draw without it'

/** The pass's fields a film camera writes over the level's as it is handed it: its focus, its
 *  lens and its film (`FilmCamera.depthOfField`). */
const HANDED = [
  'focusDistance',
  'aperture',
  'minAperture',
  'bladeCount',
  'sensorWidth',
  'squeezeFactor',
  'aspectRatioScalar',
]

/**
 * Gives a pass back the values a post took from it; one refused — the pass changed meanwhile, by a
 * script — is said once, no caller left to hear it.
 */
function giveBack(pass: EffectPass, who: string, rest: Record<string, unknown>): void {
  warnRefused(pass, who, writePassFields(pass, rest).refused)
}

/** `onKernel` hears each reading of the bloom's kernel: a picture that cannot be read is its to say. */
export function createPost(
  engine: Engine,
  world: World,
  assets?: AssetSource,
  onKernel?: HearKernel,
): LivePost {
  /** The post-process material files joined to the image, in the post's order. */
  let blended: { path: string; worn: WornBlendable }[] = []
  const rest = {
    exposure: world.exposure,
    toneMapping: world.toneMapping,
    vignette: world.vignette,
    sharpness: world.sharpness,
  }
  const bloom = () => world.effects.passes.find(isBloom) ?? null
  /** The bloom fields a post wrote, each with the value it had before. */
  let bloomRest: Record<string, unknown> = {}
  /** The same for the world's motion blur. */
  let blurRest: Record<string, unknown> = {}
  /** The level's bloom as its post names it. */
  let levelBloom: Record<string, unknown> | undefined
  /** The kernel's picture the post's convolution draws with; null without one, or without it. */
  let kernel: KernelPicture | null = null
  /** The kernel this post put on the pass: a script's own is left as it is. */
  let kernelWorn: BloomKernel | null = null
  /** Whether the level's convolution waits for its kernel, the Gaussian blurs drawing until then. */
  let methodWaits = false
  /** Whether the level's convolution names no kernel: said as it starts to, not at each write. */
  let kernelless = false
  let lens: DepthOfField | null = null
  /** The same for the depth of field pass, kept from one post to the next: a new pass on every
   *  step of a slider would pop the blur out while it is made. */
  let lensRest: Record<string, unknown> = {}
  /** The level's depth of field as its post names it. */
  let levelLens: Record<string, unknown> | undefined
  /** The film camera asked to drive the pass and its method as it was asked, the one that does,
   *  and what the pass held of the fields it writes before it did. */
  let asked: FilmCamera | null = null
  let askedMethod = ''
  let handed: FilmCamera | null = null
  let handedRest: Record<string, unknown> = {}

  const wearKernel = (glow: Bloom, image: BloomKernel | null) => {
    kernelWorn = image
    writeOrNote(() => (glow.convolution = { kernel: image }), 'kernel', [])
  }

  /** The bloom's fields and its kernel given back, as the pass was before the level's bloom. */
  const takeBackBloom = () => {
    const glow = bloom()
    if (glow) {
      giveBack(glow, 'post.bloom', bloomRest)
      // After the method: the engine keeps the kernel a convolution draws with.
      if (kernelWorn && glow.convolution.kernel === kernelWorn) wearKernel(glow, null)
    }
    bloomRest = {}
  }

  /** The bloom as the level says, over the pass as it was before it. Returns what it refused. */
  const writeBloom = (): string[] => {
    takeBackBloom()
    methodWaits = false
    const known = kernelless
    kernelless = false
    const glow = bloom()
    if (!glow || !levelBloom) return []
    if (kernel?.image) wearKernel(glow, kernel.image)
    // The engine refuses a convolution without a kernel: it is asked for only once there is one.
    const { method, ...others } = levelBloom
    methodWaits = method === 'convolution' && !glow.convolution.kernel
    const wrote = writePassFields(glow, methodWaits ? others : levelBloom)
    bloomRest = wrote.before
    kernelless = methodWaits && !kernel
    if (kernelless && !known) wrote.refused.push(KERNELLESS)
    return wrote.refused.map(reason => `bloom.${reason}`)
  }

  /**
   * The kernel read put on the bloom, and the method that waited for it: nothing else, a script may
   * have set the rest since. A kernel of the script's own stays.
   */
  const landKernel = (image: BloomKernel) => {
    const glow = bloom()
    const worn = glow?.convolution.kernel
    if (!glow || (worn && worn !== kernelWorn)) return
    wearKernel(glow, image)
    if (!methodWaits) return
    methodWaits = false
    const wrote = writePassFields(glow, { method: 'convolution' })
    bloomRest = { ...wrote.before, ...bloomRest }
    warnRefused(glow, 'post.bloom', wrote.refused)
  }

  /** The kernel taken off the bloom, its picture not readable any more: the Gaussian blurs draw. */
  const dropKernel = () => {
    const glow = bloom()
    if (!glow || !kernelWorn || glow.convolution.kernel !== kernelWorn) return
    methodWaits = glow.method === 'convolution'
    // Before the kernel: the engine keeps the one a convolution draws with.
    if (methodWaits) glow.method = 'gaussian'
    wearKernel(glow, null)
  }

  /** Reads the kernel's picture at `path`, drawn with once it lands; `held`, the image it had, is
   *  drawn with until then. */
  const readKernel = (path: string, from: AssetSource, held: BloomKernel | null = null) => {
    const reading: KernelPicture = { path, image: held }
    kernel = reading
    if (!held) onKernel?.(path, 'reading')
    readBloomKernel(path, from).then(
      image => {
        // Another picture, or none, was named since: here, and where the reading fails.
        if (kernel !== reading) return
        reading.image = image
        landKernel(image)
        onKernel?.(path, 'read')
      },
      (error: unknown) => {
        if (kernel !== reading) return
        reading.image = null
        dropKernel()
        onKernel?.(path, 'failed', messageOf(error))
      },
    )
  }

  /** The motion blur as `options` say, over the pass as it was before the level's. Returns what it
   *  refused. */
  const writeMotionBlur = (options: Record<string, unknown> = {}): string[] => {
    const blur = world.effects.passes.find(isMotionBlur)
    if (blur) giveBack(blur, 'post.motionBlur', blurRest)
    const wrote = blur && writePassFields(blur, options)
    blurRest = wrote?.before ?? {}
    return wrote?.refused.map(reason => `motionBlur.${reason}`) ?? []
  }

  const reset = () => {
    world.exposure = rest.exposure
    world.toneMapping = rest.toneMapping
    world.vignette = rest.vignette
    world.sharpness = rest.sharpness
  }

  /** The pass taken from the camera that drives it, what it wrote given back. */
  const takeBack = () => {
    if (!handed) return
    handed.depthOfField = null
    if (lens) giveBack(lens, 'camera focus', handedRest)
    handed = null
    handedRest = {}
  }

  /**
   * The pass the level or the camera asked needs, made or taken away: none while neither says
   * anything — a camera whose focus is off (`disable`) turns off only a pass the level has.
   */
  const needLens = (): DepthOfField | null => {
    if (!levelLens && asked?.focusMethod !== 'manual') {
      if (lens) world.effects.remove(lens)
      lens = null
    } else if (!lens) {
      lens = engine.effect.depthOfField()
      world.effects.add(lens)
    }
    return lens
  }

  /** The pass handed to the camera asked, what it holds of the fields the camera writes kept to
   *  give back — the level's, or a script's written since. */
  const hand = (pass: DepthOfField | null) => {
    if (!pass || !asked) return
    handedRest = Object.fromEntries(HANDED.map(field => [field, Reflect.get(pass, field)]))
    asked.depthOfField = pass
    handed = asked
  }

  /**
   * The pass as the level says, over the pass as it was before it — what the last write set goes
   * back first —, then handed to the camera asked. Returns what it refused.
   */
  const writeLens = (): string[] => {
    takeBack()
    if (lens) giveBack(lens, 'post.depthOfField', lensRest)
    const pass = needLens()
    const wrote = pass && levelLens ? writePassFields(pass, levelLens) : null
    lensRest = wrote?.before ?? {}
    hand(pass)
    return wrote?.refused.map(reason => `depthOfField.${reason}`) ?? []
  }

  /** The files joined to the image as `wanted` lists them: only one not joined yet builds. */
  const blend = (wanted: NonNullable<PostSettings['materials']>) => {
    const held = [...blended]
    blended = !assets
      ? []
      : wanted.map(({ path, weight }) => {
          const at = held.findIndex(one => one.path === path)
          const [kept] = at < 0 ? [] : held.splice(at, 1)
          if (!kept)
            return {
              path,
              worn: wearBlendable(engine, world.effects.blendables, path, weight, assets, world),
            }
          kept.worn.weigh(weight)
          return kept
        })
    for (const gone of held) gone.worn.release()
  }

  return {
    apply(post) {
      reset()
      const refused: string[] = []
      const set = (name: string, write: () => void) => writeOrNote(write, name, refused)
      const { exposure, toneMapping, vignette, sharpness, depthOfField } = post ?? {}
      if (exposure !== undefined) set('exposure', () => (world.exposure = exposure))
      if (toneMapping !== undefined) set('toneMapping', () => (world.toneMapping = toneMapping))
      if (vignette !== undefined) set('vignette', () => (world.vignette = vignette))
      if (sharpness !== undefined) set('sharpness', () => (world.sharpness = sharpness))
      levelBloom = post?.bloom
      // Read for a convolution alone: the Gaussian blurs draw with none.
      const picture = levelBloom?.method === 'convolution' ? post?.bloomKernel : undefined
      if (!picture) kernel = null
      else if (assets && kernel?.path !== picture) readKernel(picture, assets)
      refused.push(...writeBloom())
      refused.push(...writeMotionBlur(post?.motionBlur))
      levelLens = depthOfField
      refused.push(...writeLens())
      blend(post?.materials ?? [])
      return refused
    },
    focusBy(camera) {
      // Its method changed on air (a sequence's track) asks for a pass, or none, all the same.
      const method = camera?.focusMethod ?? ''
      if (camera === asked && method === askedMethod) return
      asked = camera
      askedMethod = method
      // The level's pass left as it stands, what a script wrote in it since included: only the
      // camera's writes are given back.
      takeBack()
      hand(needLens())
    },
    pictureChanged(path) {
      if (assets && kernel?.path === path) readKernel(path, assets, kernel.image)
    },
    handle: {
      get exposure() {
        return world.exposure
      },
      set exposure(value) {
        world.exposure = value
      },
      get vignette() {
        return world.vignette
      },
      set vignette(value) {
        world.vignette = value
      },
      get sharpness() {
        return world.sharpness
      },
      set sharpness(value) {
        world.sharpness = value
      },
      get bloom() {
        return bloom()
      },
      // A pass made for a camera alone, over a level without one, is no script's.
      get depthOfField() {
        return levelLens ? lens : null
      },
    },
    undo() {
      kernel = null
      levelBloom = undefined
      reset()
      writeBloom()
      writeMotionBlur()
      levelLens = undefined
      asked = null
      askedMethod = ''
      writeLens()
      blend([])
    },
  }
}
