import { beforeAll, describe, expect, it } from 'vitest'
import type { Object3D, Sequence as EngineSequence, SequenceSpec } from 'trillion3d'
import { patchedActor } from '@/model/edits'
import { at, createActor, emptyLevel, newId, railCamera } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createLevelSync } from './levelSync'
import { composeSequence } from './sequenceCompose'
import { specOf } from './sequenceSpec'

/**
 * A tracking shot on the engine's own sequence player — plain code, no GPU: a camera on a rail
 * rides the mount its sequence keys along it. Read from the engine checkout, the test skips where
 * that checkout is not there.
 */

type EngineParts = {
  createSequence: (root: unknown, spec: SequenceSpec) => EngineSequence
  Object3D: new () => Object3D
}

let parts: EngineParts | null = null

beforeAll(async () => {
  const base = '../../.engine/packages/sdk-core/src/world'
  const load = (path: string): Promise<Record<string, unknown> | null> =>
    import(/* @vite-ignore */ `${base}/${path}`).catch(() => null)
  const [tracks, object] = await Promise.all([
    load('sequence/sequenceTracks.ts'),
    load('object/object3d.ts'),
  ])
  if (!tracks || !object) return
  // `as`: the engine's own modules, typed by the members this test calls.
  parts = { createSequence: tracks.createSequence, Object3D: object.Object3D } as EngineParts
})

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

describe('a camera on a rail, in a sequence', () => {
  it('rides the mount its mount position track moves, from the first point to the last', async ctx => {
    const played = parts
    if (!played) return ctx.skip()
    // `as`: the factory's rail, moved.
    const rail = patchedActor(createActor('cameraRail'), {
      transform: at([10, 0, 0]),
    }) as ActorOf<'cameraRail'>
    const camera = railCamera(rail)
    const root = engine.object.group()
    const sync = createLevelSync(engine, NO_MODELS, root, NO_ASSETS, {
      editor: false,
      world: NO_WORLD,
    })
    sync.sync({ ...emptyLevel('Rail'), actors: [rail, camera] })
    const made = ensureTrack(
      emptySequence('custom', 'lvl'),
      rail,
      { property: 'mountPosition' },
      newId,
    )
    const keyed = setKeys(
      setKeys(made.sequence, made.trackId, 0, [0], 'linear'),
      made.trackId,
      2 * SECOND,
      [1],
      'linear',
    )
    const spec = await specOf(
      composeSequence(keyed, () => null),
      {
        bound: id => {
          const object = sync.objectOf(id)
          const actor = sync.actorOf(id)
          return object && actor ? { actor, object } : null
        },
        camera: () => null,
        completion: 'keep',
        model: () => null,
        voice: () => null,
      },
    )
    const sequence = played.createSequence(new played.Object3D(), spec)
    const lens = sync.objectOf(camera.id)
    const where = () => {
      const at = lens?.updateWorldMatrix(true, false).getWorldPosition(engine.math.vector3())
      return [at?.x, at?.y, at?.z]
    }
    sequence.seek(1)
    expect(where().map(value => Math.round((value ?? NaN) * 1000) / 1000)).toEqual([10, 1.6, -2])
    sequence.seek(2)
    expect(where().map(value => Math.round((value ?? NaN) * 1000) / 1000)).toEqual([10, 1.6, -4])
    sequence.dispose()
  })
})
