import type { Post } from '@game'
import type { Bloom, DepthOfField, EffectPass, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { PostSettings } from '@/model/level'
import { writeOrNote } from '@shared/guards'
import type { AssetSource } from './build'
import { wearBlendable, type WornBlendable } from './materialFiles'
import { warnRefused, writePassFields } from './objectFields'

/**
 * A level's `settings.post` on a world — its exposure, display curve, vignette and sharpening,
 * the world's bloom pass's options, a depth of field pass, and the post-process material files
 * joined to the image (with an asset source to read them) — in the game AND in the editor's
 * viewport, so what is seen while editing is what is played. Written again on each change, over
 * the world as it was before any: what an earlier post set and the new one does not goes back. A
 * material file the new post still names is kept as it is joined, built once (a slider moved
 * elsewhere neither compiles it again nor takes it out of the image while it would).
 */
type LivePost = {
  /** Writes `post`; returns the fields the engine refused, with its reasons. */
  apply(post: PostSettings | undefined): string[]
  /** The scripts' `game.post`. */
  readonly handle: Post
  /** The world back as it was, the depth of field pass and the material files taken away. */
  undo(): void
}

const isBloom = (pass: EffectPass): pass is Bloom => pass.kind === 'bloom'

/**
 * Gives a pass back the values a post took from it; one refused — the pass changed meanwhile, by a
 * script — is said once, no caller left to hear it.
 */
function giveBack(pass: EffectPass, who: string, rest: Record<string, unknown>): void {
  warnRefused(pass, who, writePassFields(pass, rest).refused)
}

export function createPost(engine: Engine, world: World, assets?: AssetSource): LivePost {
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
  let lens: DepthOfField | null = null
  /** The same for the depth of field pass, kept from one post to the next: a new pass on every
   *  step of a slider would pop the blur out while it is made. */
  let lensRest: Record<string, unknown> = {}

  const reset = () => {
    world.exposure = rest.exposure
    world.toneMapping = rest.toneMapping
    world.vignette = rest.vignette
    world.sharpness = rest.sharpness
    const glow = bloom()
    if (glow) giveBack(glow, 'post.bloom', bloomRest)
    bloomRest = {}
    if (lens) giveBack(lens, 'post.depthOfField', lensRest)
    lensRest = {}
  }

  const dropLens = () => {
    if (lens) world.effects.remove(lens)
    lens = null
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
              worn: wearBlendable(engine, world.effects.blendables, path, weight, assets),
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
      const glow = bloom()
      if (glow && post?.bloom) {
        const wrote = writePassFields(glow, post.bloom)
        bloomRest = wrote.before
        refused.push(...wrote.refused.map(reason => `bloom.${reason}`))
      }
      if (depthOfField) {
        if (!lens) {
          lens = engine.effect.depthOfField()
          world.effects.add(lens)
        }
        const wrote = writePassFields(lens, depthOfField)
        lensRest = wrote.before
        refused.push(...wrote.refused.map(reason => `depthOfField.${reason}`))
      } else dropLens()
      blend(post?.materials ?? [])
      return refused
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
      get depthOfField() {
        return lens
      },
    },
    undo() {
      reset()
      dropLens()
      blend([])
    },
  }
}
