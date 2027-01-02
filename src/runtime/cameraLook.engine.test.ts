import type {
  Camera,
  Completion,
  Object3D,
  Sequence as EngineSequence,
  SequenceSpec,
} from 'trillion3d'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { createActor, newId } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence, type Sequence, type TrackKind } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { testEngine } from '@/testing/engine-fixtures'
import schemaText from '../../public/engine/schema.json?raw'
import { createBlendCamera } from './cutBlend'
import { applyLens, lensOf } from './lens'
import { createCutCameras } from './sequenceCameras'
import { composeSequence } from './sequenceCompose'
import { specOf } from './sequenceSpec'

/**
 * A camera's look keyed by a sequence (field tracks of target `post`), on the engine's own sequence
 * player and cameras: each keyed field reaches the camera's post-process as the head plays, taken
 * whole once a frame, and a blend between two shots carries the look across.
 */

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

const camera = (patch: Partial<ActorOf<'camera'>> = {}): ActorOf<'camera'> => {
  const made = createActor('camera')
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, ...patch }
}

/** The track of `field` of a camera's look, as « + Track » makes it. */
function lookKind(field: string): TrackKind {
  const { property } = schema.cameraPostProcess[field] ?? {}
  if (!property) throw new Error(`no field ${field} of a camera's post-process`)
  if (property.enum)
    return {
      property: 'field',
      target: 'post',
      field,
      type: 'enum',
      options: property.enum.map(String),
    }
  const type = property.type === 'boolean' ? 'bool' : 'number'
  return { property: 'field', target: 'post', field, type }
}

/** `sequence` with `kind` of `actor` keyed from `from` at 0 s to `to` at 2 s. */
function keyed(
  sequence: Sequence,
  actor: ActorOf<'camera'>,
  kind: TrackKind,
  from: number,
  to: number,
) {
  const made = ensureTrack(sequence, actor, kind, newId)
  const first = setKeys(made.sequence, made.trackId, 0, [from], 'linear')
  return setKeys(first, made.trackId, 2 * SECOND, [to], 'linear')
}

/** The engine's own sequence player, read from the engine checkout (the tests skip without it). */
let played: ((spec: SequenceSpec) => EngineSequence) | null = null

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
  const { createSequence, Object3D: Root } = { ...tracks, ...object } as {
    createSequence: (root: Object3D, spec: SequenceSpec) => EngineSequence
    Object3D: new () => Object3D
  }
  played = spec => createSequence(new Root(), spec)
}, 60_000)

/** `sequence` made on the engine for `actor` standing at the origin, and its cut camera. */
async function playedOn(sequence: Sequence, actor: ActorOf<'camera'>, completion: Completion) {
  const play = played
  if (!play) return null
  const composed = composeSequence(sequence, () => null)
  const bound = (id: string) =>
    id === actor.id ? { actor, object: testEngine.object.group() } : null
  const cameras = createCutCameras(testEngine, bound, composed)
  const spec = await specOf(composed, {
    bound,
    camera: id => cameras.camera(id),
    completion,
    model: () => null,
    voice: () => null,
  })
  const eye = cameras.camera(actor.id)
  if (!eye) throw new Error('a cut camera for the camera actor')
  return { sequence: play(spec), eye, follow: () => cameras.follow(eye) }
}

describe("a sequence's keys of a camera's look", () => {
  it("reach the camera's post-process as the head plays, beside what it sets of its own", async ctx => {
    const lens = camera({ postProcess: { sharpness: 2 } })
    const vignette = keyed(emptySequence('custom', 'lvl'), lens, lookKind('vignette'), 0, 1)
    const sequence = keyed(vignette, lens, lookKind('colorSaturationMaster'), 1, 0)
    const made = await playedOn(sequence, lens, 'keep')
    if (!made) return ctx.skip()

    made.sequence.seek(1)
    made.follow()
    expect(made.eye.postProcessSettings?.vignette).toBeCloseTo(0.5)
    expect(made.eye.postProcessSettings?.colorSaturationMaster).toBeCloseTo(0.5)
    expect(made.eye.postProcessSettings?.sharpness).toBe(2)
    made.sequence.seek(2)
    made.follow()
    expect(made.eye.postProcessSettings).toMatchObject({ vignette: 1, colorSaturationMaster: 0 })
    made.sequence.dispose()
  })

  it('is taken whole once a frame, and only where a keyed value changed', async ctx => {
    const lens = camera()
    const vignette = keyed(emptySequence('custom', 'lvl'), lens, lookKind('vignette'), 0, 1)
    const made = await playedOn(
      keyed(vignette, lens, lookKind('colorSaturationMaster'), 1, 0),
      lens,
      'keep',
    )
    if (!made) return ctx.skip()
    const taken = vi.spyOn(made.eye, 'postProcessSettings', 'set')

    made.sequence.seek(1)
    made.follow()
    made.follow()
    expect(taken).toHaveBeenCalledTimes(1)
    made.sequence.seek(1)
    made.follow()
    expect(taken).toHaveBeenCalledTimes(1)
    made.sequence.dispose()
  })

  it('keys an option and a flag, and gives the fields it found unset back to the world', async ctx => {
    const lens = camera()
    const options = lookKind('tonemappingMethod')
    const ranked = keyed(emptySequence('custom', 'lvl'), lens, options, 0, 1)
    const made = await playedOn(
      keyed(ranked, lens, lookKind('exposureApplyPhysicalCamera'), 0, 1),
      lens,
      'restore',
    )
    if (!made) return ctx.skip()

    made.sequence.seek(0.5)
    made.follow()
    expect(made.eye.postProcessSettings).toMatchObject({
      tonemappingMethod: 'filmic',
      exposureApplyPhysicalCamera: false,
    })
    made.sequence.seek(2)
    made.follow()
    expect(made.eye.postProcessSettings).toMatchObject({
      tonemappingMethod: 'standardAces',
      exposureApplyPhysicalCamera: true,
    })
    made.sequence.stop()
    made.follow()
    expect(made.eye.postProcessSettings).toBeNull()
    made.sequence.dispose()
  })
})

/** A cut camera wearing `actor`'s lens and look. */
function shot(actor: ActorOf<'camera'>): Camera {
  const eye = testEngine.camera.perspective()
  applyLens(eye, lensOf(actor))
  return eye
}

describe("a blend between two shots' looks", () => {
  const blender = createBlendCamera(testEngine)
  const looked = shot(camera({ postProcess: { vignette: 1 }, postProcessWeight: 0.8 }))
  const bare = shot(camera())

  it("fades one shot's look in or out where the other has none, the nearer's whole else", () => {
    const coming = blender.pose(bare, looked, 0.25)
    expect(coming.postProcessSettings?.vignette).toBe(1)
    expect(coming.postProcessBlendWeight).toBeCloseTo(0.2)
    const leaving = blender.pose(looked, bare, 0.25)
    expect(leaving.postProcessBlendWeight).toBeCloseTo(0.6)
    // Two looks of their own: one look a camera, the engine lays none under the other.
    const other = shot(camera({ postProcess: { vignette: 0 } }))
    expect(blender.pose(looked, other, 0.25).postProcessSettings?.vignette).toBe(1)
    const near = blender.pose(looked, other, 0.75)
    expect(near.postProcessSettings?.vignette).toBe(0)
    expect(near.postProcessBlendWeight).toBe(1)
  })
})
