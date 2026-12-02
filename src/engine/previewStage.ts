import type { Mesh, Object3D, World } from 'trillion3d'
import type { ParticleSystem } from '@/model/particleSystem'
import { framingOf, planSystem } from '@/runtime/particles/plan'
import { createEditStreaming } from './editStreaming'
import { EDITOR_WORLD } from './engineSettings'
import { followEngineStats, watchFrames } from './frameReadout'
import type { Engine } from './loadEngine'
import { followProjectModules } from './openProjectModules'
import { disposeWorld } from '@/runtime/worldGone'
import { pictureAspect } from './navigationMath'
import { poseTriple } from './poseTriple'
import { AXIS_COLOR } from './viewAids'
import { writeLog } from '@/stores/editor'
import { sayWorldFaults } from './worldFaults'

/**
 * The stage a preview tab shows its subject on — a particle system, a character, a material: a
 * world of its own on the tab's canvas, orbited by the pointer, over a plain ground, lit by a sun
 * and the sky's fill, with a floor grid where the subject stands on a floor. The tabs differ in
 * the grid, the shadows and the strength of the fill, nothing else.
 */

/** The ground behind a model looked at alone, in its tab or its preview: the viewport's empty-scene
 *  grey, a little darker. */
export const PREVIEW_BACKGROUND = '#202226'
const GRID = '#3a3d43'
/** The floor a subject stands on and an effect falls to. */
const PREVIEW_FLOOR = '#2a2c31'
/** How much wider than its grid a floor is. */
const FLOOR_PAST_GRID = 30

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
  // Under the grid by what still reads from as far as a floor this size is looked at.
  floor.position.y = -Math.max(0.001, side * 1e-5)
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

/** A grid this many metres each way from the origin, a line every `step` metres (one by default). */
type PreviewGround = { half: number; axes: boolean; step?: number }

/**
 * A grid sized to what stands on it: a line at the model's own order of size (a metre for a chest,
 * ten for a house, ten centimetres for a cup), reaching about as far again as the model is long.
 */
export function groundFor(longest: number): { half: number; axes: false; step: number } {
  const step = longest > 0 ? 10 ** Math.floor(Math.log10(longest)) : 1
  return { half: step * Math.max(3, Math.ceil(longest / step)), axes: false, step }
}

type PreviewStageOptions = {
  /** The grid, on a floor, its axes in colour or as lines of it; none for a subject seen alone. */
  grid?: PreviewGround
  /** The ground behind the subject. */
  background?: string
  /** Where the sun stands, and whether it casts shadows. */
  sun: { at: [number, number, number]; shadows: boolean }
  /** The sky's fill: the hemisphere light's intensity. */
  fill: number
  /** A held exposure; the eye's own adaptation when unsaid. */
  exposure?: number
  /** Answers the editor's statistics switch: a world that fills a tab, not a small preview. */
  followsStats?: boolean
  /**
   * The modules its studio lights the subject with, kept whatever the project says
   * (`followProjectModules`): a material's preview is lit by a sky of its own.
   */
  keeps?: readonly string[]
}

/** The light on a model alone: a character's tab and a model's look the same. */
export const MODEL_LIGHT: PreviewStageOptions = {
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
  /**
   * Stands `subject` on a floor its own size, centred over the origin: models are often centred
   * on themselves, half sunk.
   */
  stand(subject: Object3D): void
  /** The canvas moved to another parent: what stands beside it goes along. */
  rehome(): void
  /** Lets the world go, and what watches it. */
  dispose(): void
}

/** The floor grid's lines, the two through the origin left to the axes. */
function gridLines({ half, axes, step = 1 }: PreviewGround): number[] {
  const lines: number[] = []
  const cells = Math.round(half / step)
  for (let cell = -cells; cell <= cells; cell++) {
    const i = cell * step
    if (cell !== 0 || !axes) lines.push(i, 0, -half, i, 0, half, -half, 0, i, half, 0, i)
  }
  return lines
}

/**
 * The sun and the fill a model is looked at in, as one group — Blender's studio light: the
 * viewport's own, never the scene's lights.
 */
export function studioLights(
  engine: Engine,
  { sun: at, fill }: Pick<PreviewStageOptions, 'sun' | 'fill'>,
): Object3D {
  const lights = engine.object.group()
  const sun = engine.light.directional({ color: '#ffffff', intensity: 3, castShadow: at.shadows })
  sun.position.set(...at.at)
  lights.add(sun)
  lights.add(
    engine.light.hemisphere({
      color: '#dfe8ff',
      intensity: fill,
      castShadow: false,
      groundColor: '#3a3226',
    }),
  )
  return lights
}

export function createPreviewStage(
  engine: Engine,
  canvas: HTMLCanvasElement,
  options: PreviewStageOptions,
): PreviewStage {
  // The editor's world: orbited, with no engine loading indicator.
  const world: World = engine.createWorld(canvas, EDITOR_WORLD)
  // The open project's modules, before anything of the preview switches one on.
  const stopModules = followProjectModules(world, { keeps: options.keeps })
  // A preview shows its subject whole: a compiled model's cells past its loading range — a tower
  // framed from 400 m — still draw as the camera turns round it, or their stand-ins once it has
  // HLOD.
  createEditStreaming(world, { gameView: () => false })
  world.scene.sky = false
  world.scene.background = engine.math.color(options.background ?? PREVIEW_BACKGROUND)
  if (options.exposure !== undefined) world.exposure = options.exposure
  let takeGroundAway = (): void => {}
  const ground = (grid: PreviewGround): void => {
    takeGroundAway()
    const { half } = grid
    const lines = [world.guides.lines({ positions: gridLines(grid), color: GRID, width: 1 })]
    if (grid.axes) {
      lines.push(
        world.guides.lines({
          positions: [-half, 0, 0, half, 0, 0],
          color: AXIS_COLOR.x,
          width: 1.5,
        }),
        world.guides.lines({
          positions: [0, 0, -half, 0, 0, half],
          color: AXIS_COLOR.z,
          width: 1.5,
        }),
      )
    }
    // Well past the grid: its edge would otherwise cut a corner across the view.
    const floor = previewFloor(engine, half * FLOOR_PAST_GRID)
    world.scene.add(floor)
    takeGroundAway = () => {
      for (const line of lines) line.remove()
      world.scene.remove(floor)
    }
  }
  if (options.grid) ground(options.grid)
  const lights = studioLights(engine, options)
  world.scene.add(lights)

  const stopWatching = watchFrames(world, engine)
  // Its loading's faults in the Output Log: no engine indicator says them over the preview.
  const stopFaults = sayWorldFaults(world, 'The preview', text =>
    writeLog('error', 'viewport', text),
  )
  const stats = options.followsStats ? followEngineStats(world) : null

  return {
    world,
    rehome: () => stats?.rehome(),
    dispose() {
      stats?.stop()
      stopWatching()
      stopFaults()
      stopModules()
      disposeWorld(world)
    },
    lights,
    stand(subject) {
      const box = engine.math.box3().setFromObject(subject)
      if (box.isEmpty()) return
      subject.position.x -= (box.min.x + box.max.x) / 2
      subject.position.y -= box.min.y
      subject.position.z -= (box.min.z + box.max.z) / 2
      // `frame` measures from the group's matrix as it stands, which a moved position leaves old.
      subject.updateMatrixWorld(true)
      ground(
        groundFor(Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)),
      )
    },
    frame(subject) {
      const box = engine.math.box3().setFromObject(subject)
      if (box.isEmpty()) return
      // The picture's own shape: a tall, narrow tab fits by its width.
      const pose = engine.pose.fromBounds(box, {
        direction: engine.math.vector3(0.6, 0.25, 1),
        fov: world.camera.fov,
        aspect: pictureAspect(canvas),
      })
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
