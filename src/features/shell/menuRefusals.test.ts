// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { act } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Level } from '@/model/level'
import { NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { emptySequence } from '@/model/sequence'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentId, useFrontDocument } from './documents'
import { runCommand } from './commandRunner'
import { entryUnavailable, runEntry } from './menuRunner'
import { REFUSALS_IN_WORDS } from './menuRefusals'
import { entryLabelKey, menuRows, MENUS, type MenuRowEntry } from './menus'

const rowLabelled = (label: string): MenuRowEntry => {
  const row = MENUS.flatMap(menuRows).find(one => entryLabelKey(one) === label)
  if (!row) throw new Error(`No row ${label}`)
  return row
}

const said = (label: string) => entryUnavailable(rowLabelled(label))

const box = createActor('group')
const group = createActor('group')
const child = { ...createActor('group'), parentId: box.id }

function open(selection: readonly string[] = []) {
  const level: Level = { ...emptyLevel('Scène'), actors: [box, group, child] }
  useLevelStore.setState({ level, selection: [...selection] })
  useFrontDocument.setState({ id: documentId('level', 'Scene.level.json') })
}

beforeAll(async () => {
  registerAllActions()
  await i18n.changeLanguage('fr')
})

beforeEach(() => {
  // A project and a viewport that can answer: only the row's own wait is left to read.
  useProjectStore.setState({ project: { name: 'Essai' } as never, fs: {} as never }) // opaque here
  useEditorStore.setState({ isolation: NOTHING_ISOLATED, piloting: null, gameView: false })
  open()
})

describe('rows that act on the selection, with nothing selected', () => {
  it.each([
    'commands.sceneCut.title',
    'commands.sceneCopy.title',
    'menus.items.duplicate',
    'commands.sceneGroup.title',
    'commands.sceneLockMovement.title',
    'menus.items.delete',
    'commands.sceneSelectSameKind.title',
    'commands.sceneSnapToFloor.title',
    'commands.sceneSnapToView.title',
    'commands.scenePilot.title',
    'commands.sceneIsolate.title',
    'commands.sceneHide.title',
  ])('%s says to select an actor', label => {
    expect(said(label)).toBe('Sélectionnez d’abord un acteur.')
  })

  it('come back with a selection', () => {
    open([box.id])
    for (const label of [
      'commands.sceneCut.title',
      'commands.sceneHide.title',
      'menus.items.delete',
    ])
      expect(said(label)).toBeNull()
  })

  it('Deselect says nothing is selected', () => {
    expect(said('menus.items.deselect')).toBe('Rien n’est sélectionné.')
  })
})

describe('rows that want more than a selection', () => {
  it('Ungroup wants a group', () => {
    const mesh = meshActor('box', 'Boîte')
    useLevelStore.setState({
      level: { ...emptyLevel('Scène'), actors: [mesh, group] },
      selection: [mesh.id],
    })
    expect(said('commands.sceneUngroup.title')).toBe('Sélectionnez d’abord un groupe.')
    useLevelStore.setState({ selection: [group.id] })
    expect(said('commands.sceneUngroup.title')).toBeNull()
  })

  it('Attach wants actors, then their parent', () => {
    const wants = 'Sélectionnez les acteurs, puis le parent en dernier.'
    open([box.id])
    expect(said('commands.sceneAttach.title')).toBe(wants)
    // Already under it: nothing would move.
    open([child.id, box.id])
    expect(said('commands.sceneAttach.title')).toBe(wants)
    open([box.id, group.id])
    expect(said('commands.sceneAttach.title')).toBeNull()
  })

  it('Select children wants an actor that has some', () => {
    const wants = 'Sélectionnez d’abord un acteur qui a des enfants.'
    open([group.id])
    expect(said('commands.sceneSelectChildren.title')).toBe(wants)
    expect(said('commands.sceneSelectDescendants.title')).toBe(wants)
    open([box.id])
    expect(said('commands.sceneSelectChildren.title')).toBeNull()
  })

  // `viewport.isolate` and `viewport.pilot` leave without a selection (`viewActions.ts`).
  it('Isolate and Pilot stay open to leave what they started', () => {
    useEditorStore.setState({
      isolation: { ...NOTHING_ISOLATED, hidden: new Set([box.id]) },
      piloting: box.id,
    })
    expect(said('commands.sceneIsolate.title')).toBeNull()
    expect(said('commands.scenePilot.title')).toBeNull()
  })

  it('Show all says nothing is hidden, until something is', () => {
    expect(said('commands.sceneShowAll.title')).toBe('Rien n’est masqué.')
    useEditorStore.setState({ isolation: { ...NOTHING_ISOLATED, hidden: new Set([box.id]) } })
    expect(said('commands.sceneShowAll.title')).toBeNull()
  })

  it('Paste says what to copy, in the person’s words', () => {
    expect(said('commands.scenePaste.title')).toBe('Copiez d’abord un acteur.')
  })
})

describe('undo and redo', () => {
  it('say there is nothing to take back, until there is', async () => {
    useLevelStore.getState()
    expect(said('menus.items.undo')).toBe('Rien à annuler.')
    expect(said('menus.items.redo')).toBe('Rien à rétablir.')
    act('level.updateActor', { id: box.id, patch: { name: 'Autre' } }, 'ui')
    await vi.waitFor(() => expect(said('menus.items.undo')).toBeNull())
  })
})

describe('rows of the scene on a Level Sequence’s own stage', () => {
  const FILM = 'Sequences/Film.seq.json'
  const carried = () => sequenceDocuments.held(FILM).value.bindings.map(one => one.spawn)

  beforeEach(() => {
    open([box.id])
    // Its tab in front shows a stage of its own: the scene stays edited behind it, unseen.
    sequenceDocuments.hold(FILM, emptySequence('custom', null))
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
  })

  afterEach(() => sequenceDocuments.forget(FILM))

  it.each([
    'commands.sceneCut.title',
    'commands.sceneCopy.title',
    'menus.items.duplicate',
    'commands.sceneGroup.title',
    'menus.items.delete',
    'menus.items.selectAll',
    'commands.sceneSnapToFloor.title',
    'commands.sceneHide.title',
  ])('%s waits on the scene’s tab, saying why', label => {
    expect(said(label)).toBe(i18n.t('sequenceEditor.needs.sceneTab'))
  })

  // A player start, a trigger, a group, an audio volume or a sequence player is a scene's: none is
  // the sequence's own.
  it.each([
    'details.kinds.playerStart',
    'details.kinds.trigger',
    'details.kinds.group',
    'details.kinds.audioVolume',
    'details.kinds.sequencePlayer',
  ])('%s of the Place menu waits on the scene’s tab, saying why', label => {
    expect(said(label)).toBe(i18n.t('sequenceEditor.needs.sceneTab'))
  })

  // What is placed belongs to the world shown: the stage's is the sequence's own.
  it('places what the Place menu adds as the sequence’s own actor, the scene left as it is', async () => {
    const scene = useLevelStore.getState().level
    const cube = rowLabelled('details.shapes.box')
    expect(entryUnavailable(cube)).toBeNull()

    runEntry(cube)

    await vi.waitFor(() => expect(carried()).toHaveLength(1))
    expect(carried()[0]).toMatchObject({ kind: 'mesh', shape: 'box' })
    expect(useLevelStore.getState().level).toBe(scene)
  })
})

describe('rows of a thing inactive elsewhere', () => {
  it('Stop waits on a game', () => {
    expect(said('menus.items.stop')).toBe('Aucun jeu n’est lancé.')
    useEditorStore.setState({ play: 'playing' })
    expect(said('menus.items.stop')).toBeNull()
    useEditorStore.setState({ play: 'editing' })
  })

  it.each(['menus.items.closeProject', 'menus.items.importAssets', 'menus.items.exportProject'])(
    '%s says to open a project',
    label => {
      useProjectStore.setState({ project: null, fs: null })
      expect(said(label)).toBe('Ouvrez d’abord un projet.')
    },
  )

  it.each([
    'menus.items.grid',
    'menus.showFlags.icons',
    'menus.showFlags.volumes',
    'menus.showFlags.bounds',
  ])('%s waits on leaving the Game View, which draws none of them', label => {
    useEditorStore.setState({ gameView: true })
    expect(said(label)).toBe('Quittez d’abord la Vue jeu.')
    useEditorStore.setState({ gameView: false })
    expect(said(label)).toBeNull()
  })

  it('leaves what the Game View still draws', () => {
    useEditorStore.setState({ gameView: true })
    expect(said('menus.showFlags.fog')).toBeNull()
    expect(said('menus.showFlags.postProcess')).toBeNull()
  })
})

describe('a key follows its row', () => {
  it('does nothing while the row is greyed', () => {
    expect(runCommand('scene.delete')).toBe(false)
  })
})

/** Every file the editor ships, as text — read through Vite: `src` has no filesystem. */
const SOURCES: Record<string, string> = import.meta.glob(
  ['../../**/*.ts', '../../**/*.tsx', '!../../**/*.test.ts', '!../../**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
)

describe('the refusals said in words', () => {
  // `refusalInWords` matches the English an action answers to the letter: an action reworded
  // leaves its row saying the English, and nothing else would fail.
  it.each(Object.keys(REFUSALS_IN_WORDS))('%s is still what an action answers', refusal => {
    const spoken = Object.entries(SOURCES).some(
      ([file, source]) => !file.endsWith('menuRefusals.ts') && source.includes(`'${refusal}'`),
    )
    expect(spoken).toBe(true)
  })
})
