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
 *
 * The depth of field pass has one owner, this post: the camera on air lays its focus over the
 * level's (`lens`, `cameraFocus.ts`) — the engine draws one pass per world, and a camera's own
 * post-process takes no depth of field (`docs/fr/ecarts-moteur.md`) —, and once it gives its
 * focus back the pass is the level's again, as if the camera had never been there.
 */
type LivePost = {
  /** Writes `post`; returns the fields the engine refused, with its reasons. */
  apply(post: PostSettings | undefined): string[]
  /**
   * The depth of field fields the camera on air sets over the level's, by the pass's names; null
   * gives the level's back. A pass is made for a camera that focuses over a level that has none,
   * and taken away with its focus.
   */
  lens(fields: Readonly<Record<LensField, number>> | null): void
  /** One of the camera's fields written again — a tracked focus moves at every frame —, the
   *  rest left as it is; nothing while no camera sets its focus. */
  tune(field: 'focusDistance' | 'sensorWidth', value: number): void
  /** The scripts' `game.post`. */
  readonly handle: Post
  /** The world back as it was, the depth of field pass and the material files taken away. */
  undo(): void
}

const isBloom = (pass: EffectPass): pass is Bloom => pass.kind === 'bloom'

/** The depth of field fields a camera's focus sets: its distance, its lens and its sensor. */
export type LensField =
  | 'focusDistance'
  | 'aperture'
  | 'bladeCount'
  | 'sensorWidth'
  | 'squeezeFactor'
  | 'aspectRatioScalar'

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
  /** The level's depth of field as its post names it, and the camera's fields laid over it. */
  let levelLens: Record<string, unknown> | undefined
  let cameraLens: Record<LensField, number> | null = null

  const reset = () => {
    world.exposure = rest.exposure
    world.toneMapping = rest.toneMapping
    world.vignette = rest.vignette
    world.sharpness = rest.sharpness
    const glow = bloom()
    if (glow) giveBack(glow, 'post.bloom', bloomRest)
    bloomRest = {}
  }

  /**
   * The pass as the level and the camera on air say, over the pass as it was before either: what
   * the last write set goes back first. None while neither says anything. Returns what it refused.
   */
  const writeLens = (): string[] => {
    if (lens) giveBack(lens, 'post.depthOfField', lensRest)
    lensRest = {}
    if (!levelLens && !cameraLens) {
      if (lens) world.effects.remove(lens)
      lens = null
      return []
    }
    if (!lens) {
      lens = engine.effect.depthOfField()
      world.effects.add(lens)
    }
    const wrote = writePassFields(lens, { ...levelLens, ...cameraLens })
    lensRest = wrote.before
    return wrote.refused.map(reason => `depthOfField.${reason}`)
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
      levelLens = depthOfField
      refused.push(...writeLens())
      blend(post?.materials ?? [])
      return refused
    },
    lens(fields) {
      cameraLens = fields && { ...fields }
      const refused = writeLens()
      // Said once, as a script's change of the pass is (`giveBack`): no caller left to hear it.
      if (lens) warnRefused(lens, 'camera focus', refused)
    },
    tune(field, value) {
      if (!lens || !cameraLens || cameraLens[field] === value) return
      cameraLens[field] = value
      try {
        lens[field] = value
      } catch {
        // Refused by its rule (a sensor narrower than the pass takes): it keeps the last it took.
      }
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
      levelLens = undefined
      cameraLens = null
      writeLens()
      blend([])
    },
  }
}
