import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Object3D, SequenceSpec, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { patchedActor } from '@/model/edits'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { addCut, putEvent } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { createGameSequences, type SequenceStage } from './sequences'

/**
 * The game's sequences on the engine's own sequence player — its head, its event and camera cut
 * tracks, the frame that moves them —, which is plain code and runs without a GPU: read from the
 * engine checkout, the tests skip where that checkout is not there.
 */

type EngineParts = {
  createSequence: (root: unknown, spec: SequenceSpec) => unknown
  Object3D: new () => object
  advanceSequences: (scene: unknown, seconds: number) => boolean
}

let parts: EngineParts | null = null

beforeAll(async () => {
  const base = '../../.engine/packages/sdk-core/src/world'
  const load = (path: string): Promise<Record<string, unknown> | null> =>
    import(/* @vite-ignore */ `${base}/${path}`).catch(() => null)
  const [tracks, object, steps] = await Promise.all([
    load('sequence/sequenceTracks.ts'),
    load('object/object3d.ts'),
    load('animation/sequenceSteps.ts'),
  ])
  if (!tracks || !object || !steps) return
  // `as`: the engine's own modules, typed by the members this test calls.
  parts = {
    createSequence: tracks.createSequence,
    Object3D: object.Object3D,
    advanceSequences: steps.advanceSequences,
  } as EngineParts
})

/** An engine object as the cut cameras touch it: a pose read, a pose written. */
const fakeObject = (): Object3D =>
  // `as`: a stand-in carrying only the members the cut cameras touch.
  ({
    position: { set: vi.fn() },
    quaternion: { set: vi.fn() },
    updateWorldMatrix: vi.fn(),
    updateMatrixWorld: vi.fn(),
    getWorldPosition: vi.fn(),
    getWorldQuaternion: vi.fn(),
  }) as unknown as Object3D

const stage: SequenceStage = {
  lockControls: () => {},
  hidePawn: () => {},
  hideHud: () => {},
  drivePawn: () => {},
  pressed: () => false,
  on: () => () => {},
  loadScene: () => {},
}

/** Lets the players' calls, which wait for the engine's sequence, run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

const A = 'Sequences/A.seq.json'
const B = 'Sequences/B.seq.json'

describe('a sequence’s events on the engine’s own sequence player', () => {
  // Seen in play mode: the scene's sequences played while its scripts compiled, its world's frames
  // already running, and the intro was half over — B's cut gone — by the game's second second.
  it('plays the sequence an event says then, its cut on air, from the game’s start on', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'Cam' })
    // An intro of events alone: no track, no cut.
    const a = putEvent(
      { ...emptySequence('intro', 'lvl'), end: 8 * SECOND },
      { id: 'e1', at: SECOND, name: 'GoB', then: { kind: 'playSequence', sequence: B } },
    )
    const b = addCut(
      { ...emptySequence('custom', 'lvl'), end: 8 * SECOND },
      { id: 'cut', cameraId: cam.id, start: 0, duration: 5 * SECOND },
    )
    const intro = patchedActor(createActor('sequencePlayer', { name: 'A' }), { sequence: A })
    const scene = new engine.Object3D()
    const own = fakeObject()
    const world = { scene, camera: own }
    const emit = vi.fn()
    const log = vi.fn()
    const sequences = createGameSequences(
      [
        { path: A, sequence: a },
        { path: B, sequence: b },
      ],
      // `as`: a sequence player made above.
      { players: [intro as ActorOf<'sequencePlayer'>], pawn: null },
      stage,
      {
        // `as`: the members of the engine a sequence player reaches, its sequences the engine's.
        engine: {
          camera: { perspective: () => fakeObject() },
          animation: {
            sequence: async (root: unknown, spec: SequenceSpec) =>
              engine.createSequence(root, spec),
          },
        } as unknown as Engine,
        world: world as unknown as World,
        bound: id => (id === cam.id ? { actor: cam, object: fakeObject() } : null),
        model: () => null,
        emit,
        log,
      },
    )
    /** Frames of a tenth of a second, as the world draws them, the game stepped or not. */
    const frames = async (count: number, stepped: boolean) => {
      for (let at = 0; at < count; at += 1) {
        engine.advanceSequences(scene, 0.1)
        if (stepped) sequences.step()
        await settle()
      }
    }
    // Four seconds of the scene loading: the world draws, the game has not begun.
    await settle()
    await frames(40, false)
    expect(emit).not.toHaveBeenCalled()
    expect(world.camera).toBe(own)

    sequences.start()
    await settle()
    await frames(22, true)
    expect(log).not.toHaveBeenCalled()
    expect(emit.mock.calls.map(([event]) => event)).toEqual(['GoB'])
    expect(world.camera).not.toBe(own)
    sequences.dispose()
    expect(world.camera).toBe(own)
  })
})
