import { describe, expect, it, vi } from 'vitest'
import { captureKey } from '#engine/packages/sdk-browser/src/modules/cubeCaptures/schedule.ts'
import { resolveCubeCapture } from '#engine/packages/sdk-core/src/scene/cubeCapture/contracts.ts'
import { markersIn } from '@/engine/markerPaint'
import { CUBE_CAPTURE_DEFAULTS, CUBE_CAPTURE_RANGES } from '@/model/cubeCapture'
import { createActor, emptyLevel } from '@/model/factory'
import { Actor, type ActorOf } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createCaptureMarks, recapture } from './cubeCaptures'
import { createLevelSync } from './levelSync'

/** The Cube Capture on the engine's own node: what the actor's fields become, no GPU needed. */

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

function capture(fields: Partial<ActorOf<'cubeCapture'>> = {}): ActorOf<'cubeCapture'> {
  const actor = createActor('cubeCapture')
  if (actor.kind !== 'cubeCapture') throw new Error('not a cube capture')
  return { ...actor, ...fields, id: 'room' }
}

function shown(editor: boolean) {
  const root = engine.object.group()
  const sync = createLevelSync(engine, NO_MODELS, root, NO_ASSETS, { editor, world: NO_WORLD })
  const marks = createCaptureMarks(sync.objectOf)
  const node = () => {
    const object = sync.objectOf('room')
    if (!object) throw new Error('no capture drawn')
    return object as ReturnType<typeof engine.object.cubeCapture> // what its build made
  }
  return {
    root,
    node,
    marks,
    draw: (actor: ActorOf<'cubeCapture'>, ...others: Actor[]) => {
      const level = { ...emptyLevel('Room'), actors: [...others, actor] }
      sync.sync(level)
      marks.sync(level)
      marks.place()
    },
    /** What the engine compares to know whether the cube it holds is still the one to show. */
    key: () =>
      captureKey(
        resolveCubeCapture({
          id: 'room',
          ...node().settings,
          matrix: [...node().updateWorldMatrix(true, false).matrixWorld.elements],
        }),
        {
          cubeCaptures: true,
          cubeCaptureResolution: 128,
          cubeCaptureSupersample: 1,
          cubeCaptureNearPlane: 0.05,
          cubeCaptureLightPatterns: true,
          cubeCaptureDiffuse: true,
          cubeCaptureDiffuseReference: false,
        },
      ),
  }
}

const rounded = (values: readonly number[]) => values.map(value => Math.round(value * 1e3) / 1e3)

/** The box a marker fills, in the world. */
function reach(marker: Parameters<ReturnType<typeof engine.math.box3>['setFromObject']>[0]) {
  const { min, max } = engine.math.box3().setFromObject(marker)
  return [rounded([min.x, min.y, min.z]), rounded([max.x, max.y, max.z])]
}

describe('a Cube Capture', () => {
  it('starts as a room on the floor, its other values the engine’s own', () => {
    const { draw, node } = shown(false)
    draw(capture())
    expect(resolveCubeCapture({ id: 'room', ...node().settings })).toMatchObject({
      ...CUBE_CAPTURE_DEFAULTS,
      shape: 'box',
    })
  })

  it('takes the ranges the engine holds its fields to', () => {
    expect(CUBE_CAPTURE_RANGES).toEqual({
      influenceRadius: { min: 0.08 },
      boxTransitionDistance: { min: 0 },
      brightness: { min: 0 },
    })
    expect(Actor.safeParse(capture({ influenceRadius: 0 })).success).toBe(false)
  })

  it('writes an edit on the node it has', () => {
    const { draw, node } = shown(true)
    draw(capture())
    const first = node()
    draw(capture({ brightness: 2 }))
    expect(node()).toBe(first)
    expect(first.settings.brightness).toBe(2)
  })

  it('is captured again each time it is asked, and never by an edit of its light', () => {
    const { draw, node, key } = shown(true)
    const room = capture({ captureOffset: [0, 1, 0] })
    draw(room)
    const keys = [key()]
    recapture(node(), room)
    keys.push(key())
    recapture(node(), room)
    keys.push(key())
    expect(new Set(keys).size).toBe(3)

    draw({ ...room, brightness: 2 })
    expect(key()).toBe(keys[2])
    expect(node().settings.captureOffset?.[1]).toBeCloseTo(1, 4)
  })

  it('is drawn in a game without the editor’s marks', () => {
    const { root, draw } = shown(false)
    draw(capture())
    expect(markersIn(root)).toHaveLength(0)
  })

  it('shows the box it reaches over, as the scale stretches it', () => {
    const { root, draw } = shown(true)
    draw(capture({ transform: { position: [1, 3, 0], rotation: [0, 0, 0], scale: [5, 3, 4] } }))
    const [volume] = markersIn(root)
    if (!volume) throw new Error('no volume drawn')
    expect(reach(volume)).toEqual([
      [-4, 0, -4],
      [6, 6, 4],
    ])
  })

  it('shows a sphere’s own radius, which the scale does not stretch, once it is chosen', async () => {
    const { root, node, marks, draw } = shown(true)
    draw(capture())
    const box = node()
    draw(
      capture({
        shape: 'sphere',
        influenceRadius: 4,
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [5, 3, 2] },
      }),
    )
    // The box stays drawn until the sphere is built.
    await vi.waitFor(() => expect(node()).not.toBe(box))
    marks.place()
    const [volume] = markersIn(root)
    if (!volume) throw new Error('no volume drawn')
    expect(reach(volume)).toEqual([
      [-4, -4, -4],
      [4, 4, 4],
    ])
  })

  it('shows the point it is captured from along the world’s axes, on a turned and scaled actor', () => {
    const { root, draw } = shown(true)
    draw(
      capture({
        captureOffset: [2, 1, 0],
        transform: { position: [10, 0, 0], rotation: [0, 90, 0], scale: [5, 3, 2] },
      }),
    )
    const point = markersIn(root)[1]
    const m = point?.updateWorldMatrix(true, false).matrixWorld.elements ?? []
    expect(rounded([m[12] ?? NaN, m[13] ?? NaN, m[14] ?? NaN])).toEqual([12, 1, 0])
  })

  it('shows that point where it is under a parent stretched unevenly, the actor turned', () => {
    const { root, draw } = shown(true)
    const parent: Actor = {
      ...createActor('group'),
      id: 'house',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [4, 1, 1] },
    }
    const turned = capture({
      parentId: 'house',
      captureOffset: [2, 1, 0],
      transform: { position: [0, 0, 0], rotation: [0, 30, 0], scale: [5, 3, 2] },
    })
    draw(turned, parent)
    const point = markersIn(root)[1]
    const m = point?.updateWorldMatrix(true, false).matrixWorld.elements ?? []
    expect(rounded([m[12] ?? NaN, m[13] ?? NaN, m[14] ?? NaN])).toEqual([2, 1, 0])
  })

  it('leaves its own marks out of the pictures it takes', () => {
    const { root, draw } = shown(true)
    draw(capture())
    const marked = markersIn(root)
    expect(marked).toHaveLength(2)
    expect(marked.map(marker => marker.visibleInReflections)).toEqual([false, false])
  })
})
