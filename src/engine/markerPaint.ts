import type { Color, Geometry, Mesh, Object3D } from 'trillion3d'
import { rootColour } from '@/engines/core/palette'
import { isUnder } from '@/runtime/actors'
import { isMesh } from '@/runtime/meshes'
import type { Engine } from './loadEngine'

// AI Desktop Studio's `engines/scene/markerPaint.ts`, on the engine's meshes rather than three's.

/**
 * What a camera and a light are DRAWN as. The name is what keeps a marker out of a capture, and
 * what tells it from the level's own objects.
 */
export const MARKER_NAME = 'workshop-marker'

/**
 * Every marker made, held weakly: a scene's markers are found among them rather than by a walk of
 * all its nodes, which a surface snap asks on each pointer move and a sound's occlusion many times
 * a second. A marker taken out of the scene is no longer under its root; one dropped is collected.
 */
const made = new Set<WeakRef<Object3D>>()
/** A camera's body is named twice, by its factory and by the actor it stands for: listed once. */
const known = new WeakSet<Object3D>()

/**
 * A marker is a working aid, never the scene's content: the engine's helper word (`editorHelper`)
 * takes it and its parts out of the shadows, the indirect light, the captures, the traced rays and
 * the distance fields, where its meshes would stand by default.
 */
export function shadowless(marker: Object3D): Object3D {
  marker.editorHelper = true
  return marker
}

/** Names `node` a marker, where `markersIn` finds it, and takes what it holds out of the lighting
 *  (`shadowless`): a body filled once it is named says `shadowless` again when it is whole. */
export function asMarker<T extends Object3D>(node: T): T {
  shadowless(node)
  node.name = MARKER_NAME
  if (!known.has(node)) made.add(new WeakRef(node))
  known.add(node)
  return node
}

/** The markers seen through rather than looked at (`asSeeThrough`). */
const seeThrough = new WeakSet<Object3D>()

/**
 * Names `node` a marker one sees the scene through — a camera's focus plane, standing across the
 * view —: no click lands on it (`markerOutlines`) and no view mode dresses it (`displayMode.ts`).
 */
export function asSeeThrough<T extends Object3D>(node: T): T {
  seeThrough.add(asMarker(node))
  return node
}

/** Whether `node` is a marker one sees through (`asSeeThrough`). */
export const isSeeThrough = (node: Object3D): boolean => seeThrough.has(node)

/** How much lighter a face turned up is, and how much darker one turned down — of its lightness. */
const FACE_LIGHT = 1.3
const FACE_DARK = 0.62
const FACE_SIDE = 0.85

/**
 * A part of a marker: a solid SHADED by the way its faces point, plus the edges that outline it.
 *
 * ADS gives three's box its six faces in three's own order (+X, −X, +Y, −Y, +Z, −Z) and a cylinder
 * three (side, top, bottom); anything else takes one and leans on its edges. The engine's shapes
 * carry no material groups, so the same shades are painted per vertex, by the face it belongs to.
 */
export function solid(engine: Engine, geometry: Geometry, fill: string, edge: string): Mesh {
  const shades = shadesOf(engine, geometry, fill)
  geometry.setAttribute('color', new engine.BufferAttribute(shades, 3))
  const mesh = engine.object.mesh(geometry, engine.material.meshBasic({ vertexColors: true }))
  const outline = engine.material.line({ color: edge })
  mesh.add(engine.object.lineSegments(engine.geometry.edges(geometry), outline))
  return mesh
}

/** Each vertex's shade of `fill`, in the engine's linear colour, by the face its normal names. */
function shadesOf(engine: Engine, geometry: Geometry, fill: string): Float32Array {
  const normals = geometry.getAttribute('normal')
  const count = geometry.getAttribute('position')?.count ?? 0
  const shades = new Float32Array(count * 3)
  const kind = geometry.recipe?.type
  const byAmount = new Map<number, Color>()
  for (let at = 0; at < count; at += 1) {
    const amount = normals ? shadeOf(kind, normals.getX(at), normals.getY(at), normals.getZ(at)) : 1
    let shade = byAmount.get(amount)
    if (!shade) {
      shade = dimmed(engine, fill, amount)
      byAmount.set(amount, shade)
    }
    shades.set([shade.r, shade.g, shade.b], at * 3)
  }
  return shades
}

/** The share of the fill a face takes, as three's face order gives it for a box and a cylinder. */
function shadeOf(kind: string | undefined, x: number, y: number, z: number): number {
  if (kind === 'box') {
    if (y > 0.5) return FACE_LIGHT
    if (y < -0.5) return FACE_DARK
    return x < -0.5 || z < -0.5 ? FACE_SIDE : 1
  }
  if (kind === 'cylinder') {
    if (y > 0.999) return FACE_LIGHT
    if (y < -0.999) return FACE_DARK
  }
  return 1
}

/** Hue, saturation and lightness of an sRGB colour, each in [0, 1]. */
function hslOf(hex: number): [number, number, number] {
  const r = ((hex >> 16) & 255) / 255
  const g = ((hex >> 8) & 255) / 255
  const b = (hex & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}

/**
 * In sRGB, the space the colour was picked in. Done in the working space instead, the transfer
 * curve moves the hue and flattens the saturation: #ff8000 came back #ffaa86, a salmon.
 */
function relit(engine: Engine, colour: string, shade: (lightness: number) => number): Color {
  const held = engine.math.color(colour)
  const [h, s, l] = hslOf(held.getHex())
  return held.setHSL(h, s, shade(l))
}

/** A share of the lightness, for the relief of a marker painted by face orientation. */
function dimmed(engine: Engine, colour: string, amount: number): Color {
  return relit(engine, colour, lightness => Math.min(1, lightness * amount))
}

/**
 * A lamp's own colour, brought up to where it can be SEEN. An ambient light ships dark, and a
 * bulb painted with it is a black ball on a dark viewport — the colour still says which lamp
 * this is, the lightness only says that there is one.
 */
export function lit(engine: Engine, colour: string): Color {
  return relit(engine, colour, lightness => Math.max(lightness, 0.62))
}

/** The frame's two studio tokens, as ADS reads them for every marker (`markerColor`/`Edge`). */
export function markerTokens(): { fill: string; edge: string } {
  return { fill: rootColour('--color-elevated'), edge: rootColour('--color-muted') }
}

/**
 * Every marker under `root`: what a drop passes by to land on the scene behind it, as ADS's
 * `isScenery` refuses a camera's body and a lamp's bulb.
 */
export function markersIn(root: Object3D): Object3D[] {
  const markers: Object3D[] = []
  for (const held of made) {
    const marker = held.deref()
    if (!marker) made.delete(held)
    else if (marker.name === MARKER_NAME && isUnder(marker, root)) markers.push(marker)
  }
  return markers
}

/**
 * The outlines of every marker under `root`, which a click passes by: the engine meets a line a
 * metre wide by default, and a lamp's edges caught the clicks meant for the lamp beside it. The
 * faces still answer, which is what picks a camera or a lamp in ADS — but those of a marker seen
 * through (`asSeeThrough`), which a click passes by too.
 */
export function markerOutlines(root: Object3D): Object3D[] {
  const lines: Object3D[] = []
  for (const marker of markersIn(root)) {
    if (isSeeThrough(marker)) {
      lines.push(marker)
      continue
    }
    // Below the marker only: a trigger's box IS its marker, and its lines are all it is picked by.
    marker.traverse(part => {
      if (part !== marker && isMesh(part) && part.primitive !== 'triangles') lines.push(part)
    })
  }
  return lines
}
