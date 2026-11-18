// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { cleanup, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { loadEngineSchema } from '@/engine/engineSchema'
import { clipRef, keyRef } from '@/engines/timeline/sequenceBandRows'
import { useViewportClips } from '@/features/animation/viewportClips'
import { DetailsPanel } from '@/features/gui/GuiPanels'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { patchedActor } from '@/model/edits'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import {
  emptySequence,
  type EventThen,
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  type SequenceAnimLane,
  type SequenceAnimSection,
  type SequenceKey,
  type SequenceTrack,
  type TrackKind,
} from '@/model/sequence'
import { newKey } from '@/runtime/sequenceCurve'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from '../actions'
import { sequenceDocuments } from '../sequenceDocuments'

const PATH = 'Sequences/Intro.seq.json'
const crate = { ...meshActor('box', 'Crate'), id: 'crate' }
const OTHER = 'Scenes/Other.scene.json'
const other = emptyLevel('Other')

/** A section of the panel, by the title it wears. */
const section = (title: string) => screen.queryByRole('button', { name: title })

/** A row's control, by its settings-search id. */
const control = (scId: string) => document.querySelector(`[data-sc="field:${scId}"]`)
const greyed = (scId: string) => control(scId)?.getAttribute('aria-disabled') === 'true'
/** What a greyed control tips: the reason first, then what it does. Its spaces, plain. */
const tipOf = (scId: string) =>
  (control(scId)?.getAttribute('data-tooltip-content') ?? '').replace(/ /g, ' ')

beforeAll(() => {
  serveEngineSchema()
  registerActions(SEQUENCE_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  const level = { ...emptyLevel('Main'), actors: [crate] }
  openLevel('Scenes/Main.scene.json', level)
  selectActors([])
  sequenceDocuments.hold(PATH, {
    ...emptySequence('custom', level.id),
    cuts: [{ id: 'cut', cameraId: 'crate', start: 0, duration: 1_000_000 }],
  })
  patchSequenceEditorView(PATH, { selected: [] })
  useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
})

afterEach(() => {
  cleanup()
  sequenceDocuments.forget(PATH)
  useFrontDocument.setState({ id: null })
})

describe('Details with a sequence in front', () => {
  it('shows the sequence’s settings when no actor is selected', () => {
    render(<DetailsPanel />)

    expect(section('Lecture')).not.toBeNull()
    // The sequence stands in front: the scene's own settings wait behind it.
    expect(screen.queryByText('Gravité (m/s²)')).toBeNull()
  })

  // The scene's panels stay offered, and Auto Key keys what Details edits: neither is given up.
  it('keeps the selected actor’s properties under the sequence’s settings', () => {
    selectActors(['crate'])
    render(<DetailsPanel />)

    const playback = section('Lecture')
    const transform = section('Transformation')
    expect(playback).not.toBeNull()
    expect(transform).not.toBeNull()
    if (!playback || !transform) return
    expect(playback.compareDocumentPosition(transform)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  // Its tab on its own stage shows none of the scene's actors: Details edits none of them.
  it('leaves the scene’s selected actor out while its tab shows its own stage', () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    selectActors(['crate'])
    render(<DetailsPanel />)

    expect(section('Lecture')).not.toBeNull()
    expect(section('Transformation')).toBeNull()
  })

  it('adds what the band has picked', () => {
    selectActors(['crate'])
    patchSequenceEditorView(PATH, { selected: [clipRef('cut', 'cut')] })
    render(<DetailsPanel />)

    expect(section('Plan')).not.toBeNull()
    expect(section('Transformation')).not.toBeNull()
  })
})

describe('an actor the sequence carries, picked', () => {
  const ghost = { ...createActor('camera', { name: 'Ghost Cam' }), id: 'ghost' }
  const carrying = (levelId: string | null) =>
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', levelId),
      bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
    })
  const carried = () => sequenceDocuments.held(PATH).value.bindings[0]?.spawn

  afterEach(() => patchSequenceEditorView(PATH, { spawnPicked: null }))

  // As any actor in the reference editor, in the scene's world and on its own stage alike: its
  // template, saved in the sequence, never its place.
  it.each([
    ['the scene its tab shows', () => useLevelStore.getState().level?.id ?? null],
    ['its own stage', () => null],
  ])('is edited in %s, on its template', async (_, levelId) => {
    carrying(levelId())
    patchSequenceEditorView(PATH, { spawnPicked: ghost.id })
    render(<DetailsPanel />)

    expect(section('Caméra')).not.toBeNull()
    expect(section('Transformation')).toBeNull()
    fireEvent.change(screen.getByDisplayValue('Ghost Cam'), { target: { value: 'Hero Cam' } })

    await waitFor(() => expect(carried()?.name).toBe('Hero Cam'))
    expect(useLevelStore.getState().level?.actors).toEqual([crate])
  })
})

describe('what the panel shows of a sequence', () => {
  const SECOND = 1_000_000
  const lamp = { id: 'lamp', actorId: 'crate', name: 'Crate' }
  const label = (text: string) => screen.queryByText(text)

  /** The sequence with one track, its keys at each second, the key at `at` picked. */
  const withTrack = (track: SequenceTrack, at: number) => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', 'scene'),
      bindings: [{ ...lamp, tracks: [track] }],
    })
    patchSequenceEditorView(PATH, { selected: [keyRef(track.id, at * SECOND)] })
    render(<DetailsPanel />)
  }
  const intensity = (...keys: SequenceKey[]): SequenceTrack => ({
    id: 'track',
    ...LIGHT_INTENSITY,
    channels: [{ keys }],
  })

  // What the band has just picked is what the reader came for.
  it('puts what the band has picked above the playback', () => {
    patchSequenceEditorView(PATH, { selected: [clipRef('cut', 'cut')] })
    render(<DetailsPanel />)

    const cut = section('Plan')
    const playback = section('Lecture')
    expect(cut).not.toBeNull()
    expect(playback).not.toBeNull()
    if (!cut || !playback) return
    expect(cut.compareDocumentPosition(playback)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('greys a shot’s camera while there is none to choose, and says what to do', () => {
    patchSequenceEditorView(PATH, { selected: [clipRef('cut', 'cut')] })
    render(<DetailsPanel />)

    expect(greyed('sequenceEditor.camera')).toBe(true)
    expect(tipOf('sequenceEditor.camera')).toContain('caméra')
  })

  // On its own stage no scene's camera can be added: it said to add one to the scene.
  it('says, on its own stage, to add a camera of the sequence’s own', () => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', null),
      cuts: [{ id: 'cut', cameraId: 'gone', start: 0, duration: SECOND }],
    })
    patchSequenceEditorView(PATH, { selected: [clipRef('cut', 'cut')] })
    render(<DetailsPanel />)

    expect(greyed('sequenceEditor.camera')).toBe(true)
    expect(tipOf('sequenceEditor.camera')).toContain('caméra propre à la séquence')
  })

  it('frees it once the sequence carries a camera', () => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', 'scene'),
      cuts: [{ id: 'cut', cameraId: 'crate', start: 0, duration: SECOND }],
      bindings: [{ ...lamp, tracks: [], spawn: createActor('camera') }],
    })
    patchSequenceEditorView(PATH, { selected: [clipRef('cut', 'cut')] })
    render(<DetailsPanel />)

    expect(greyed('sequenceEditor.camera')).toBe(false)
  })

  // How it plays is the Sequence Player's that plays it, in a scene's Details: the file has none.
  it('shows the range, the scene and the rate of the file, and no playback of a game', () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', 'another scene'))
    render(<DetailsPanel />)

    for (const id of [
      'sequenceEditor.start',
      'sequenceEditor.end',
      'sequenceEditor.scene',
      'sequenceEditor.fps',
    ])
      expect(control(id), id).not.toBeNull()
    for (const id of [
      'sequenceEditor.loop',
      'sequenceEditor.playRate',
      'sequenceEditor.playOnStart',
    ])
      expect(control(id), id).toBeNull()
  })

  // The scene it works with is any scene of the project, or none: named as the Content Browser
  // names it, « Aucune » for none.
  it('names the scene the sequence works with, or none', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ 'Scenes/Main.scene.json': '{}' }) })
    render(<DetailsPanel />)
    await waitFor(() => expect(control('sequenceEditor.scene')?.textContent).toBe('Main'))
    cleanup()

    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    render(<DetailsPanel />)
    expect(control('sequenceEditor.scene')?.textContent).toBe('Aucune')
  })

  // Linked to the open scene before it has a file: it acts on that scene, named as its tab is.
  it('names the open scene it works with before that scene has a file', () => {
    useLevelStore.setState({ path: null })
    render(<DetailsPanel />)

    expect(control('sequenceEditor.scene')?.textContent).toBe('Main')
  })

  // A scene that is not open is found by its id among the project's files.
  it('names a scene of the project it works with that is not open', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [OTHER]: JSON.stringify(other) }) })
    sequenceDocuments.hold(PATH, emptySequence('custom', other.id))
    render(<DetailsPanel />)

    await waitFor(() => expect(control('sequenceEditor.scene')?.textContent).toBe('Other'))
  })

  // A link to a scene no file holds any more: the row says so, once the project was looked through.
  it('says when the project no longer holds the scene it works with', async () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', 'lvl-gone'))
    render(<DetailsPanel />)

    await waitFor(() =>
      expect(control('sequenceEditor.scene')?.textContent).toBe('Scène introuvable'),
    )
  })

  it('reads a visibility key as a box to tick', () => {
    withTrack(
      {
        id: 'track',
        property: 'visible',
        channels: [{ keys: [newKey(0, 1, 'constant'), newKey(SECOND, 0, 'constant')] }],
      },
      0,
    )

    expect(screen.getByRole('checkbox', { checked: true })).toBeTruthy()
    expect(screen.queryByRole('spinbutton', { name: 'Visible' })).toBeNull()
  })

  it('moves a colour channel along its rail, from 0 to 1', () => {
    withTrack(
      {
        id: 'track',
        ...LIGHT_COLOR,
        channels: [0.5, 0.5, 0.5].map(value => ({
          keys: [newKey(0, value, 'cubic')],
        })),
      },
      0,
    )

    const sliders = screen.getAllByRole('slider')
    expect(sliders).toHaveLength(3)
    expect(sliders[0]?.getAttribute('max')).toBe('1')
  })

  describe('a key of an engine field', () => {
    /** The value of a key of `kind` at 0, picked, with the engine's table and words on hand. */
    const keyOf = async (kind: TrackKind, value: number) => {
      i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
      await loadEngineSchema()
      withTrack({ id: 'track', ...kind, channels: [{ keys: [newKey(0, value, 'constant')] }] }, 0)
      return control('sequenceEditor.value.value')
    }
    const light = (field: string): TrackKind => ({
      property: 'field',
      target: 'light',
      field,
      type: 'number',
    })

    it('shows an option of a list by the words Details shows it with, a pick keying its rank', async () => {
      const mobility: TrackKind = {
        property: 'field',
        target: 'light',
        field: 'mobility',
        type: 'enum',
        options: ['static', 'stationary', 'movable'],
      }
      const field = await keyOf(mobility, 2)
      if (!(field instanceof HTMLSelectElement)) throw new Error('a list of options')
      expect([...field.options].map(option => option.text)).toEqual([
        'Statique',
        'Stationnaire',
        'Mobile',
      ])
      expect(field.value).toBe('2')
      // A held key: no transition, no slope.
      expect(control('sequenceEditor.interpolation')).toBeNull()
    })

    // Its ends and notch are the engine's own (`keyedSchema`), as Details draws the field.
    it('slides a share between the ends the engine’s table gives', async () => {
      expect((await keyOf(light('diffuseShare'), 0.5))?.getAttribute('max')).toBe('1')
      cleanup()
      expect((await keyOf(light('shadowBias'), 1))?.getAttribute('max')).toBe('4')
    })

    it('types a number with an open end, on the floor its track holds it to', async () => {
      const strength = await keyOf(light('intensity'), 8)
      expect(strength?.getAttribute('aria-valuemin')).toBe('0')
      expect(strength?.hasAttribute('aria-valuemax')).toBe(false)
      cleanup()
      // The engine bounds no lens's angle: no end of the editor's own.
      const lens: TrackKind = { property: 'field', target: 'camera', field: 'fov', type: 'number' }
      const fov = await keyOf(lens, 200)
      expect(fov?.hasAttribute('aria-valuemax')).toBe(false)
      expect(fov?.getAttribute('aria-valuenow')).toBe('200')
    })

    // The label says degrees, as Details shows the angle; the key holds the engine's radians.
    it('shows an angle the engine counts in radians in degrees', async () => {
      const cone = await keyOf(light('innerConeAngle'), Math.PI / 4)
      expect(cone?.getAttribute('aria-valuenow')).toBe('45')
    })

    // Typed at an open end, the key was refused and snapped back; past an open highest, typed on.
    it('keys a step inside an open end typed, and stops at an open highest', async () => {
      const width = await keyOf(light('width'), 2)
      if (!(width instanceof HTMLInputElement)) throw new Error('a number typed')
      fireEvent.change(width, { target: { value: '0' } })
      const keyed = () => {
        const track = sequenceDocuments.held(PATH).value.bindings[0]?.tracks[0]
        return track && 'channels' in track ? track.channels[0]?.keys[0]?.value : undefined
      }
      // Details' own floor of a light's width, as its row stops there.
      await waitFor(() => expect(keyed()).toBe(0.01))
      cleanup()
      const disc = await keyOf(light('angularRadius'), 0.1)
      expect(Number(disc?.getAttribute('max'))).toBeLessThan(90)
    })

    // Drawn by the editor's known range of the field, as its Details row: a sun's few tenths of a
    // degree typed stay, not rounded to whole degrees.
    it('keys a sun’s radius by hundredths of a degree, as Details does', async () => {
      const disc = await keyOf(light('angularRadius'), 0.1)
      if (!(disc instanceof HTMLInputElement)) throw new Error('a number typed')
      expect(Number(disc.getAttribute('aria-valuemax'))).toBeCloseTo(89.95)
      fireEvent.change(disc, { target: { value: '0,27' } })
      fireEvent.blur(disc)
      const keyed = () => {
        const track = sequenceDocuments.held(PATH).value.bindings[0]?.tracks[0]
        return track && 'channels' in track ? track.channels[0]?.keys[0]?.value : undefined
      }
      await waitFor(() => expect(keyed()).toBeCloseTo(0.27 * (Math.PI / 180), 6))
    })
  })

  it('greys the transition of the last key: it waits for a key after it', () => {
    withTrack(intensity(newKey(0, 0, 'cubic'), newKey(SECOND, 1, 'cubic')), 1)

    expect(greyed('sequenceEditor.interpolation')).toBe(true)
    expect(tipOf('sequenceEditor.interpolation')).toContain('après celle-ci')
    expect(greyed('sequenceEditor.tangents')).toBe(false)
  })

  it('frees the transition on a key another follows', () => {
    withTrack(intensity(newKey(0, 0, 'cubic'), newKey(SECOND, 1, 'cubic')), 0)

    expect(greyed('sequenceEditor.interpolation')).toBe(false)
  })

  it('greys the slope mode of a lone key', () => {
    withTrack(intensity(newKey(0, 0, 'cubic')), 0)

    expect(greyed('sequenceEditor.interpolation')).toBe(true)
    expect(greyed('sequenceEditor.tangents')).toBe(true)
  })

  it('greys the slope mode of a straight key, until its transition is a curve', () => {
    withTrack(intensity(newKey(0, 0, 'linear'), newKey(SECOND, 1, 'cubic')), 0)

    expect(greyed('sequenceEditor.tangents')).toBe(true)
    expect(tipOf('sequenceEditor.tangents')).toContain('« Transition » sur « Courbe »')
  })

  // The editor works an auto key's slope out: it is shown, and waits for the mode to change.
  it('greys the slope of an auto key, and says which mode frees it', () => {
    withTrack(intensity(newKey(0, 0, 'cubic'), newKey(SECOND, 1, 'cubic')), 0)

    expect(greyed('sequenceEditor.arrive')).toBe(true)
    expect(tipOf('sequenceEditor.arrive')).toContain('« Mode de pente » sur « Auto »')
  })

  // A manual key has one slope, whichever side it is read from (`editKeys`).
  it('shows a manual key one slope', () => {
    const manual: SequenceKey = { ...newKey(SECOND, 1, 'cubic'), tangentMode: 'user' }
    withTrack(intensity(newKey(0, 0, 'cubic'), manual, newKey(2 * SECOND, 0, 'cubic')), 1)

    expect(greyed('sequenceEditor.arrive')).toBe(false)
    expect(label('Pente (/s)')).not.toBeNull()
    expect(label('Pente avant (/s)')).toBeNull()
    expect(label('Pente après (/s)')).toBeNull()
  })

  it('shows a two-slope key both sides, the one with no key beyond greyed', () => {
    const broken: SequenceKey = { ...newKey(SECOND, 1, 'cubic'), tangentMode: 'break' }
    withTrack(intensity(newKey(0, 0, 'cubic'), broken), 1)

    expect(greyed('sequenceEditor.arrive')).toBe(false)
    expect(greyed('sequenceEditor.leave')).toBe(true)
    expect(tipOf('sequenceEditor.leave')).toContain('après celle-ci')
  })

  it('keeps the rows free for several keys picked: a change goes to all of them', () => {
    const track = intensity(newKey(0, 0, 'cubic'), newKey(SECOND, 1, 'cubic'))
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', 'scene'),
      bindings: [{ ...lamp, tracks: [track] }],
    })
    patchSequenceEditorView(PATH, {
      selected: [keyRef(track.id, SECOND), keyRef(track.id, 0)],
    })
    render(<DetailsPanel />)

    expect(greyed('sequenceEditor.interpolation')).toBe(false)
  })

  describe('an animation block', () => {
    const block = (id: string, from: number, to: number): SequenceAnimSection => ({
      id,
      clip: 'Walk',
      start: from * SECOND,
      duration: (to - from) * SECOND,
      offset: 0,
      playRate: 1,
      loop: false,
      fadeIn: 0,
      fadeOut: 0,
    })
    const pick = (id: string, ...lanes: SequenceAnimLane[]) => {
      sequenceDocuments.hold(PATH, {
        ...emptySequence('custom', 'scene'),
        bindings: [{ ...lamp, tracks: [], animation: { id: 'anim', lanes } }],
      })
      patchSequenceEditorView(PATH, { selected: [clipRef('anim', id)] })
      render(<DetailsPanel />)
    }

    // The engine's track eases a block's weight over the model's own animation: no fade waits.
    it('never greys the fades: each one eases the block’s weight', () => {
      pick('one', { id: 'lane', sections: [block('one', 0, 2), block('other', 2, 4)] })

      expect(greyed('sequenceEditor.animFadeIn')).toBe(false)
      expect(greyed('sequenceEditor.animFadeOut')).toBe(false)
    })

    // Past its clip's end a block plays it again or holds its last pose (the engine's `loop`).
    it('greys the loop of a block that ends inside its clip, and says how to free it', () => {
      useViewportClips.setState({ byActor: { crate: [{ name: 'Walk', duration: 10 }] } })
      pick('one', { id: 'lane', sections: [block('one', 0, 2)] })

      expect(greyed('sequenceEditor.animLoop')).toBe(true)
      expect(tipOf('sequenceEditor.animLoop')).toContain('Durée')
    })

    it('frees the loop of a block that reaches the end of its clip', () => {
      useViewportClips.setState({ byActor: { crate: [{ name: 'Walk', duration: 1 }] } })
      pick('one', { id: 'lane', sections: [block('one', 0, 2)] })

      expect(greyed('sequenceEditor.animLoop')).toBe(false)
    })

    // A motion file's length is not known here: nothing proves the box does nothing.
    it('leaves the loop free while the clip’s length is not known', () => {
      useViewportClips.setState({ byActor: {} })
      pick('one', { id: 'lane', sections: [block('one', 0, 2)] })

      expect(greyed('sequenceEditor.animLoop')).toBe(false)
    })

    it('greys the sub-track while the track has one, and says where to add another', () => {
      pick('one', { id: 'lane', sections: [block('one', 0, 2)] })

      expect(greyed('sequenceEditor.animLane')).toBe(true)
      expect(tipOf('sequenceEditor.animLane')).toContain('sous-piste')
    })

    it('frees it once the track has two', () => {
      pick(
        'one',
        { id: 'lane', sections: [block('one', 0, 2)] },
        { id: 'beside', sections: [block('two', 0, 2)] },
      )

      expect(greyed('sequenceEditor.animLane')).toBe(false)
    })
  })

  // A held track jumps from key to key whatever is asked: neither row means anything there.
  it('leaves the transition out of a held track', () => {
    withTrack(
      {
        id: 'track',
        property: 'visible',
        channels: [{ keys: [newKey(0, 1, 'constant'), newKey(SECOND, 0, 'constant')] }],
      },
      0,
    )

    expect(control('sequenceEditor.interpolation')).toBeNull()
    expect(control('sequenceEditor.tangents')).toBeNull()
  })
})

describe('Details with the scene in front', () => {
  it('shows the actor alone: the sequence’s settings go with its tab', () => {
    selectActors(['crate'])
    useFrontDocument.setState({ id: 'level' })
    render(<DetailsPanel />)

    expect(section('Lecture')).toBeNull()
    expect(section('Transformation')).not.toBeNull()
  })
})

describe('an event picked, and what the game does then', () => {
  const withEvent = (then?: EventThen) => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', 'scene'),
      events: [{ id: 'ev', at: 0, name: 'Door', ...(then ? { then } : {}) }],
    })
    patchSequenceEditorView(PATH, { selected: [clipRef('event', 'ev')] })
    render(<DetailsPanel />)
  }
  const thenOf = () => sequenceDocuments.held(PATH).value.events[0]?.then
  const choose = (scId: string, value: string) => {
    const select = control(scId)
    if (!(select instanceof HTMLSelectElement)) throw new Error(`no choice ${scId}`)
    fireEvent.change(select, { target: { value } })
  }

  it('does nothing at first, and its tip says what it would do', () => {
    withEvent()
    expect(control('sequenceEditor.eventThen')).toHaveValue('nothing')
    // Worn by its name, in Details' column of names.
    const name = screen.getByText('Ensuite').closest('[data-tooltip-content]')
    expect(name?.getAttribute('data-tooltip-content')).toContain('sans code à écrire')
    expect(control('sequenceEditor.eventScene')).toBeNull()
    expect(control('sequenceEditor.eventSequence')).toBeNull()
  })

  it('opens a scene or plays a sequence once chosen, each named next, and does nothing again', async () => {
    withEvent()
    choose('sequenceEditor.eventThen', 'openScene')
    await waitFor(() => expect(thenOf()).toEqual({ kind: 'openScene' }))
    expect(control('sequenceEditor.eventScene')).toHaveTextContent('Aucune : rien ne s’ouvre')
    expect(control('sequenceEditor.eventSequence')).toBeNull()
    choose('sequenceEditor.eventThen', 'playSequence')
    await waitFor(() => expect(thenOf()).toEqual({ kind: 'playSequence' }))
    expect(control('sequenceEditor.eventSequence')).toHaveTextContent('Aucune : ne joue rien')
    expect(control('sequenceEditor.eventScene')).toBeNull()
    choose('sequenceEditor.eventThen', 'nothing')
    await waitFor(() => expect(thenOf()).toBeUndefined())
  })

  it('shows the scene the event takes the player to, and the start they arrive at', () => {
    withEvent({ kind: 'openScene', travel: { scene: OTHER, start: 'Gate' } })
    expect(control('sequenceEditor.eventThen')).toHaveValue('openScene')
    expect(control('sequenceEditor.eventScene')).toHaveTextContent('Other')
    expect(control('sequenceEditor.eventStart')).toHaveValue('Gate')
  })
})

// The reference's Details show a film camera's tracking with the camera selected.
describe('the aim of a sequence’s camera, selected', () => {
  const cam = { ...createActor('camera', { name: 'Cam' }), id: 'cam' }
  const aimOf = () => sequenceDocuments.held(PATH).value.bindings[0]
  const choose = (scId: string, value: string) => {
    const select = control(scId)
    if (!(select instanceof HTMLSelectElement)) throw new Error(`no choice ${scId}`)
    fireEvent.change(select, { target: { value } })
  }

  beforeEach(() => {
    const level = { ...emptyLevel('Main'), actors: [crate, cam] }
    openLevel('Scenes/Main.scene.json', level)
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', level.id),
      bindings: [
        { id: 'b-cam', actorId: cam.id, name: cam.name, tracks: [] },
        { id: 'b-hero', actorId: crate.id, name: 'Hero', tracks: [], player: true },
      ],
    })
  })

  it('shows none for an actor that is no camera', () => {
    selectActors([crate.id])
    render(<DetailsPanel />)
    expect(section('Visée')).toBeNull()
  })

  it('greys where it looks and how far it follows until a binding is chosen, then frees them', async () => {
    selectActors([cam.id])
    render(<DetailsPanel />)
    expect(section('Visée')).not.toBeNull()
    expect(control('sequenceEditor.aimLookAt')).toHaveValue('')
    // Look at, follow and focus on each list the other bindings, the Player binding said so.
    expect(screen.getAllByRole('option', { name: 'Hero (joueur)' })).toHaveLength(3)
    expect(greyed('sequenceEditor.aimSpeed')).toBe(true)
    // Each axis of an offset says what it waits on.
    for (const scId of ['sequenceEditor.aimLookOffset.x', 'sequenceEditor.aimSpeed'])
      expect(tipOf(scId), scId).toContain('dans « Regarder »')
    expect(tipOf('sequenceEditor.aimFollowOffset.y')).toContain('dans « Suivre »')

    choose('sequenceEditor.aimLookAt', 'b-hero')
    await waitFor(() => expect(aimOf()?.lookAt).toEqual({ bindingId: 'b-hero' }))
    expect(greyed('sequenceEditor.aimSpeed')).toBe(false)
    expect(tipOf('sequenceEditor.aimFollowOffset.y')).toContain('dans « Suivre »')
    choose('sequenceEditor.aimLookAt', '')
    await waitFor(() => expect(aimOf()).not.toHaveProperty('lookAt'))
  })

  it('focuses on the binding chosen, the point on it greyed until one is', async () => {
    selectActors([cam.id])
    render(<DetailsPanel />)
    expect(control('sequenceEditor.aimFocusOn')).toHaveValue('')
    expect(greyed('sequenceEditor.aimFocusOffset.y')).toBe(true)
    expect(tipOf('sequenceEditor.aimFocusOffset.y')).toContain('dans « Mise au point sur »')

    choose('sequenceEditor.aimFocusOn', 'b-hero')
    await waitFor(() => expect(aimOf()?.focusOn).toEqual({ bindingId: 'b-hero' }))
    expect(greyed('sequenceEditor.aimFocusOffset.y')).toBe(false)
    choose('sequenceEditor.aimFocusOn', '')
    await waitFor(() => expect(aimOf()).not.toHaveProperty('focusOn'))
  })

  // Seen in a review: two cameras selected, « Visée » aimed the first while Details showed the last.
  it('aims the camera Details shows, the last selected', () => {
    const level = useLevelStore.getState().level
    if (!level) throw new Error('the scene is open')
    const second = { ...createActor('camera', { name: 'Second' }), id: 'second' }
    openLevel('Scenes/Main.scene.json', { ...level, actors: [crate, cam, second] })
    const held = sequenceDocuments.held(PATH).value
    const aiming = { id: 'b-second', actorId: second.id, name: second.name, tracks: [] }
    sequenceDocuments.hold(PATH, {
      ...held,
      bindings: [...held.bindings, { ...aiming, lookAt: { bindingId: 'b-hero' } }],
    })
    selectActors([cam.id, second.id])
    render(<DetailsPanel />)
    expect(control('sequenceEditor.aimLookAt')).toHaveValue('b-hero')
  })

  it('greys the focus of an orthographic camera, which has no lens, saying so', () => {
    const level = useLevelStore.getState().level
    if (!level) throw new Error('the scene is open')
    const flat = patchedActor(cam, { projection: 'orthographic' })
    openLevel('Scenes/Main.scene.json', { ...level, actors: [crate, flat] })
    selectActors([cam.id])
    render(<DetailsPanel />)
    expect(greyed('sequenceEditor.aimFocusOn')).toBe(true)
    expect(tipOf('sequenceEditor.aimFocusOn')).toContain('« Perspective »')
    expect(greyed('sequenceEditor.aimFocusOffset.y')).toBe(true)
    // Where it looks still counts: a flat view still turns.
    expect(greyed('sequenceEditor.aimLookAt')).toBe(false)
  })
})
