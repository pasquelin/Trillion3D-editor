import type { Light, Mesh, Object3D } from 'trillion3d'
import type { MaterialDesc, Shape } from '@/model/level'
import type { MaterialDomain, PreviewShape } from '@/model/materialAsset'
import {
  unwearMaterialFile,
  wearBlendable,
  wearLightFunction,
  wearMaterialFile,
} from '@/runtime/materialFiles'
import { placesItsMaps, placeUvs, uvPlacement } from '@/runtime/uvTiling'
import { editorAssets } from '@/vfs/projectUrls'
import { freeAfterFrame } from '@/runtime/afterFrame'
import type { AssetSource } from '@/runtime/build'
import type { Engine } from './loadEngine'
import { createPreviewStage } from './previewStage'
import { THUMBNAIL_GROUND } from './thumbnailGround'

/**
 * The material editor's preview — ADS's `MaterialRenderer`: the material on a shape, in a small
 * world of its own, orbited by the pointer. It wears the file as a scene's mesh does
 * (`wearMaterialFile`), so it follows every edit the same way.
 *
 * A light function is not seen on a shape: it is what a light shines through. Its preview is a
 * spot light wearing it, over a floor and a wall. A post-process material is the image's: the
 * preview's own image goes through it, a plain shape in it. A volume fills the shape's box with
 * medium, in a fog that has a volume.
 */

/** Where the camera opens, and where « Recentrer » puts it back. */
const EYE: [number, number, number] = [0, 0.35, 1.9]
const ORIGIN: [number, number, number] = [0, 0, 0]
/** A light function's stage seen from in front: the floor and the wall its light falls on. */
const STAGE_VIEW: [[number, number, number], [number, number, number]] = [
  [0, 1, 3.4],
  [0, 0.2, -0.8],
]
/** The preview's spin: a turn every twelve seconds or so. */
const SPIN_PER_SECOND = 0.5
/** The sky a material is judged under: air, a sun and the sky's light. */
const PREVIEW_SKY = { atmosphere: true, sun: true, skyLight: true, heightFog: false, clouds: false }
/** A volume is drawn into the fog's own volume: the sky's height fog, with one. */
const VOLUME_SKY = { ...PREVIEW_SKY, heightFog: { volumetric: true } }

export type MaterialPreview = {
  /**
   * Shows another file, or the same in another domain, in the same world: a material tab brought
   * forward finds the preview drawn, without a WebGPU device opened again.
   */
  show(path: string, domain: MaterialDomain): void
  setShape(shape: PreviewShape): void
  setBackground(on: boolean): void
  setSpin(on: boolean): void
  /** Puts the camera back where it opened. */
  frame(): void
  /** The canvas changed size. */
  resize(): void
  dispose(): void
}

/**
 * What each preview shape's UVs mean and measure, as an actor's shape says (`placeUvs`): a knot's
 * run along it and round its tube, as a torus's do.
 */
const PREVIEW_PLACED: Record<PreviewShape, { shape: Shape; size: Record<string, number> }> = {
  sphere: { shape: 'sphere', size: { radius: 0.5 } },
  box: { shape: 'box', size: {} },
  cylinder: { shape: 'cylinder', size: { radiusTop: 0.4, radiusBottom: 0.4, height: 0.9 } },
  plane: { shape: 'plane', size: {} },
  torusKnot: { shape: 'torus', size: { radius: 0.3, tube: 0.1 } },
}

function geometryOf(engine: Engine, shape: PreviewShape) {
  const g = engine.geometry
  switch (shape) {
    case 'sphere':
      return g.sphere(0.5, 64, 32)
    case 'box':
      return g.box(0.8, 0.8, 0.8)
    case 'cylinder':
      return g.cylinder(0.4, 0.4, 0.9, 48)
    case 'plane':
      return g.plane(1.2, 1.2)
    case 'torusKnot':
      return g.torusKnot(0.3, 0.1, 160, 20)
  }
}

export function createMaterialPreview(
  engine: Engine,
  canvas: HTMLCanvasElement,
  shown: string,
  shownDomain: MaterialDomain,
  /** Where the files shown are read: the project's, or starting points not written yet. */
  assets: AssetSource = editorAssets,
): MaterialPreview {
  let path = shown
  let domain = shownDomain
  // The neutral ground behind the subject when the sky is not drawn: a thumbnail's own.
  const stage = createPreviewStage(engine, canvas, {
    background: THUMBNAIL_GROUND,
    sun: { at: [2, 3, 2.5], shadows: true },
    fill: 1.1,
    // Its sky lights and backs the material (`PREVIEW_SKY`): the editor's studio, kept whatever
    // the project says of its own scenes' sky.
    keeps: ['sky'],
  })
  const { world, lights: studio } = stage
  const { scene } = world
  let subject: Object3D | null = null
  /** What wears the file in the subject: the shape, or the stage's spot. */
  let wearer: Object3D | null = null
  /** What the subject was made of, given back when it is built again: its geometries, its mattes. */
  let parts: { dispose(): void }[] = []
  let shape: PreviewShape = 'sphere'
  let spinning = false
  /** A post-process material is joined to the preview's image while it is the one shown. */
  const joined = () =>
    domain === 'postProcess'
      ? wearBlendable(engine, world.effects.blendables, path, 1, assets)
      : null
  let blendable = joined()

  /** What the shape's geometry was last placed by: nothing, until the file says. */
  let placed = ''
  /** Where the file puts its maps, shown as a mesh wearing it shows them. */
  const placeMaps = (mesh: Mesh, surface: MaterialDesc) => {
    const placement = uvPlacement(surface)
    const key = placesItsMaps(surface) ? JSON.stringify(placement) : ''
    if (key === placed) return
    placed = key
    const measured = PREVIEW_PLACED[shape]
    const size = (name: string, at: number) => measured.size[name] ?? at
    const geometry = placeUvs(geometryOf(engine, shape), measured.shape, size, placement)
    // The geometry it wore is given back now: a scrub of « tiles per metre » places one per step.
    const old = mesh.geometry
    mesh.geometry = geometry
    parts = parts.filter(part => part !== old)
    old.dispose()
    parts.push(geometry)
    world.invalidate()
  }

  const dress = (mesh: Mesh) => {
    // The image wears a post-process material, not the shape seen through it.
    if (domain === 'postProcess') return
    placed = ''
    // The plane is seen from both sides, as an actor's plane is.
    wearMaterialFile(
      engine,
      mesh,
      path,
      shape === 'plane',
      assets,
      surface => placeMaps(mesh, surface),
      world,
    )
  }

  /** The subject taken out, what wears the file letting go of it, and its parts given back: all of
   *  it freed after the next frame, which may still draw it. */
  const takeOut = () => {
    subject?.removeFromParent()
    if (wearer) unwearMaterialFile(wearer, world)
    freeAfterFrame(parts, world)
    parts = []
  }

  /** The subject: the shape wearing the material, or the stage a light function is seen on. */
  const build = () => {
    takeOut()
    if (domain === 'lightFunction') {
      const stage = engine.object.group()
      const matte = engine.material.meshStandard({ color: '#bdbdbd', roughness: 0.9 })
      const ground = engine.geometry.plane(6, 6)
      const back = engine.geometry.plane(6, 3)
      parts = [matte, ground, back]
      const floor = engine.object.mesh(ground, matte)
      floor.rotation.x = -Math.PI / 2
      floor.position.y = -0.5
      const wall = engine.object.mesh(back, matte)
      wall.position.set(0, 1, -1.5)
      const spot: Light = engine.light.spot({
        color: '#ffffff',
        intensity: 60,
        intensityUnits: 'candelas',
        distance: 0,
        outerConeAngle: 0.7,
        innerConeAngle: 0.5,
        castShadow: false,
      })
      spot.position.set(0, 2.2, 1)
      spot.target.position.set(0, -0.5, -0.6)
      // A dim fill, so the stage is seen outside the cone the light function draws in.
      const fill = engine.light.hemisphere({
        color: '#dfe8ff',
        intensity: 0.15,
        castShadow: false,
        groundColor: '#3a3226',
      })
      stage.add(floor, wall, spot, spot.target, fill)
      void wearLightFunction(engine, spot, path, assets, world)
      subject = stage
      wearer = spot
    } else {
      // The plain material it wears until the file's build lands.
      const geometry = geometryOf(engine, shape)
      const plain = engine.material.meshStandard({})
      parts = [geometry, plain]
      const mesh = engine.object.mesh(geometry, plain)
      // Alone on its stage, its shadow falls only on itself, where the sun's pages blot it.
      mesh.castShadow = false
      dress(mesh)
      subject = mesh
      wearer = mesh
    }
    scene.add(subject)
    world.invalidate()
  }

  const frame = () => {
    const [eye, target] = domain === 'lightFunction' ? STAGE_VIEW : [EYE, ORIGIN]
    world.camera.position.set(...eye)
    world.camera.lookAt(...target)
    world.controls.target.set(...target)
    world.controls.update()
    world.invalidate()
  }

  const offFrame = stage.animate(delta => {
    if (!spinning || !subject || domain === 'lightFunction') return false
    subject.rotation.y += SPIN_PER_SECOND * delta
    return true
  })

  /** The background asked for, kept for a domain shown later: a volume's sky is its own. */
  let asked = true
  /** The sky module is rebuilt by every write of `scene.sky`: written on a change only. */
  let written: string | null = null
  const writeBackground = () => {
    // A light function is judged in the dark, by the one light that wears it.
    const on = asked && domain !== 'lightFunction'
    if (`${domain}:${on}` === written) return
    written = `${domain}:${on}`
    // The sky lights and backs the subject; without it, the studio's two lights over a plain ground.
    // No clouds and no fog: their shadows and haze would read as the material's own.
    scene.sky = domain === 'volume' ? VOLUME_SKY : on ? PREVIEW_SKY : false
    // Taken out rather than hidden: a hidden light still casts its shadows.
    if (on || domain === 'lightFunction') studio.removeFromParent()
    else scene.add(studio)
    scene.background = engine.math.color(THUMBNAIL_GROUND)
    world.invalidate()
  }

  build()
  frame()

  return {
    show(nextPath, nextDomain) {
      if (nextPath === path && nextDomain === domain) return
      // A light function is seen from in front of its stage, anything else from the shape's eye.
      const view = (domain === 'lightFunction') !== (nextDomain === 'lightFunction')
      const sky = nextDomain !== domain
      path = nextPath
      domain = nextDomain
      blendable?.release()
      blendable = joined()
      build()
      if (sky && written !== null) writeBackground()
      if (view) frame()
    },
    setShape(next) {
      if (next === shape) return
      shape = next
      build()
    },
    setBackground(on) {
      asked = on
      writeBackground()
    },
    setSpin(on) {
      if (on === spinning) return
      spinning = on
      world.invalidate()
    },
    frame,
    resize: stage.resize,
    dispose() {
      offFrame()
      blendable?.release()
      takeOut()
      stage.dispose()
    },
  }
}
