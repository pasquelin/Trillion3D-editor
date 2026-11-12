import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createPreviewStage, particleFraming } from '@/engine/previewStage'
import type { ParticleSystem } from '@/model/particleSystem'
import {
  createEffectInstance,
  VIEWER_STEP,
  type EffectInstance,
} from '@/runtime/particles/effectInstance'
import { anchorOf } from '@/runtime/particles/effects'

/**
 * The world of a particle system's tab, its preview: the system alone at the
 * origin over a floor grid, on a dark ground so light that adds up reads, framed to what its
 * particles reach. Its own world, as a thumbnail's is: the level's viewport never waits for it.
 */

type ParticlePreviewWorld = {
  world: World
  instance: EffectInstance
  /** The system shown; the first one shown, or `restart`, starts it from nothing. */
  show(system: ParticleSystem): void
  /** Another system, from nothing and framed to what it reaches: the library's tiles. */
  present(system: ParticleSystem): void
  restart(): void
  resize(): void
  dispose(): void
}

export function createPreviewWorld(
  engine: Engine,
  canvas: HTMLCanvasElement,
  warn: (text: string) => void,
): ParticlePreviewWorld {
  const stage = createPreviewStage(engine, canvas, {
    grid: { half: 5, axes: true },
    sun: { at: [4, 8, 3], shadows: false },
    fill: 0.6,
    followsStats: true,
    // Fixed: the eye's adaptation would lift a dark, empty stage to grey and wash the effect out.
    exposure: 1,
  })
  const { world } = stage

  // A metre up, as a new effect actor stands: rain and smoke have the floor to fall to or leave.
  const anchor = engine.object.group()
  anchor.position.set(0, 1, 0)
  world.scene.add(anchor)
  const instance = createEffectInstance({
    sink: world.particles,
    anchor: anchorOf(anchor, world.scene),
    warn,
  })
  const stopFrames = stage.animate(delta => {
    instance.step(Math.min(delta, VIEWER_STEP))
    // Past its loops too: `finished` is read off the effect's clock, which only frames move, and
    // without them a played-once effect would never end nor play again.
    return instance.running || !instance.finished
  })

  let shown: ParticleSystem | null = null
  const frame = (system: ParticleSystem) => {
    const { anchorY, target, camera } = particleFraming(system, 1)
    anchor.position.set(0, anchorY, 0)
    world.camera.position.set(...camera)
    world.controls.target?.set(...target)
    world.camera.lookAt(...target)
    world.invalidate()
  }

  const present = (system: ParticleSystem) => {
    shown = system
    instance.setSystem(system)
    instance.activate(true)
    // Once the world is open: the camera it opens with is the page's, not a framing.
    void world.ready.then(() => frame(system))
    world.invalidate()
  }

  return {
    world,
    instance,
    show(system) {
      if (shown === null) return present(system)
      shown = system
      instance.update(system)
      world.invalidate()
    },
    present,
    restart() {
      if (shown) instance.setSystem(shown)
      instance.activate(true)
      world.invalidate()
    },
    resize: stage.resize,
    dispose() {
      stopFrames()
      instance.dispose()
      stage.dispose()
    },
  }
}
