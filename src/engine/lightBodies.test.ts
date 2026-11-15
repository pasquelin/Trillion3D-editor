import type { Material, Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { LIGHTS } from '@/model/level'
import { addDressings, dressMesh } from '@/runtime/dressing'
import { isMesh } from '@/runtime/meshes'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { heldRadius } from './gizmoSize'
import { applyLightBody, BARN_DOOR, lightBody, type LightDescriptor } from './lightBodies'
import { MARKER_NAME } from './markerPaint'

const FILL = '#9aa0a6'
const EDGE = '#101010'
const AHEAD = { x: 0, y: 0, z: 0 }

/** Ported from AI Desktop Studio's `lightBodies.test.ts`, on the engine's meshes. */
function shadesOf(body: Object3D): Material[] {
  const shades: Material[] = []
  body.traverse(part => {
    if (!isMesh(part)) return
    const materials = Array.isArray(part.material) ? part.material : [part.material]
    for (const material of materials) if (material.kind === 'meshBasic') shades.push(material)
  })
  return shades
}

/** Hue and saturation of a colour, read in sRGB where the lamp's colour was typed. */
function hslOf(hex: number): { h: number; s: number } {
  const [r, g, b] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(c => c / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return { h: 0, s: 0 }
  const l = (max + min) / 2
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h / 6, s }
}

function carriesHue(body: Object3D, hue: number): boolean {
  return shadesOf(body).some(material => Math.abs(hslOf(material.color.getHex()).h - hue) < 0.01)
}

/** How far each flap reaches from the beam's axis — one number per barn door, in build order. */
function doorSpreadOf(body: Object3D): number[] {
  body.updateWorldMatrix(false, true)
  const reaches: number[] = []
  body.traverse(part => {
    if (part.name !== BARN_DOOR) return
    const tip = part.children[0]?.getWorldPosition(engine.math.vector3())
    if (tip) reaches.push(Math.hypot(tip.x, tip.y))
  })
  return reaches
}

const spotOf = (angle: number): LightDescriptor => ({
  kind: 'spot',
  color: '#ffffff',
  angle,
  target: AHEAD,
})

/** One lamp of each kind the editor has, as the viewport describes it. */
function lampOf(kind: LightDescriptor['kind']): LightDescriptor {
  switch (kind) {
    case 'hemisphere':
      return { kind, skyColor: '#00ffff', groundColor: '#ff8000' }
    case 'spot':
      return spotOf(0.4)
    case 'directional':
    case 'rectArea':
      return { kind, color: '#ffffff', target: AHEAD }
    case 'ambient':
    case 'point':
      return { kind, color: '#ffffff' }
  }
}

const boxOf = (body: Object3D) => new engine.Box3().setFromObject(body)

describe('lightBody', () => {
  it('gives every light the editor offers a body of its own', () => {
    for (const kind of LIGHTS) {
      const body = lightBody(engine, lampOf(kind), FILL, EDGE)

      expect(body.name).toBe(MARKER_NAME)
      expect(shadesOf(body).length).toBeGreaterThan(0)
    }
  })

  it('paints the emitting part in the lamp own colour', () => {
    // Cyan: a hue no token of the marker frame carries, so finding it proves the lamp painted it.
    const body = lightBody(engine, { kind: 'point', color: '#00ffff' }, FILL, EDGE)

    expect(carriesHue(body, 0.5)).toBe(true)
  })

  /** The frame says "lamp", the colour says "which lamp": a body painted all over says neither. */
  it('leaves the frame neutral, whatever colour the lamp is', () => {
    const red: LightDescriptor = { kind: 'spot', color: '#ff0000', angle: 0.4, target: AHEAD }
    const body = lightBody(engine, red, FILL, EDGE)

    const saturations = shadesOf(body).map(material => hslOf(material.color.getHex()).s)
    expect(saturations.some(saturation => saturation < 0.1)).toBe(true)
  })

  it('shows both colours of a hemisphere lamp, which no single bulb could', () => {
    const body = lightBody(engine, lampOf('hemisphere'), FILL, EDGE)

    expect(carriesHue(body, 0.5)).toBe(true)
    expect(carriesHue(body, 0.0833)).toBe(true)
  })

  /**
   * Every flap, not the box around them: written as one Euler, the tilt turned about the body's
   * axis and TWO of the four never opened — while the bounding box still grew.
   */
  it('opens all four barn doors wider as the cone widens', () => {
    const narrow = doorSpreadOf(lightBody(engine, spotOf(0.05), FILL, EDGE))
    const wide = doorSpreadOf(lightBody(engine, spotOf(1.4), FILL, EDGE))

    expect(narrow).toHaveLength(4)
    expect(wide.every((spread, door) => spread > (narrow[door] ?? Infinity))).toBe(true)
  })

  /** Four flaps at four quarters: one that sat behind the housing said nothing about the beam. */
  it('spaces the barn doors evenly around the beam', () => {
    const spread = doorSpreadOf(lightBody(engine, spotOf(0.4), FILL, EDGE))

    expect(spread.every(reach => Math.abs(reach - (spread[0] ?? 0)) < 1e-6)).toBe(true)
  })

  /** A slider emits a value per frame: what a body reads is WRITTEN into it, never rebuilt. */
  it('repaints a lamp without replacing a single part of its body', () => {
    const body = lightBody(engine, { kind: 'point', color: '#00ffff' }, FILL, EDGE)
    const parts = shadesOf(body)

    applyLightBody(engine, body, { kind: 'point', color: '#ff8000' })

    expect(shadesOf(body)).toEqual(parts)
    expect(carriesHue(body, 0.0837)).toBe(true)
    expect(carriesHue(body, 0.5)).toBe(false)
  })

  it('reopens the barn doors when the cone widens, without rebuilding them', () => {
    const body = lightBody(engine, spotOf(0.1), FILL, EDGE)
    const narrow = boxOf(body).max.y

    applyLightBody(engine, body, spotOf(1.2))

    expect(boxOf(body).max.y).toBeGreaterThan(narrow)
  })

  it('repaints both halves of a hemisphere globe', () => {
    const body = lightBody(engine, lampOf('hemisphere'), FILL, EDGE)

    applyLightBody(engine, body, {
      kind: 'hemisphere',
      skyColor: '#ff8000',
      groundColor: '#00ffff',
    })

    expect(carriesHue(body, 0.5)).toBe(true)
    expect(carriesHue(body, 0.0837)).toBe(true)
  })

  /** `lookAt` turns +Z onto the target, so a body that aims has to be BUILT facing +Z. */
  it('builds the lights that aim facing +Z', () => {
    for (const kind of ['directional', 'spot', 'rectArea'] satisfies LightDescriptor['kind'][]) {
      const box = boxOf(lightBody(engine, lampOf(kind), FILL, EDGE))

      expect(box.max.z).toBeGreaterThan(Math.abs(box.min.z))
    }
  })

  /** No shadow of the aid on the floor it stands over: the engine's meshes cast one by default. */
  it('casts no shadow', () => {
    for (const kind of LIGHTS) {
      lightBody(engine, lampOf(kind), FILL, EDGE).traverse(part => {
        expect(part.castShadow).toBe(false)
      })
    }
  })

  /**
   * What the handles are capped to: hung under the light, the body is what its box measures, as in
   * ADS — a bulb's half diagonal, about 27 cm, rather than nothing.
   */
  it('gives the handles a bulb to measure', () => {
    const body = lightBody(engine, { kind: 'point', color: '#ffffff' }, FILL, EDGE)

    expect(heldRadius(boxOf(body), engine.math.vector3())).toBeCloseTo(0.27, 1)
  })
})

describe('a lamp drawn in a display mode’s clay', () => {
  // Seen in the solid view: a lamp's colour edited in Details was written on the clay the view
  // draws every surface in, which took the lamp's colour everywhere.
  it('repaints its own glow, the clay left as it is', () => {
    const body = lightBody(engine, { kind: 'point', color: '#00ffff' }, FILL, EDGE)
    const clay = engine.material.meshStandard({ color: '#b8b8b8' })
    addDressings(clay)
    const rest = clay.color.getHex()
    body.traverse(part => {
      if (isMesh(part)) dressMesh(part, clay)
    })

    applyLightBody(engine, body, { kind: 'point', color: '#ff8000' })

    expect(clay.color.getHex()).toBe(rest)
    body.traverse(part => {
      if (isMesh(part)) dressMesh(part, null)
    })
    expect(carriesHue(body, 0.0837)).toBe(true)
  })
})
