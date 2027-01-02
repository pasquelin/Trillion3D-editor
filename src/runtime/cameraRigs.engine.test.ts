import { beforeAll, describe, expect, it } from 'vitest'
import type { Object3D, Sequence as EngineSequence, SequenceSpec } from 'trillion3d'
import { patchedActor } from '@/model/edits'
import { at, createActor, emptyLevel, isCameraRig, newId, rigCamera } from '@/model/factory'
import { parentsFirst } from '@/model/hierarchy'
import type { ActorOf } from '@/model/level'
import { emptySequence, type RigSetting, type Sequence } from '@/model/sequence'
import { carryActors, ensureTrack, setKeys } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createLevelSync } from './levelSync'
import { composeSequence } from './sequenceCompose'
import { specOf } from './sequenceSpec'
import { createStandIns } from './standIns'

/**
 * Camera rig shots on the engine's own sequence player — plain code, no GPU: a camera on a rail
 * rides the mount its sequence keys along it, a camera on a crane the mount its keyed arm swings.
 * Read from the engine checkout, the tests skip where that checkout is not there.
 */

type EngineParts = {
  createSequence: (root: unknown, spec: SequenceSpec) => EngineSequence
  Object3D: new () => Object3D
}

let parts: EngineParts | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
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
}, 60_000)

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

/** Metres to the millimetre, −0 read as 0. */
const millimetres = (value: number | undefined) => Math.round((value ?? NaN) * 1000) / 1000 || 0

/**
 * `rig` and its camera as a game draws them, and the engine's player of a sequence keying each
 * setting of `keys` linearly from its first value at 0 s to its second at 2 s: where the camera
 * stands at a time, to the millimetre.
 */
async function shot(
  played: EngineParts,
  rig: ActorOf<'cameraRail' | 'cameraCrane'>,
  keys: Partial<Record<RigSetting, readonly [number, number]>>,
) {
  const camera = rigCamera(rig)
  const sync = createLevelSync(engine, NO_MODELS, engine.object.group(), NO_ASSETS, {
    editor: false,
    world: NO_WORLD,
  })
  sync.sync({ ...emptyLevel('Rig'), actors: [rig, camera] })
  let keyed: Sequence = emptySequence('custom', 'lvl')
  for (const [setting, [from, to]] of Object.entries(keys)) {
    // `as`: `Object.entries` widens the keys of `keys` to string.
    const made = ensureTrack(keyed, rig, { property: setting as RigSetting }, newId)
    keyed = setKeys(made.sequence, made.trackId, 0, [from], 'linear')
    keyed = setKeys(keyed, made.trackId, 2 * SECOND, [to], 'linear')
  }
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
  const where = (seconds: number) => {
    sequence.seek(seconds)
    const place = lens?.updateWorldMatrix(true, false).getWorldPosition(engine.math.vector3())
    return [place?.x, place?.y, place?.z].map(millimetres)
  }
  return { where, dispose: () => sequence.dispose() }
}

describe('a camera on a rig, in a sequence', () => {
  it('rides a rail’s mount its mount position track moves, from the first point to the last', async ctx => {
    const played = parts
    if (!played) return ctx.skip()
    // `as`: the factory's rail, moved.
    const rail = patchedActor(createActor('cameraRail'), {
      transform: at([10, 0, 0]),
    }) as ActorOf<'cameraRail'>
    const { where, dispose } = await shot(played, rail, { mountPosition: [0, 1] })
    expect(where(1)).toEqual([10, 1.6, -2])
    expect(where(2)).toEqual([10, 1.6, -4])
    dispose()
  })

  // A film of no scene: the rail and its camera are the sequence's own, built on a blank stage as
  // the Sequence editor's preview and the game build what it carries.
  it('carried with its rail by the sequence, rides it, out of the world with it and back on it', async ctx => {
    const played = parts
    if (!played) return ctx.skip()
    const rig = patchedActor(createActor('cameraRail'), { transform: at([10, 0, 0]) })
    if (!isCameraRig(rig)) throw new Error('a camera rail is a camera rig')
    const camera = rigCamera(rig)
    // The camera bound first: it hangs on the rail all the same.
    let film = carryActors(emptySequence('custom', null), [camera, rig], newId)
    const glide = ensureTrack(film, rig, { property: 'mountPosition' }, newId)
    film = setKeys(glide.sequence, glide.trackId, 0, [0], 'linear')
    film = setKeys(film, glide.trackId, 2 * SECOND, [1], 'linear')
    const spawned = ensureTrack(film, rig, { property: 'spawned' }, newId)
    film = setKeys(spawned.sequence, spawned.trackId, 0, [1])
    film = setKeys(film, spawned.trackId, 1.5 * SECOND, [0])
    const stage = engine.object.group()
    const standIns = createStandIns({
      engine,
      scene: NO_MODELS,
      parent: stage,
      assets: NO_ASSETS,
      options: { editor: false, world: NO_WORLD },
    })
    const composed = composeSequence(film, () => null)
    const presences = new Map(
      parentsFirst(composed.spawns).map(actor => [actor.id, standIns.add(actor).presence]),
    )
    const spec = await specOf(composed, {
      bound: id => {
        const actor = composed.spawns.find(one => one.id === id)
        const object = standIns.objectOf(id)
        const presence = presences.get(id)
        return actor && object && presence ? { actor, object, presence } : null
      },
      camera: () => null,
      completion: 'keep',
      model: () => null,
      voice: () => null,
    })
    const sequence = played.createSequence(new played.Object3D(), spec)
    const lens = standIns.objectOf(camera.id)
    const rail = standIns.objectOf(rig.id)
    const where = () => {
      const place = lens?.updateWorldMatrix(true, false).getWorldPosition(engine.math.vector3())
      return [place?.x, place?.y, place?.z].map(millimetres)
    }
    /** Whether the camera stands on the stage, through the rail it hangs on. */
    const onStage = () => {
      let node = lens?.parent ?? null
      while (node && node !== stage) node = node.parent
      return node === stage
    }

    sequence.seek(1)
    expect(where()).toEqual([10, 1.6, -2])
    sequence.seek(1.75)
    expect(rail?.parent).toBeNull()
    expect(onStage()).toBe(false)
    sequence.seek(0.5)
    expect(onStage()).toBe(true)
    expect(where()).toEqual([10, 1.6, -1])
    sequence.dispose()
    standIns.close()
  })

  it('rides a crane’s mount as its pitch, yaw and length tracks swing the arm', async ctx => {
    const played = parts
    if (!played) return ctx.skip()
    // `as`: the factory's crane, moved.
    const crane = patchedActor(createActor('cameraCrane'), {
      transform: at([10, 0, 0]),
    }) as ActorOf<'cameraCrane'>
    const { where, dispose } = await shot(played, crane, {
      armPitch: [0, 90],
      armYaw: [0, 90],
      armLength: [5, 3],
    })
    // Halfway: raised and swung 45°, four metres long — under its end, 0.15 m down the arm's
    // normal.
    const half = Math.SQRT1_2
    const along = -4 * half - 0.15 * half
    expect(where(1)).toEqual([
      millimetres(10 + along * half),
      millimetres(0.7 + 4 * half - 0.15 * half),
      millimetres(along * half),
    ])
    // At the end: straight up, swung a quarter turn left, three metres long.
    expect(where(2)).toEqual([millimetres(10 - 0.15), 3.7, 0])
    dispose()
  })
})
