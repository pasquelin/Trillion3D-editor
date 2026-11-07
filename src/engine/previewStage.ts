import type { Mesh, Object3D, World } from 'trillion3d'
import type { ParticleSystem } from '@/model/particleSystem'
import { framingOf, planSystem } from '@/runtime/particles/plan'
import type { Engine } from './loadEngine'
import { poseTriple } from './poseTriple'
import { AXIS_COLOR } from './viewAids'

/**
 * The stage a preview tab shows its subject on — a particle system, a character, a material: a
 * world of its own on the tab's canvas, orbited by the pointer, over a plain ground, lit by a sun
 * and the sky's fill, with a floor grid where the subject stands on a floor. The tabs differ in
 * the grid, the shadows and the strength of the fill, nothing else.
 */

/** The ground behind a preview's subject: the viewport's empty-scene grey, a little darker. */
const BACKGROUND = '#202226'
const GRID = '#3a3d43'
/** The floor a subject stands on and an effect falls to. */
const PREVIEW_FLOOR = '#2a2c31'

/**
 * The floor, `side` metres wide, a hair under the origin: something to stand on and to fade
 * before (a particle's softness), and what makes a world draw at all — a scene with no mesh opens
 * no session (`ecarts-moteur.md`).
 */
export function previewFloor(engine: Engine, side: number): Mesh {
  const floor = engine.object.mesh(
    engine.geometry.plane(side, side),
    engine.material.meshStandard({ color: PREVIEW_FLOOR, roughness: 1, metalness: 0 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.001
  return floor
}

type Triple = [number, number, number]

/**
 * How a particle system is framed, in its preview tab and on its thumbnail alike: its anchor
 * `lift` metres up, and higher by what falls (rain), so it lands on the floor rather than
 * through it; the camera stands back by the effect's reach, 40 m at most.
 */
export function particleFraming(
  system: ParticleSystem,
  lift: number,
): { anchorY: number; reach: number; target: Triple; camera: Triple } {
  const framing = framingOf(planSystem(system))
  const reach = Math.min(40, framing.reach)
  const anchorY = lift + Math.max(0, -2 * framing.rise)
  const target: Triple = [0, Math.max(0.2, anchorY + framing.rise), 0]
  return { anchorY, reach, target, camera: [reach * 0.95, target[1] + reach * 0.42, reach * 1.45] }
}

type PreviewStageOptions = {
  /**
   * A grid this many metres each way from the origin, on a floor, the axes drawn in colour or as
   * lines of the grid; none for a subject seen alone.
   */
  grid?: { half: number; axes: boolean }
  /** The ground behind the subject. */
  background?: string
  /** Where the sun stands, and whether it casts shadows. */
  sun: { at: [number, number, number]; shadows: boolean }
  /** The sky's fill: the hemisphere light's intensity. */
  fill: number
  /** A held exposure; the eye's own adaptation when unsaid. */
  exposure?: number
}

/** A model alone on a floor: a character's tab and a model's look the same. */
export const MODEL_STAGE: PreviewStageOptions = {
  grid: { half: 3, axes: false },
  sun: { at: [3, 6, 4], shadows: true },
  fill: 0.8,
  exposure: 1,
}

type PreviewStage = {
  world: World
  /** The sun and the fill, together: a preview lit by the sky instead takes them out. */
  lights: Object3D
  /**
   * Runs `step` on every frame drawn, and asks the next while it answers true and the canvas is
   * shown: a tab put behind asks no frame. Returns what stops it.
   */
  animate(step: (delta: number) => boolean): () => void
  /** Draws at the canvas's new size, and again where an animation stopped while it was behind. */
  resize(): void
  /** Puts the whole of `subject` back in view, turned a little to show its shape. */
  frame(subject: Object3D): void
}

/** The floor grid's lines: one a metre, the two through the origin left to the axes. */
function gridLines(half: number, axes: boolean): number[] {
  const lines: number[] = []
  for (let i = -half; i <= half; i++)
    if (i !== 0 || !axes) lines.push(i, 0, -half, i, 0, half, -half, 0, i, half, 0, i)
  return lines
}

export function createPreviewStage(
  engine: Engine,
  canvas: HTMLCanvasElement,
  options: PreviewStageOptions,
): PreviewStage {
  const world: World = engine.createWorld(canvas, { controls: 'orbit' })
  world.scene.sky = false
  world.scene.background = engine.math.color(options.background ?? BACKGROUND)
  if (options.exposure !== undefined) world.exposure = options.exposure
  const { grid } = options
  if (grid) {
    const { half } = grid
    world.guides.lines({ positions: gridLines(half, grid.axes), color: GRID, width: 1 })
    if (grid.axes) {
      world.guides.lines({ positions: [-half, 0, 0, half, 0, 0], color: AXIS_COLOR.x, width: 1.5 })
      world.guides.lines({ positions: [0, 0, -half, 0, 0, half], color: AXIS_COLOR.z, width: 1.5 })
    }
    world.scene.add(previewFloor(engine, half * 4))
  }
  const lights = engine.object.group()
  const sun = engine.light.directional({
    color: '#ffffff',
    intensity: 3,
    castShadow: options.sun.shadows,
  })
  sun.position.set(...options.sun.at)
  lights.add(sun)
  lights.add(
    engine.light.hemisphere({
      color: '#dfe8ff',
      intensity: options.fill,
      castShadow: false,
      groundColor: '#3a3226',
    }),
  )
  world.scene.add(lights)

  return {
    world,
    lights,
    frame(subject) {
      const box = engine.math.box3().setFromObject(subject)
      if (box.isEmpty()) return
      const pose = engine.pose.fromBounds(box, { direction: engine.math.vector3(0.6, 0.25, 1) })
      const [x, y, z] = poseTriple(pose.position)
      const target = poseTriple(pose.target)
      world.camera.position.set(x, y, z)
      world.controls.target?.set(...target)
      world.camera.lookAt(...target)
      world.invalidate()
    },
    animate(step) {
      return world.onFrame(frame => {
        if (step(frame.delta) && canvas.isConnected) world.invalidate()
      })
    },
    resize() {
      // A canvas behind another tab measures nothing: the world keeps the size it last drew at.
      if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return
      world.resize()
      world.invalidate()
    },
  }
}
