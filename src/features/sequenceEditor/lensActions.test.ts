// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { Engine } from '@/engine/loadEngine'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, useSequenceEditor } from '@/stores/sequenceEditor'
import '@/testing/engine-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { SEQUENCE_ACTIONS } from './actions'

/**
 * The actions that read a lens on paper, in the gap between the engine and its film camera — a
 * project just opened, the animation just switched back on —: each waits for the film camera
 * first. Its fetch is counted (`asked`); until it lands the camera reads as not in (`loaded`).
 */
const cine = vi.hoisted(() => ({ loaded: true, asked: 0 }))
vi.mock('@/engine/loadEngine', async importOriginal => {
  const actual = await importOriginal<typeof import('@/engine/loadEngine')>()
  return {
    ...actual,
    cineLoaded: () => cine.loaded && actual.cineLoaded(),
    filmCamera: () => {
      if (!cine.loaded) throw new Error('The film camera is not loaded')
      return actual.filmCamera()
    },
    loadFilmCamera: async (engine: Engine) => {
      cine.asked += 1
      await actual.loadFilmCamera(engine)
      cine.loaded = true
    },
  }
})

/** The main camera, its lens naming a focal length: its moves key that, the engine's sum. */
const made = createActor('camera', { name: 'Main' })
const lens: Actor =
  made.kind === 'camera' ? { ...made, main: true, cine: { focalLength: 50 } } : made
/** A camera whose lens names nothing: its focal length is the engine's, worked out of its field. */
const side = createActor('camera', { name: 'Side' })
const crate = createActor('mesh', { name: 'Crate' })

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

/** A field as `levelSequence.fields` answers it. */
type FieldRead = { target: string; field: string; value: (number | null)[] }
/** A sequence as `levelSequence.get` answers it, read for its tracks' keys. */
type SequenceRead = {
  bindings: {
    actorId: string
    tracks: { field?: string; channels: { keys: { value: number }[] }[] }[]
  }[]
}

/** A blank sequence, `scene` null for one on its own stage: its path. */
async function blank(scene?: null): Promise<string> {
  const input = { template: 'custom', open: false, scene }
  // `as`: `levelSequence.create` answers the path it wrote.
  const { path } = (await ok('levelSequence.create', input)) as { path: string }
  return path
}

/** What `levelSequence.fields` says the actor `id` holds in its lens's `field`, film camera in. */
async function heldIn(path: string, id: string, field: string): Promise<number | null> {
  // `as`: the answer of `levelSequence.fields`, read for one field.
  const read = (await ok('levelSequence.fields', { path, actorIds: [id] })) as {
    actors: { fields: FieldRead[] }[]
  }
  return read.actors[0]?.fields.find(one => one.field === field)?.value[0] ?? null
}

/** The fields the tracks of the binding of `id` key, with their keys' values. */
async function keyedOf(path: string, id: string): Promise<[string, number[]][]> {
  // `as`: as above, the sequence it holds.
  const { sequence } = (await ok('levelSequence.get', { path })) as { sequence: SequenceRead }
  const tracks = sequence.bindings.find(one => one.actorId === id)?.tracks ?? []
  return tracks.flatMap((track): [string, number[]][] =>
    track.field ? [[track.field, track.channels[0]?.keys.map(key => key.value) ?? []]] : [],
  )
}

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [lens, side, crate]))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
  cine.loaded = false
  cine.asked = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  useSequenceEditor.setState({ previewing: null })
  cine.loaded = true
})

describe('an action reading a lens before the film camera is in', () => {
  // « The film camera is not loaded »: a zoom template on a camera naming its focal length.
  it('makes a template keying a focal length once the film camera is in', async () => {
    // `as`: `levelSequence.create` answers the sequence it wrote.
    const created = (await ok('levelSequence.create', { template: 'crashZoom', open: false })) as {
      sequence: SequenceRead
    }

    expect(cine.asked).toBe(1)
    const tracks = created.sequence.bindings.find(one => one.actorId === lens.id)?.tracks ?? []
    expect(tracks.map(track => track.field)).toContain('focalLength')
  })

  // A lens field the camera names none of read as unknown, silently: listed as nothing, keyed at
  // the field's default rather than what the camera draws.
  it('lists and keys what a camera’s lens holds, worked out by the film camera', async () => {
    const path = await blank()
    cine.loaded = false
    const focal = await heldIn(path, side.id, 'focalLength')
    expect(focal).toEqual(expect.any(Number))

    cine.loaded = false
    const property = { target: 'camera', field: 'focalLength' }
    await ok('levelSequence.addKey', { path, actorIds: [side.id], property, time: 0 })
    expect(await keyedOf(path, side.id)).toEqual([['focalLength', [focal]]])
  })

  // Auto Key weighs an edit against what the lens held before: unknown, a value set to what the
  // camera already held was keyed as a change.
  it('keys no edit of a carried camera’s lens that leaves it as it was', async () => {
    const path = await blank(null)
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const aperture = await heldIn(path, actorId, 'aperture')
    useSequenceEditor.setState({ previewing: path })
    patchSequenceEditorView(path, { autoKey: true, playhead: 1_000_000 })

    cine.loaded = false
    const patch = { cine: { aperture } }
    await ok('levelSequence.updateSpawn', { path, actorId, patch })
    expect(await keyedOf(path, actorId)).toEqual([])
  })
})
