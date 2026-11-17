// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { keyRef, picksIn, sequenceRows, tracksOfRow } from '@/engines/timeline/sequenceBandRows'
import { bandPicksIn, keepLivePicks, useCurveTrack } from '@/features/sequenceEditor/bandPicks'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, Level, PostSettings } from '@/model/level'
import {
  CAMERA_FOV,
  emptyChannels,
  emptySequence,
  type Sequence,
  type SequenceBinding,
} from '@/model/sequence'
import { setKeys, trackById } from '@/model/sequenceEdits'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that sets up a
 * bloom, a depth of field — a scene's, a camera's focus and aperture, a sequence's focus or keys of
 * it — is refused while the project switches the effects off, and the picture's other settings and
 * the lens' framing are not. A sequence's track keying a camera's focus is no line of the
 * Sequence editor then, none of its keys picked; the sequence keeps it, keys and all. The engine's
 * `effects` module is named before the engine lists it.
 */

const INTRO = 'Sequences/Intro.seq.json'
const POST: PostSettings = { exposure: 1, bloom: { intensity: 2 }, depthOfField: { aperture: 4 } }
const lens: Actor = { ...createActor('camera'), id: 'lens' }
/** A track keying the camera's focus distance, the effects'. */
const FOCUS = { ...CAMERA_FOV, field: 'focusDistance' }

/** A project whose word on the modules is `modules`. */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem({}) })
}

/**
 * The sequence working with the scene of `levelId`: the lens's binding, its focus (`focus`) keyed
 * at 1 s and its field of view (`fov`) at 2 s, and the hero's binding it may aim at.
 */
function intro(levelId: string): Sequence {
  const lensed: SequenceBinding = {
    id: 'b-lens',
    actorId: 'lens',
    name: 'Lens',
    tracks: [
      { ...FOCUS, id: 'focus', channels: emptyChannels(FOCUS) },
      { ...CAMERA_FOV, id: 'fov', channels: emptyChannels(CAMERA_FOV) },
    ],
  }
  const hero: SequenceBinding = { id: 'b-hero', actorId: 'hero', name: 'Hero', tracks: [] }
  const bare = { ...emptySequence('custom', levelId), bindings: [lensed, hero] }
  return setKeys(setKeys(bare, 'focus', SECOND, [3]), 'fov', 2 * SECOND, [50])
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The effects module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

/** The sequence as the editor holds it now. */
const held = (): Sequence => sequenceDocuments.held(INTRO).value

/** What an action could write: the scene, the sequence and the Sequence editor's pick. */
const written = () => ({
  level: useLevelStore.getState().level,
  sequence: held(),
  picked: sequenceEditorViewOf(INTRO).selected,
})

/** The key of track `trackId` at 1 s (the focus') or 2 s (the field of view's), as asked. */
const keyOf = (trackId: string) => [{ trackId, time: trackId === 'focus' ? 1 : 2 }]

beforeAll(async () => {
  // A field track is made from the engine's schema, as the editor fetches it.
  await serveEngineSchema()
  registerAllActions()
})

beforeEach(() => {
  project({ effects: false })
  const level: Level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', {
    ...level,
    settings: { ...level.settings, post: POST },
    actors: [lens],
  })
  sequenceDocuments.hold(INTRO, intro(level.id))
})

afterEach(() => {
  patchSequenceEditorView(INTRO, { selected: [] })
  sequenceDocuments.forget(INTRO)
  useProjectStore.setState({ project: null, fs: null })
})

describe('an agent setting up a post effect while the project switches the effects off', () => {
  it.each([
    ['level.updateSettings', { post: { ...POST, bloom: { intensity: 3 } } }],
    ['level.updateSettings', { post: { ...POST, depthOfField: { aperture: 2 } } }],
    // Taken away, the bloom the scene saved would be lost.
    ['level.updateSettings', { post: { exposure: 1, depthOfField: { aperture: 4 } } }],
    ['level.updateActor', { id: 'lens', patch: { cine: { aperture: 2.8 } } }],
    ['level.updateActor', { id: 'lens', patch: { cine: { focusMethod: 'manual' } } }],
    ['level.updateActor', { id: 'lens', patch: { focusActor: 'lens', focusPlane: true } }],
    ['level.addActor', { kind: 'camera', patch: { cine: { focusDistance: 3 } } }],
    ['levelSequence.aim', { path: INTRO, bindingId: 'b-lens', focusOn: { bindingId: 'b-hero' } }],
    [
      'levelSequence.addTrack',
      { path: INTRO, actorId: 'lens', target: 'camera', field: 'aperture' },
    ],
    [
      'levelSequence.addKey',
      { path: INTRO, actorIds: ['lens'], property: { target: 'camera', field: 'focusDistance' } },
    ],
    // A track the sequence holds already: its keys and settings kept as they are, unseen.
    ['levelSequence.moveKeys', { path: INTRO, keys: keyOf('focus'), by: 1 }],
    ['levelSequence.editKeys', { path: INTRO, keys: keyOf('focus'), interpolation: 'linear' }],
    ['levelSequence.removeKeys', { path: INTRO, keys: keyOf('focus') }],
    ['levelSequence.trackSettings', { path: INTRO, trackId: 'focus', completion: 'keep' }],
    ['levelSequence.removeTrack', { path: INTRO, trackIds: ['focus'] }],
    ['levelSequence.selectKeys', { path: INTRO, keys: keyOf('focus') }],
  ])('is refused %s %j, told where it comes back, nothing written', async (name, input) => {
    const before = written()

    expect(await said(name, input)).toMatch(OFF)
    expect(written()).toEqual(before)
  })

  // The picture's exposure, curve and vignette, a lens' framing, a camera's look: no module's.
  it.each([
    ['level.updateSettings', { post: { ...POST, exposure: 2, vignette: 0.2 } }],
    ['level.updateActor', { id: 'lens', patch: { cine: { focalLength: 35 } } }],
    ['level.updateActor', { id: 'lens', patch: { name: 'Wide', fov: 60 } }],
    ['levelSequence.aim', { path: INTRO, bindingId: 'b-lens', lookAt: { bindingId: 'b-hero' } }],
    [
      'levelSequence.addTrack',
      { path: INTRO, actorId: 'lens', target: 'camera', field: 'focalLength' },
    ],
    ['levelSequence.moveKeys', { path: INTRO, keys: keyOf('fov'), by: 1 }],
    ['levelSequence.editKeys', { path: INTRO, keys: keyOf('fov'), interpolation: 'linear' }],
    ['levelSequence.removeKeys', { path: INTRO, keys: keyOf('fov') }],
    ['levelSequence.trackSettings', { path: INTRO, trackId: 'fov', completion: 'keep' }],
    ['levelSequence.removeTrack', { path: INTRO, trackIds: ['fov'] }],
    ['levelSequence.selectKeys', { path: INTRO, keys: keyOf('fov') }],
  ])('runs %s %j, of no module switched off', async (name, input) => {
    expect(await said(name, input)).toBe('')
  })

  it('keeps a bloom beside an exposure moved, and writes it once the effects are on', async () => {
    expect(await said('level.updateSettings', { post: { ...POST, exposure: 2 } })).toBe('')
    expect(useLevelStore.getState().level?.settings.post).toEqual({ ...POST, exposure: 2 })

    project(undefined)
    const brighter = { ...POST, bloom: { intensity: 3 } }
    expect(await said('level.updateSettings', { post: brighter })).toBe('')
    expect(useLevelStore.getState().level?.settings.post).toEqual(brighter)
    const aperture = { id: 'lens', patch: { cine: { aperture: 2.8 } } }
    expect(await said('level.updateActor', aperture)).toBe('')
  })

  it('moves the keys of a camera’s focus again once the effects are on', async () => {
    project(undefined)
    const move = { path: INTRO, keys: keyOf('focus'), by: 1 }

    expect(await said('levelSequence.moveKeys', move)).toBe('')
    const keys = trackById(held(), 'focus')?.track.channels[0]?.keys.map(key => key.time)
    expect(keys).toEqual([2 * SECOND])
  })
})

describe('the Sequence editor’s track of a camera’s focus while the effects are off', () => {
  /** The band of the sequence, the lens's binding unfolded, under the project's word `modules`. */
  const band = (modules: Record<string, boolean> | undefined) =>
    sequenceRows(held(), () => 'Lens', new Set(['b-lens']), modules)

  // Its keys stay in the sequence: neither shown nor picked, so neither dragged, set nor deleted.
  it('is no line of the band, nor are its keys its binding’s, both back with the effects', () => {
    const off = band({ effects: false })
    const binding = off.find(row => row.id === 'b-lens')

    expect(off.map(row => row.id)).not.toContain('focus')
    expect(off.map(row => row.id)).toContain('fov')
    expect(binding && binding.kind === 'binding' ? binding.keys : null).toEqual([2 * SECOND])
    expect(binding && tracksOfRow(binding).map(track => track.id)).toEqual(['fov'])
    expect(band(undefined).map(row => row.id)).toContain('focus')
  })

  // Auto Key, Shift+click: a write of the pick leaves out none of the keys picked.
  it('keeps its key picked through a write, read by none until the effects are on', () => {
    const focus = keyRef('focus', SECOND)
    patchSequenceEditorView(INTRO, { selected: [focus] })

    keepLivePicks(INTRO, held())

    expect(sequenceEditorViewOf(INTRO).selected).toEqual([focus])
    expect(picksIn(held(), [focus], { effects: false })).toEqual([])
    expect(bandPicksIn(INTRO, held())).toEqual([])
    project(undefined)
    expect(bandPicksIn(INTRO, held())).toEqual([focus])
  })

  it('is no curve of the Curve Editor while its key is picked, one once the effects are on', () => {
    patchSequenceEditorView(INTRO, { selected: [keyRef('focus', SECOND)] })
    // Read once: the hook renders again as the test's reset closes the sequence.
    const sequence = held()
    const { result } = renderHook(() => useCurveTrack(INTRO, sequence))

    expect(result.current).toBeNull()
    act(() => project(undefined))
    expect(result.current?.id).toBe('focus')
  })
})
