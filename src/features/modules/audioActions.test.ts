// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { picksIn, sequenceRows } from '@/engines/timeline/sequenceBandRows'
import { bandPicksIn, keepLivePicks } from '@/features/sequenceEditor/bandPicks'
import { shownSections } from '@/features/settings/sections'
import { setDocumentsApi } from '@/features/shell/documents'
import { entryLabelKey, entryShown, menuRows, MENUS, shownMenus } from '@/features/shell/menus'
import type { PanelState } from '@/features/shell/panels'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { mapCheck } from '@/model/mapCheck'
import { emptySequence } from '@/model/sequence'
import { putAudio } from '@/model/sequenceEdits'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { droppedOnScene } from '@/testing/drop-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { moduleTabs } from './moduleTabs'
import { usesOf } from './moduleUsage'

/**
 * The editor as an agent and a person find it while the project switches the audio off: every
 * action that makes, edits or plays a sound is refused — by its own tag, by the kind it places or
 * edits, by the sequence's audio track —, the rows, the settings page, the sound's tab and the
 * Sequence editor's audio track that do so are gone, and none of the rest is. What the project holds of
 * it stays, and comes back with the module.
 */

const WIND = 'Audio/Wind.wav'
const INTRO = 'Sequences/Intro.seq.json'
const wind: Actor = { ...createActor('ambientSound'), id: 'wind' }
const room: Actor = { ...createActor('audioVolume'), id: 'room' }

/** A project whose word on the modules is `modules`, a sound on its disk. */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({
    project: parsedProject(modules),
    fs: memoryFileSystem({ [WIND]: 'RIFF' }),
  })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The audio module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ audio: false })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [wind, room] })
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('an agent making, editing or playing a sound while the audio is switched off', () => {
  it.each([
    ['level.addActor', { kind: 'ambientSound', patch: { sound: WIND } }],
    ['level.addActor', { kind: 'audioVolume' }],
    ['level.updateActor', { id: 'wind', patch: { volume: 0.5 } }],
    ['level.updateActor', { id: 'room', patch: { priority: 2 } }],
    ['levelSequence.spawn', { path: INTRO, kind: 'ambientSound' }],
    ['levelSequence.addAudio', { path: INTRO, sound: WIND }],
    ['levelSequence.editAudio', { path: INTRO, audioId: 'theme', volume: 0.5 }],
    ['levelSequence.removeAudio', { path: INTRO, audioIds: ['theme'] }],
    ['audio.open', { path: WIND }],
    ['audio.get', { path: WIND }],
    ['audio.undo', { path: WIND }],
    ['sound.setRealtime', { on: true }],
    ['sound.setClass', { group: 'music', volume: 0.5 }],
    ['sound.status', {}],
    ['files.open', { path: WIND }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // A sound stays in the scene: the Outliner renames it and hides it as any other actor.
  it.each([
    ['level.updateActor', { id: 'wind', patch: { name: 'Breeze', visible: false } }],
    ['levelSequence.addTrack', { path: INTRO, actorId: 'wind', property: 'visible' }],
    ['library.list', {}],
  ])('is not refused %s %j, of no module', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('is answered again once the audio is back on', async () => {
    project(undefined)

    expect(await said('level.addActor', { kind: 'ambientSound' })).toBe('')
    expect(await said('level.updateActor', { id: 'wind', patch: { volume: 0.5 } })).toBe('')
    expect(await said('sound.setRealtime', { on: false })).toBe('')
  })

  // ⌘D made the sound `level.addActor` refuses.
  it('duplicates no sound, an actor of no module as ever', async () => {
    const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [wind, crate] })
    selectActors(['wind'])

    expect(await said('level.duplicate', {})).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([wind, crate])
    expect(await said('level.duplicate', { ids: ['crate'] })).toBe('')
  })
})

describe('a sound file dropped on the scene while the audio is off', () => {
  /** What `level.addActor` answered the drop of the sound file. */
  const dropped = () => droppedOnScene({ id: WIND, type: 'audio', name: 'Wind' })

  it('places no Ambient Sound, saying the module is off, and one once it is back', async () => {
    const off = await dropped()
    expect(off.ok ? '' : off.error).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([wind, room])

    project(undefined)
    expect((await dropped()).ok).toBe(true)
    expect(useLevelStore.getState().level?.actors).toHaveLength(3)
  })
})

describe('the rows and pages of the audio while it is off', () => {
  const LEVEL: PanelState = { documentKind: 'level', materialType: null }
  const SILENT: PanelState = { ...LEVEL, modules: { audio: false } }

  // Place › Ambient Sound and Audio Volume, Window › Real-time audio: all gone, back with it.
  it.each(['details.kinds.ambientSound', 'details.kinds.audioVolume', 'menus.items.realtimeAudio'])(
    '%s is gone while the audio is off, and back with it',
    label => {
      const row = MENUS.flatMap(menuRows).find(one => entryLabelKey(one) === label)

      expect(row && entryShown(row, SILENT)).toBe(false)
      expect(row && entryShown(row, LEVEL)).toBe(true)
    },
  )

  it('leaves no Audio heading over nothing in the Place menu', () => {
    const labels = shownMenus(SILENT).flatMap(menu =>
      menu.entries.flatMap(entry => ('label' in entry && entry.label ? [entry.label] : [])),
    )

    expect(labels).not.toContain('menus.items.audio')
  })

  it('lists no Audio page in the settings, and lists it again once the audio is on', () => {
    const ids = (modules: Record<string, boolean> | undefined) =>
      shownSections(modules, null).map(section => section.id)

    expect(ids({ audio: false })).not.toContain('audio')
    expect(ids(undefined)).toContain('audio')
  })

  // The sound's tab is the audio's (`DocumentKindSpec.module`): it closes with it, its file kept.
  it('names a sound’s tab among those that close with the audio, and no other', () => {
    documentsCentre([['audio', WIND]])
    try {
      expect(moduleTabs(['audio'])).toEqual([`audio:${WIND}`])
      expect(moduleTabs(['particles'])).toEqual([])
    } finally {
      setDocumentsApi(null)
    }
  })
})

describe('the Sequence editor’s audio track while the audio is off', () => {
  const theme = putAudio(emptySequence('custom', 'level'), {
    id: 'theme',
    path: 'Audio/Theme.mp3',
    start: 0,
    duration: 1_000_000,
    offset: 0,
    volume: 1,
  })
  const lanes = (modules: Record<string, boolean> | undefined) =>
    sequenceRows(theme, () => null, new Set(), modules).map(row => row.id)

  // Its sounds stay in the sequence: neither shown nor picked, so neither dragged, set nor deleted.
  it('is no row of the band, and none of its sounds stays picked', () => {
    expect(lanes({ audio: false })).not.toContain('audio')
    expect(picksIn(theme, ['audio:theme'], { audio: false })).toEqual([])
    expect(theme.audio).toHaveLength(1)
  })

  it('is a row again, its sound picked, once the audio is back on', () => {
    expect(lanes(undefined)).toContain('audio')
    expect(picksIn(theme, ['audio:theme'], undefined)).toEqual(['audio:theme'])
  })

  // Not a row left out once drawn: none of its sounds is even named.
  it('reads none of its sounds to build the band', () => {
    const read = vi.fn(() => theme.audio)
    // A sequence that tells each read of its sounds.
    const watched = {
      ...theme,
      get audio() {
        return read()
      },
    }

    sequenceRows(watched, () => null, new Set(), { audio: false })

    expect(read).not.toHaveBeenCalled()
  })

  // Auto Key, Shift+click: a write of the pick leaves out none of the sounds picked.
  it('keeps a sound picked through a write of the pick, picked again once the audio is on', () => {
    patchSequenceEditorView(INTRO, { selected: ['audio:theme'] })

    keepLivePicks(INTRO, theme)

    expect(sequenceEditorViewOf(INTRO).selected).toEqual(['audio:theme'])
    expect(bandPicksIn(INTRO, theme)).toEqual([])
    project(undefined)
    expect(bandPicksIn(INTRO, theme)).toEqual(['audio:theme'])
  })
})

describe('Map Check while the audio is off', () => {
  // An Ambient Sound with nothing to play is a fault whose fix, its Details, is not shown.
  it('says nothing of a sound left on nothing, and says it again once the audio is on', () => {
    // A sound placed and not chosen yet.
    const level = { ...emptyLevel('Main'), actors: [wind] }
    const facts = { files: new Set<string>(), materials: new Map() }
    const said = (modules: Record<string, boolean> | undefined) =>
      mapCheck(level, facts, undefined, modules).map(issue => issue.kind)

    expect(said({ audio: false })).toEqual([])
    expect(said(undefined)).toContain('nothingToPlay')
  })
})

describe('what a project uses the audio for', () => {
  // Without it nothing is heard: its actors, the sequences' sounds and the files stay, saved.
  it('counts the Ambient Sounds, the Audio Volumes and the sound files', () => {
    const level = { ...emptyLevel('Main'), actors: [wind, room, { ...wind, id: 'rain' }] }
    const files = [WIND, 'Audio/Rain.ogg', 'Images/Wall.png']

    expect(usesOf('audio', { levels: [level], files })).toEqual([
      { use: 'ambientSounds', count: 2 },
      { use: 'audioVolumes', count: 1 },
      { use: 'soundFiles', count: 2 },
    ])
  })
})
