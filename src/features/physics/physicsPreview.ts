import type { LoadedModel, Ragdoll, RagdollAsset, RagdollGuides, RagdollPickKind } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createPreviewStage, groundFor, MODEL_LIGHT, previewFloor } from '@/engine/previewStage'
import type { AssetSource } from '@/runtime/build'
import { messageOf } from '@shared/guards'
import { modelLoaded, worldClosed } from '@/runtime/modelLoadHook'

/** A part picked in the view: its rank, and whether its capsule or its joint's cone. */
export type PhysicsPick = { part: number; kind: RagdollPickKind }

/** The floor a simulated body falls on, wide enough for a fall in any direction. */
const FLOOR_SIDE = 40

/**
 * A physics asset's tab, as the physics asset editor's viewport: its model standing on a floor,
 * its ragdoll's capsules and cones drawn over it and picked by a click, and the simulation run,
 * stepped image by image and reset to the animated pose.
 */
export function createPhysicsPreview(
  engine: Engine,
  canvas: HTMLCanvasElement,
  manifest: string,
  assets: AssetSource,
  events: { problem(text: string): void },
) {
  const stage = createPreviewStage(engine, canvas, {
    ...MODEL_LIGHT,
    grid: groundFor(0),
    followsStats: true,
  })
  const { world } = stage
  const floor = previewFloor(engine, FLOOR_SIDE)
  floor.physics = { type: 'static' }
  world.scene.add(floor)

  let model: LoadedModel | null = null
  let ragdoll: Ragdoll | null = null
  let guides: RagdollGuides | null = null
  /** The asset asked for before the ragdoll was made: it is made of it. */
  let wanted: RagdollAsset | null = null
  /** The part under the pointer, drawn lit: a move over the same one redraws nothing. */
  let hovered: PhysicsPick | null = null
  /** The part picked, drawn once the guides stand when it was picked before them. */
  let selected: PhysicsPick | null = null
  let disposed = false
  const stopGuides = world.onFrame(() => guides?.update())

  const ready = (async () => {
    const loaded = await world.scene.load(await assets.url(manifest))
    if (disposed) return loaded.destroy()
    world.scene.add(loaded)
    // An image of the model painted live shows on this copy too.
    modelLoaded(manifest, loaded, world.scene)
    stage.stand(loaded)
    stage.frame(loaded)
    model = loaded
    const made = await loaded.ragdoll(wanted ?? undefined)
    if (disposed) return made.dispose()
    ragdoll = made
    guides = engine.helper.ragdoll(made)
    guides.select(selected)
    world.scene.add(guides)
    world.invalidate()
  })().catch((error: unknown) => events.problem(messageOf(error)))

  return {
    ready,
    resize: () => stage.resize(),
    /** The camera back on the whole model. */
    frame() {
      if (model) stage.frame(model)
    },
    /** The asset's parts drawn and simulated in place of the ones before; refused, kept as they were. */
    setAsset(asset: RagdollAsset) {
      wanted = asset
      if (!ragdoll) return
      try {
        ragdoll.setAsset(asset)
      } catch (error) {
        events.problem(messageOf(error))
      }
      world.invalidate()
    },
    /** The asset's problems, its bones checked against the model's skeleton; none to tell without
     *  the model, whose failure to load was already said. */
    check: async (asset: RagdollAsset) => (model ? engine.ragdoll.check(asset, model) : null),
    /** The part under `(x, y)` of the canvas, or none. */
    pickAt(x: number, y: number): PhysicsPick | null {
      const hit = guides?.pick(engine.canvasRay(world.camera, canvas, { x, y }))
      return hit ? { part: hit.part, kind: hit.kind } : null
    },
    select(pick: PhysicsPick | null) {
      selected = pick
      guides?.select(pick)
      world.invalidate()
    },
    hover(pick: PhysicsPick | null) {
      if (pick?.part === hovered?.part && pick?.kind === hovered?.kind) return
      hovered = pick
      guides?.hover(pick)
      world.invalidate()
    },
    /** Simulating: physics on and the body let go, as « Simulate »; off, back on its pose. */
    simulate(on: boolean) {
      if (!ragdoll) return
      world.physics.enabled = true
      world.physics.paused = !on
      ragdoll.mode = on ? 'limp' : 'animated'
      world.invalidate()
    },
    /** One image of the simulation, the world paused: the frame advance. */
    step() {
      if (!ragdoll) return
      world.physics.enabled = true
      if (ragdoll.mode === 'animated') ragdoll.mode = 'limp'
      world.physics.step(1)
      world.invalidate()
    },
    /** The bodies back on the animated pose at once, at rest, the simulation stopped. */
    reset() {
      if (!ragdoll) return
      world.physics.paused = true
      ragdoll.mode = 'animated'
      world.invalidate()
    },
    dispose() {
      disposed = true
      stopGuides()
      ragdoll?.dispose()
      // Destroyed: a picture painted live lets go of it, and its record of the picture.
      model?.destroy()
      stage.dispose()
      worldClosed(world.scene)
    },
  }
}
