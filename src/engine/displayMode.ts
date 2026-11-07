import type { GuideHandle, Light, Material, Mesh, Object3D, Texture, World } from 'trillion3d'
import type { DisplayMode } from '@/features/viewport/displayModes'
import { isLight, isMesh } from '@/runtime/actors'
import type { Engine } from './loadEngine'

/**
 * How the level viewport draws its surfaces, ported from AI Desktop Studio (`paneMaterials.ts`,
 * `paneDress.ts`, `applyWireOverlay`): a stand-in material per mode, the scene's lights put out
 * for the two material views and a neutral studio light in their place, and edges hung under
 * each mesh as lines.
 *
 * Nothing here touches the level: the real materials are remembered on the way in and given back
 * on the way out, exactly as they were.
 */

/** Names the edge lines hung under a mesh, so finding them is a test rather than a map. */
const EDGES = 'display-edges'

/**
 * What a view dresses: a surface, never a line — ADS walks three's `Mesh` alone, so a marker's
 * outlines and a helper's lines keep their own colour in every view. The edges a view hangs are
 * its own, never dressed again.
 */
const isSurface = (object: Object3D): object is Mesh =>
  isMesh(object) && object.primitive === 'triangles' && object.name !== EDGES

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

/** Triangles a mesh draws, read off its index or, without one, its positions. */
function trianglesOf(mesh: Mesh): number {
  const index = mesh.geometry.getIndex()
  return Math.floor((index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3)
}

type Display = {
  /** Draws the level the way `mode` says. */
  setMode(mode: DisplayMode): void
  /** Dresses again what the level's sync just built or replaced. */
  refresh(): void
  dispose(): void
}

export function createDisplay(engine: Engine, world: World, root: Object3D): Display {
  const solid = engine.material.meshStandard({ color: CLAY, roughness: 0.75, metalness: 0 })
  // Drawn by nobody: under a wireframe the surfaces would fill every hole the reading depends on.
  const hidden = engine.material.meshBasic({ transparent: true, opacity: 0, depthWrite: false })
  // `depthWrite` off, or the surfaces in front would cut holes in what is behind them.
  const ghost = engine.material.meshStandard({
    color: CLAY,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    roughness: 0.9,
    metalness: 0,
  })
  const matcapPicture = drawnMatcap(engine)
  // The picture goes in the `matcap` slot (`surfaceRecord.ts`), which the parameter type does not
  // list yet — held in a variable, where an extra member is allowed. Never `map`: the engine
  // refuses a matcap that declares one, and stops drawing altogether.
  const matcapParameters = matcapPicture ? { matcap: matcapPicture } : { color: CLAY }
  const matcap = engine.material.meshMatcap(matcapParameters)
  const edgeLine = engine.material.line({ color: '#ffffff' })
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
  /** One line material per surface colour, for the wireframe drawn in each mesh's own colour. */
  const wires = new Map<string, Material>()
  const mine = new Set<Material>([solid, hidden, ghost, matcap, edgeLine])

  const worn = new WeakMap<Mesh, Mesh['material']>()
  const shadows = new WeakMap<Mesh, boolean>()
  const lights = new WeakMap<Light, boolean>()
  /** The edges each mesh wears, with what they were built from, so a sync rebuilds none for nothing. */
  const guides = new Map<
    Mesh,
    { lines: Mesh; handle: GuideHandle; geometry: Mesh['geometry']; material: Material }
  >()
  /** The guides refused an edge: no more are asked for until the mode changes. */
  let full = false
  let mode: DisplayMode = 'shaded'
  let dressed = false

  const owns = (material: Mesh['material']) =>
    Array.isArray(material) ? material.some(one => mine.has(one)) : mine.has(material)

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
    mine.add(material)
    return material
  }

  const wireOf = (mesh: Mesh): Material => {
    const own = worn.get(mesh) ?? mesh.material
    const first = Array.isArray(own) ? own[0] : own
    const colour = first ? `#${first.color.getHexString()}` : '#ffffff'
    const held = wires.get(colour)
    if (held) return held
    const material = engine.material.line({ color: colour })
    wires.set(colour, material)
    mine.add(material)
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
      case 'wireframe':
        return hidden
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

  /**
   * The wireframe draws every triangle's edges in the mesh's colour; `both`, white over it. As
   * the world's guides, whose lines keep their width on screen: drawn as scene lines, one pixel
   * wide, they broke into a shimmer of dots. The line object stays under its mesh, hidden from
   * the scene, so the guide follows wherever the mesh goes.
   */
  const unhang = (mesh: Mesh) => {
    const held = guides.get(mesh)
    if (!held) return
    held.handle.remove()
    mesh.remove(held.lines)
    guides.delete(mesh)
  }

  const edgesFor = (mesh: Mesh, on: boolean) => {
    const material = mode === 'wireframe' ? wireOf(mesh) : edgeLine
    const held = guides.get(mesh)
    if (on && held?.geometry === mesh.geometry && held.material === material) return
    unhang(mesh)
    if (!on || full) return
    const lines = engine.object.lineSegments(engine.geometry.wireframe(mesh.geometry), material)
    lines.name = EDGES
    lines.visible = false
    lines.castShadow = false
    mesh.add(lines)
    try {
      const handle = world.guides.add(lines, { width: 1 })
      guides.set(mesh, { lines, handle, geometry: mesh.geometry, material })
    } catch (error) {
      // Past the guides' ceiling: the edges stop there, said once, rather than one refusal per mesh.
      mesh.remove(lines)
      full = true
      console.warn('[trillion3d-editor] Too many edges for the wireframe view', error)
    }
  }

  const refresh = () => {
    // Nothing worn and nothing asked: the level draws as it is, at no cost per sync.
    if (mode === 'shaded' && !dressed) return
    const dark = mode === 'material' || mode === 'studio'
    const edges = mode === 'wireframe' || mode === 'both'
    const seen = new Set<Mesh>()
    for (const object of root.children) {
      const stand = standIn(object)
      const meshes: Mesh[] = []
      object.traverse(child => {
        if (isLight(child)) dim(child, dark)
        else if (isSurface(child)) meshes.push(child)
      })
      for (const mesh of meshes) {
        // Remembered before it is replaced, and only when it is the level's own: reading back
        // what a previous pass left would lose the real material for good.
        if (!owns(mesh.material)) worn.set(mesh, mesh.material)
        mesh.material = stand ?? worn.get(mesh) ?? mesh.material
        // Surfaces nobody sees cast no shadow either.
        if (mode === 'wireframe') {
          if (!shadows.has(mesh)) shadows.set(mesh, mesh.castShadow)
          mesh.castShadow = false
        } else {
          const held = shadows.get(mesh)
          if (held !== undefined) mesh.castShadow = held
          shadows.delete(mesh)
        }
        edgesFor(mesh, edges)
        seen.add(mesh)
      }
    }
    // A mesh the level no longer holds takes its edges with it.
    for (const mesh of [...guides.keys()]) if (!seen.has(mesh)) unhang(mesh)
    // The studio's light stands in for the level's own. `studio` would also drop the level's
    // environment, as the studio does: the engine cannot swap it at run time (`ecarts-moteur.md`).
    if (dark && !studio.parent) world.scene.add(studio)
    if (!dark && studio.parent) world.scene.remove(studio)
    dressed = mode !== 'shaded'
    world.invalidate()
  }

  return {
    setMode(next) {
      if (next === mode) return
      mode = next
      full = false
      refresh()
    },
    refresh,
    dispose() {
      mode = 'shaded'
      refresh()
      for (const material of mine) material.dispose()
      matcapPicture?.dispose()
    },
  }
}
