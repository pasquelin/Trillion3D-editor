// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { cleanup, fireEvent, render, waitFor } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FIELD_ROW } from '@/components/panelStyles'
import { registerActions } from '@/core/actions/registry'
import { DetailsPanel } from '@/features/gui/GuiPanels'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { at, createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence, LIGHT_INTENSITY, trackKey, type SequenceTrack } from '@/model/sequence'
import { newKey } from '@/runtime/sequenceCurve'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequencerView } from '@/stores/sequencer'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from '../actions'
import { sequenceDocuments } from '../sequenceDocuments'

const PATH = 'Sequences/Intro.seq.json'
const SECOND = 1_000_000
// `as`: `createActor` answers the union; this one is asked for a light.
const lamp = { ...(createActor('light', { name: 'Lamp' }) as ActorOf<'light'>), id: 'lamp' }
const STATES = ['none', 'animated', 'keyed']

/** The key button at the end of the row of `scId` — its line (`FIELD_ROW`), or the vector's line
 *  an axis sits in —, and the state it shows, by its words. */
function keyOf(scId: string) {
  const labels = STATES.map(state => i18n.t(`sequencer.fieldKey.${state}`))
  const line = `[class*="${FIELD_ROW.split(' ')[1]}"]`
  const keyIn = (row: Element) =>
    [...row.querySelectorAll('button')].find(one =>
      labels.includes(one.getAttribute('aria-label') ?? ''),
    )
  let row = document.querySelector(`[data-sc="field:${scId}"]`)?.closest(line)
  while (row && !keyIn(row)) row = row.parentElement?.closest(line)
  const button = row && keyIn(row)
  if (!button) return null
  return { button, state: STATES[labels.indexOf(button.getAttribute('aria-label') ?? '')] }
}

/** The lamp's tracks in the sequence held now. */
const tracksOfLamp = () =>
  sequenceDocuments.held(PATH).value.bindings.find(one => one.actorId === lamp.id)?.tracks ?? []

const intensityKeyedAt1s: SequenceTrack = {
  id: 'track',
  ...LIGHT_INTENSITY,
  channels: [{ keys: [newKey(SECOND, 8, 'cubic')] }],
}

beforeAll(async () => {
  await serveEngineSchema()
  registerActions(SEQUENCE_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [lamp] })
  selectActors([lamp.id])
  patchSequencerView(PATH, { selected: [], playhead: 0, spawnPicked: null })
  useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
})

afterEach(() => {
  cleanup()
  sequenceDocuments.forget(PATH)
  useFrontDocument.setState({ id: null })
})

const levelId = () => useLevelStore.getState().level?.id ?? null

describe('the key of a Details row, a sequence in front', () => {
  it('shows none while no sequence’s tab is in front', () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', levelId()))
    useFrontDocument.setState({ id: null })
    render(<DetailsPanel />)

    expect(document.querySelector('[data-sc="field:light.intensity"]')).not.toBeNull()
    expect(keyOf('light.intensity')).toBeNull()
  })

  // The reference Details' key: not animated, animated with no key at the head, keyed there.
  it('says whether the setting is animated, and whether a key stands at the head', () => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', levelId()),
      bindings: [{ id: 'b', actorId: lamp.id, name: lamp.name, tracks: [intensityKeyedAt1s] }],
    })
    render(<DetailsPanel />)

    expect(keyOf('light.intensity')?.state).toBe('animated')
    expect(keyOf('light.color')?.state).toBe('none')
    // The light's kind is no setting a track keys.
    expect(keyOf('light.light')).toBeNull()

    patchSequencerView(PATH, { playhead: SECOND })
    return waitFor(() => {
      expect(keyOf('light.intensity')?.state).toBe('keyed')
      expect(keyOf('light.intensity')?.button.getAttribute('aria-pressed')).toBe('true')
    })
  })

  it('keys the setting at the head, binding the actor and making its track', async () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', levelId()))
    patchSequencerView(PATH, { playhead: SECOND })
    render(<DetailsPanel />)

    const key = keyOf('light.intensity')
    expect(key?.state).toBe('none')
    if (key) fireEvent.click(key.button)

    await waitFor(() => expect(keyOf('light.intensity')?.state).toBe('keyed'))
    const track = tracksOfLamp().find(one => trackKey(one) === 'light.intensity')
    expect(track?.channels[0]?.keys.map(one => [one.time, one.value])).toEqual([
      [SECOND, lamp.intensity],
    ])
  })

  // A row the engine's table draws, as one the studio models.
  it('keys an engine row of the actor', async () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', levelId()))
    render(<DetailsPanel />)

    const key = keyOf('details.light.light.useTemperature')
    expect(key?.state).toBe('none')
    if (key) fireEvent.click(key.button)

    await waitFor(() => expect(tracksOfLamp().map(trackKey)).toEqual(['light.useTemperature']))
  })

  // Its tab on its own stage, Details edits only what the sequence carries.
  it('shows none on an actor of the scene the sequence’s tab does not show', () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    render(<DetailsPanel />)

    expect(keyOf('light.intensity')).toBeNull()
  })

  it('keys a setting of an actor the sequence carries, on its own stage', async () => {
    const ghost = { ...createActor('camera', { name: 'Ghost' }), id: 'ghost' }
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', null),
      bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
    })
    patchSequencerView(PATH, { spawnPicked: ghost.id })
    render(<DetailsPanel />)

    const key = keyOf('camera.fov')
    expect(key?.state).toBe('none')
    if (key) fireEvent.click(key.button)

    await waitFor(() => expect(keyOf('camera.fov')?.state).toBe('keyed'))
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    expect(tracks.map(trackKey)).toEqual(['camera.fov'])
  })

  // A rig's own setting keys its own track, from the row that shows it.
  it('keys a crane’s arm from its row, its locks keying nothing', async () => {
    // `as`: `createActor` answers the union; this one is asked for a crane.
    const crane = { ...(createActor('cameraCrane') as ActorOf<'cameraCrane'>), id: 'crane' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crane] })
    selectActors([crane.id])
    sequenceDocuments.hold(PATH, emptySequence('custom', levelId()))
    patchSequencerView(PATH, { playhead: SECOND })
    render(<DetailsPanel />)

    expect(keyOf('cameraCrane.lockMountPitch')).toBeNull()
    const key = keyOf('cameraCrane.armLength')
    expect(key?.state).toBe('none')
    if (key) fireEvent.click(key.button)

    await waitFor(() => expect(keyOf('cameraCrane.armLength')?.state).toBe('keyed'))
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    expect(tracks.map(trackKey)).toEqual(['armLength'])
    expect(tracks[0]?.channels[0]?.keys.map(one => [one.time, one.value])).toEqual([[SECOND, 5]])
    expect(keyOf('cameraCrane.armPitch')?.state).toBe('none')
  })

  // A place and a turn: each row its three channels of the transform track, the others untouched.
  it('keys a Transform row’s own three channels', async () => {
    const placed = { ...lamp, transform: at([1, 2, 3]) }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [placed] })
    selectActors([lamp.id])
    sequenceDocuments.hold(PATH, emptySequence('custom', levelId()))
    patchSequencerView(PATH, { playhead: SECOND })
    render(<DetailsPanel />)

    const key = keyOf('transform.position.x')
    expect(key?.state).toBe('none')
    if (key) fireEvent.click(key.button)

    await waitFor(() => expect(keyOf('transform.position.x')?.state).toBe('keyed'))
    expect(keyOf('transform.rotation.x')?.state).toBe('none')
    const track = tracksOfLamp().find(one => one.property === 'transform')
    expect(track?.channels.map(channel => channel.keys.map(one => one.value))).toEqual([
      [1],
      [2],
      [3],
      [],
      [],
      [],
      [],
      [],
      [],
    ])
  })
})
