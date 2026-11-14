import type { Light, Material, Mesh, Object3D, Texture, World } from 'trillion3d'
import type { DisplayMode } from '@/features/viewport/displayModes'
import { isLight, materialsOf } from '@/runtime/actors'
import { isMesh } from '@/runtime/meshes'
import type { Engine } from './loadEngine'
import { isSeeThrough } from './markerPaint'

/**
 * How the level viewport draws its surfaces, ported from AI Desktop Studio (`paneMaterials.ts`,
 * `paneDress.ts`): a stand-in material per mode, the scene's lights put out for the two material
 * views and a neutral studio light in their place. The wireframe is the engine's own view
 * (`world.diagnostic.mode`), and `both` its edges laid over the lit image
 * (`world.diagnostic.meshEdges`).
 *
 * Nothing here touches the level: the real materials are remembered on the way in and given back
 * on the way out, exactly as they were.
 */

/**
 * What a view dresses: a surface, never a line — ADS walks three's `Mesh` alone, so a marker's
 * outlines and a helper's lines keep their own colour in every view.
 */
const isSurface = (object: Object3D): object is Mesh =>
  isMesh(object) && object.primitive === 'triangles'

/** The clay of the solid view, and of the ghost. The studio's `CLAY` (0.72). */
const CLAY = '#b8b8b8'

/** Where the density ramp tops out: triangles per square metre of enclosing surface. */
const DENSE = 400

/** A matcap drawn rather than shipped: a sphere lit once from up and left, as the studio's. */
function drawnMatcap(engine: Engine): Texture | null {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return null
  const light = size * 0.35
  const gradient = context.createRadialGradient(
    light,
    light,
    size * 0.05,
    size / 2,
    size / 2,
    size * 0.75,
  )
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(0.45, '#b9bec6')
  gradient.addColorStop(1, '#2a2d33')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  return engine.texture.canvas(canvas)
}

/** What each mesh a display dressed wore before: remembered on the way in, given back on the way
 *  out. Every display's, a mesh standing in one world alone. */
const worn = new WeakMap<Mesh, Mesh['material']>()
/** The materials displays dress meshes in. */
const dressing = new WeakSet<Material>()

const isDressing = (material: Mesh['material']) =>
  Array.isArray(material) ? material.some(one => dressing.has(one)) : dressing.has(material)

/**
 * `object`'s own materials (`materialsOf`): where a view's display mode dresses it — the solid
 * view's clay, the matcap… —, those it wore before, which its level gave it. What the editor reads
 * an actor's settings by, never the stand-in it is drawn in.
 */
export function ownMaterialsOf(object: Object3D): readonly Material[] {
  const own = isMesh(object) && isDressing(object.material) ? worn.get(object) : undefined
  if (own === undefined) return materialsOf(object)
  return Array.isArray(own) ? own : [own]
}

/** Triangles a mesh draws, read off its index or, without one, its positions. */
function trianglesOf(mesh: Mesh): number {
  const index = mesh.geometry.getIndex()
  return Math.floor((index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3)
}

type Display = {
  /** Draws the level the way `mode` says. */
  setMode(mode: DisplayMode): void
  /** The engine view the mode draws through, over whichever debug view is asked: the wireframe. */
  readonly diagnostic: string | null
  /** Dresses again what the level's sync just built or replaced. */
  refresh(): void
  dispose(): void
}

/** A sequence's stand-ins: the group of the level's root they hang under, and every one still
 *  standing, in the world or out of it as its Spawned track says. */
type StandIns = { group: Object3D; standing: () => Iterable<Object3D> }

/**
 * The display of the level under `root`, each of its top objects dressed on its own — and each of a
 * sequence's stand-ins, out of the world too: one its Spawned track takes out comes back in the mode
 * drawn then.
 */
export function createDisplay(
  engine: Engine,
  world: World,
  root: Object3D,
  standIns: StandIns,
): Display {
  const solid = engine.material.meshStandard({ color: CLAY, roughness: 0.75, metalness: 0 })
  // Blended, so it writes no depth (`surfaceRecord.ts`): the surfaces in front cut no holes in what
  // is behind them.
  const ghost = engine.material.meshStandard({
    color: CLAY,
    transparent: true,
    opacity: 0.18,
    roughness: 0.9,
    metalness: 0,
  })
  const matcapPicture = drawnMatcap(engine)
  // Its picture in `matcap`, never `map`: a matcap's surface reads no colour map.
  const matcap = engine.material.meshMatcap(
    matcapPicture ? { matcap: matcapPicture } : { color: CLAY },
  )
  // The studio light the two material views are judged under: a sky-over-ground fill and one key
  // light, white, so a surface reads by its own colour and relief. Outside the level, in the scene.
  const studio = engine.object.group()
  studio.name = 'display-studio'
  studio.add(engine.light.hemisphere({ color: '#ffffff', groundColor: '#4a4d52', intensity: 1.2 }))
  const key = engine.light.directional({ color: '#ffffff', intensity: 2 })
  key.position.set(3, 5, 4)
  studio.add(key)

  /** One material per density step, so a level of fifty objects builds at most eleven. */
  const ramp = new Map<number, Material>()
  dressing.add(solid).add(ghost).add(matcap)

  const lights = new WeakMap<Light, boolean>()
  let mode: DisplayMode = 'shaded'
  let dressed = false

  const densityMaterial = (density: number): Material => {
    const step = Math.min(10, Math.round((Math.min(density, DENSE) / DENSE) * 10))
    const held = ramp.get(step)
    if (held) return held
    // Green through to red, the reading every profiler uses: what is red is what to look at.
    const hue = Math.round((1 - step / 10) * 120)
    const material = engine.material.meshStandard({
      color: `hsl(${hue}, 85%, 45%)`,
      roughness: 0.8,
      metalness: 0,
    })
    ramp.set(step, material)
    dressing.add(material)
    return material
  }

  /** Triangles per square metre of the box that holds the object: which object carries them. */
  const densityOf = (object: Object3D): number => {
    let triangles = 0
    object.traverse(child => {
      if (isSurface(child)) triangles += trianglesOf(child)
    })
    const size = engine.math.box3().setFromObject(object).getSize(engine.math.vector3())
    const area = 2 * (size.x * size.y + size.y * size.z + size.z * size.x)
    return area > 0 ? triangles / area : 0
  }

  const standIn = (object: Object3D): Material | null => {
    switch (mode) {
      case 'solid':
        return solid
      case 'matcap':
        return matcap
      case 'ghost':
        return ghost
      case 'density':
        return densityMaterial(densityOf(object))
      default:
        return null
    }
  }

  /** Puts a light out for the material views, and gives it back exactly as it was afterwards. */
  const dim = (light: Light, dark: boolean) => {
    if (dark) {
      if (!lights.has(light)) lights.set(light, light.visible)
      light.visible = false
      return
    }
    const held = lights.get(light)
    if (held === undefined) return
    light.visible = held
    lights.delete(light)
  }

  /** `object` and all below it dressed as one in the mode drawn, its lamps out where `dark`. */
  const dress = (object: Object3D, dark: boolean) => {
    // What one sees the level through (the cameras' focus planes): a clay would wall the view.
    if (isSeeThrough(object)) return
    const stand = standIn(object)
    const meshes: Mesh[] = []
    object.traverse(child => {
      if (isLight(child)) dim(child, dark)
      else if (isSurface(child)) meshes.push(child)
    })
    for (const mesh of meshes) {
      // Remembered before it is replaced, and only when it is the level's own: reading back
      // what a previous pass left would lose the real material for good.
      if (!isDressing(mesh.material)) worn.set(mesh, mesh.material)
      mesh.material = stand ?? worn.get(mesh) ?? mesh.material
      // Given back: nothing of it held past its mesh's own.
      if (!stand) worn.delete(mesh)
    }
  }

  const refresh = () => {
    // Nothing worn and nothing asked: the level draws as it is, at no cost per sync.
    if (mode === 'shaded' && !dressed) return
    const dark = mode === 'material' || mode === 'studio'
    for (const top of root.children) if (top !== standIns.group) dress(top, dark)
    // A sequence's stand-ins each dressed on its own, not as the one group they hang under; one
    // hung on another with it while it hangs there, on its own once its Spawned track takes it off.
    for (const one of standIns.standing())
      if (one.parent === null || one.parent === standIns.group) dress(one, dark)
    // The studio's light stands in for the level's own lamps. The level's sky light still adds to
    // it: dropping that too means rewriting `scene.sky`, which the level sync owns, so it is left.
    if (dark && !studio.parent) world.scene.add(studio)
    if (!dark && studio.parent) world.scene.remove(studio)
    dressed = mode !== 'shaded'
    world.invalidate()
  }

  return {
    setMode(next) {
      if (next === mode) return
      mode = next
      // White edges over the lit image; the wireframe draws its own, each in its surface's colour.
      world.diagnostic.meshEdges = mode === 'both' ? { color: '#ffffff' } : null
      refresh()
    },
    get diagnostic() {
      return mode === 'wireframe' ? 'wireframe' : null
    },
    refresh,
    dispose() {
      mode = 'shaded'
      refresh()
      for (const material of [solid, ghost, matcap, ...ramp.values()]) material.dispose()
      matcapPicture?.dispose()
    },
  }
}
