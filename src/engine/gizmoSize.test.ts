import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import { buildActor } from '@/runtime/build'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import {
  GIZMO_CUBE_SCALE,
  GIZMO_TIP_SCALE,
  GIZMO_TIP_WIDTH,
  gizmoReachOf,
  gizmoSizeFor,
  handleShareOf,
  heldRadius,
  screenFactor,
  viewHeightAt,
  type GizmoMode,
} from './gizmoSize'

const { Box3, Camera, Vector3 } = testEngine

const lens = (fov: number) => new Camera('perspective', { fov })
const flat = () => new Camera('orthographic', { left: -2, right: 2, top: 1, bottom: -1 })
/** Ported from AI Desktop Studio's `gizmoSize.test.ts`, on the engine's cameras and boxes. */
const EDITING = { editor: true, world: NO_WORLD }

describe('gizmoSizeFor', () => {
  /**
   * The whole point, and what the first attempt got wrong: it took the outermost handle for a
   * radius of one. Nothing in `TransformControls` stands at one — the rotation ring is at 0.75 —
   * so the handles landed a quarter short of the object they were meant to wrap.
   */
  const MODES: readonly GizmoMode[] = ['translate', 'rotate', 'scale']

  it.each(MODES)('lands the outermost handle of %s ON the radius it holds', mode => {
    const factor = screenFactor(lens(60), new Vector3(0, 0, 10), new Vector3())

    expect(gizmoReachOf(gizmoSizeFor(0.5, 0.2, factor, mode), factor, mode)).toBeCloseTo(0.2)
  })

  // A ring reaches further than an arrow, so the same object asks the two modes for two sizes.
  it('asks a rotation for a smaller size than an arrow, for one radius', () => {
    const factor = screenFactor(lens(60), new Vector3(0, 0, 10), new Vector3())

    expect(gizmoSizeFor(9, 0.2, factor, 'rotate')).toBeLessThan(
      gizmoSizeFor(9, 0.2, factor, 'translate'),
    )
  })

  it('keeps the preferred size while the object is the bigger of the two', () => {
    const factor = screenFactor(lens(60), new Vector3(0, 0, 2), new Vector3())

    expect(gizmoSizeFor(0.5, 50, factor, 'rotate')).toBe(0.5)
  })

  /**
   * An empty group has no geometry, so its box measures nothing. Capped on that, its handles
   * would collapse to a point and there would be no way to move it.
   */
  it('leaves a node with nothing to measure at the preferred size', () => {
    expect(gizmoSizeFor(0.5, 0, 12, 'rotate')).toBe(0.5)
  })

  // Pulling back raises the factor, which is what used to hold the screen size constant — and is
  // now what shrinks the handles alongside the object they are capped to.
  it('shrinks as the camera pulls away, once the cap is what decides', () => {
    const near = screenFactor(lens(60), new Vector3(0, 0, 5), new Vector3())
    const far = screenFactor(lens(60), new Vector3(0, 0, 50), new Vector3())

    expect(gizmoSizeFor(0.5, 0.2, far, 'rotate')).toBeLessThan(
      gizmoSizeFor(0.5, 0.2, near, 'rotate'),
    )
  })
})

describe('heldRadius', () => {
  it('measures half the diagonal of what is held', () => {
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))

    expect(heldRadius(box, new Vector3())).toBeCloseTo(Math.sqrt(12) / 2)
  })

  it('answers nothing for a node that has no geometry at all', () => {
    expect(heldRadius(new Box3(), new Vector3())).toBe(0)
  })

  /**
   * ADS hangs its camera's body under the camera (`buildCamera`), and three's box walks children:
   * its handles are capped to that body, half a diagonal of 0.345 m (`cameraBody`: 0.24 × 0.35 ×
   * 0.545 m, lens and magazine included). The editor's marker hangs the same way, near that size.
   */
  it('measures a camera actor by the body it wears, as ADS measures its own', () => {
    const camera = buildActor(testEngine, createActor('camera'), NO_ASSETS, EDITING)

    expect(heldRadius(new Box3().setFromObject(camera), new Vector3())).toBeCloseTo(0.345, 1)
  })
})

describe('screenFactor', () => {
  it('follows the distance under a perspective camera', () => {
    const at = new Vector3()

    expect(screenFactor(lens(60), new Vector3(0, 0, 20), at)).toBeCloseTo(
      2 * screenFactor(lens(60), new Vector3(0, 0, 10), at),
    )
  })

  // An orthographic camera zooms by scaling its frustum and never by moving, so distance says
  // nothing there — reading it would cap the handles on a number that does not change.
  it('reads the frustum under an orthographic one, never the distance', () => {
    expect(screenFactor(flat(), new Vector3(0, 0, 500), new Vector3())).toBe(2)
  })
})

/** What the editor adds: three's size turned into the engine's share of the canvas height. */
describe('handleShareOf', () => {
  const eye = new Vector3(0, 0, 10)
  const ahead = new Vector3(0, 0, -1)
  const at = new Vector3()

  // three's arrow ends at 0.6 of `factor * size / 4`, a factor of 0.95 view heights straight
  // ahead: ADS's default of 0.75 draws its arrows 0.95 / 4 × 0.75 × 0.6 of the view long.
  it('draws the arrows as long on screen as ADS draws them', () => {
    const factor = screenFactor(lens(60), eye, at)
    const height = viewHeightAt(lens(60), eye, ahead, at)

    expect(handleShareOf(0.75, factor, 'translate', height)).toBeCloseTo((0.95 / 4) * 0.75 * 0.6)
  })

  // The engine's shaft ends where its tip begins: 1 − 0.2 × GIZMO_TIP_SCALE of the arrow.
  it('lands a capped arrow’s shaft on the radius it holds, as three’s', () => {
    const factor = screenFactor(lens(60), eye, at)
    const height = viewHeightAt(lens(60), eye, ahead, at)
    const share = handleShareOf(
      gizmoSizeFor(0.75, 0.2, factor, 'translate'),
      factor,
      'translate',
      height,
    )

    expect(share * height * (1 - 0.2 * GIZMO_TIP_SCALE)).toBeCloseTo(0.2)
  })

  // The engine's tip is 0.2 × tipScale long, its cone half that wide × tipWidth; a scale cube is a
  // tip × cubeScale, its shaft ending where the cube begins. three's unit is `factor * size / 4`.
  it('draws three’s cone, scale cube and scale shaft at ADS’s size', () => {
    const factor = screenFactor(lens(60), eye, at)
    const height = viewHeightAt(lens(60), eye, ahead, at)
    const unit = (factor * 0.75) / 4
    const tip = 0.2 * GIZMO_TIP_SCALE
    const arrow = handleShareOf(0.75, factor, 'translate', height) * height
    const arm = handleShareOf(0.75, factor, 'scale', height) * height

    expect(arrow * (tip / 2) * GIZMO_TIP_WIDTH).toBeCloseTo(0.04 * unit)
    expect(arm * tip * GIZMO_CUBE_SCALE).toBeCloseTo(0.08 * unit)
    expect(arm * (1 - tip * GIZMO_CUBE_SCALE)).toBeCloseTo(0.5 * unit)
  })

  // The engine's ring stands for three's axis rings, at two thirds of its outer one.
  it('lands a capped ring two thirds of the way out, where ADS’s axis rings stand', () => {
    const factor = screenFactor(lens(60), eye, at)
    const height = viewHeightAt(lens(60), eye, ahead, at)
    const share = handleShareOf(gizmoSizeFor(0.75, 0.3, factor, 'rotate'), factor, 'rotate', height)

    expect(share * height).toBeCloseTo(0.2)
  })

  it('reads the frustum’s height under an orthographic camera, wherever the eye stands', () => {
    expect(viewHeightAt(flat(), new Vector3(0, 0, 500), ahead, at)).toBe(2)
  })
})
