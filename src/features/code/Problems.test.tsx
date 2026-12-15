// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { z } from 'zod'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { InputMap } from '@shared/domain/inputMap'
import type { UiClick } from '@shared/domain/ui'
import { newUiDocument, newUiElement, uiPayload } from '@shared/domain/uiDocument'
import { actionNamed, defineAction, registerActions } from '@/core/actions/registry'
import { patchedActor } from '@/model/edits'
import { at, createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import type { Project } from '@/model/project'
import { emptySequence } from '@/model/sequence'
import { putEvent } from '@/model/sequenceEdits'
import { INPUT_MAP_VERSION } from '@/runtime/inputMap'
import { reliefLayer } from '@/shared/domain/world'
import { closeLevel, openLevel } from '@/stores/level'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { useCodeProblems } from './codeProblems'
import { Problems } from './Problems'

const map = (id: string): InputMap => ({
  version: INPUT_MAP_VERSION,
  id,
  priority: 0,
  defaultActive: true,
  actions: [{ id: 'move', kind: 'axis2', bindings: [] }],
})

const project = (...maps: InputMap[]) =>
  useProjectStore.setState({
    fs: watchedFileSystem(
      memoryFileSystem(
        Object.fromEntries(maps.map(one => [`Controls/${one.id}.input.json`, JSON.stringify(one)])),
      ),
    ),
  })

/** What a click asked `files.open` and `level.select` for: the editor's own actions are not the
 *  subject here. */
const opened: string[] = []
const selected: string[][] = []
/** The panels a row showed (`editor.showPanel`). */
const shown: string[] = []
/** The interfaces a row opened (`gui.open`), and the elements it selected there (`gui.select`). */
const interfaces: string[] = []
const elements: string[][] = []

beforeAll(() => {
  if (actionNamed('files.open')) return
  registerActions([
    defineAction({
      name: 'files.open',
      title: 'actions.files.open',
      description: 'Records the path a row opens.',
      input: z.object({ path: z.string() }),
      risk: 'read',
      run: ({ path }) => void opened.push(path),
    }),
    defineAction({
      name: 'level.select',
      title: 'actions.level.select',
      description: 'Records the actors a row selects.',
      input: z.object({ ids: z.array(z.string()) }),
      risk: 'read',
      run: ({ ids }) => void selected.push(ids),
    }),
    defineAction({
      name: 'editor.showPanel',
      title: 'actions.editor.showPanel',
      description: 'Records the panel a row shows.',
      input: z.object({ panel: z.string() }),
      risk: 'read',
      run: ({ panel }) => void shown.push(panel),
    }),
    defineAction({
      name: 'gui.open',
      title: 'actions.gui.open',
      description: 'Records the interface a row opens.',
      input: z.object({ path: z.string() }),
      risk: 'read',
      run: ({ path }) => void interfaces.push(path),
    }),
    defineAction({
      name: 'gui.select',
      title: 'actions.gui.select',
      description: 'Records the elements a row selects.',
      input: z.object({ path: z.string(), ids: z.array(z.string()) }),
      risk: 'read',
      run: ({ ids }) => void elements.push(ids),
    }),
  ])
})

// A project file is read through `editorAssets.read`, which imports the documents' kinds when it
// first reads — a graph reaching every feature, seconds to load on a busy machine. Loaded here, a
// row is awaited for what the panel does, not for that first import.
beforeAll(async () => {
  await import('@/features/document/documentKinds')
}, 30_000)

afterEach(() => {
  opened.length = 0
  selected.length = 0
  shown.length = 0
  interfaces.length = 0
  elements.length = 0
  closeLevel()
  useProjectStore.setState({ fs: null, filesRevision: 0, project: null })
  useCodeProblems.setState({ problems: [] })
})

describe('the Problems panel', () => {
  it('warns of two maps declaring one action, and opens the one that loses it', async () => {
    project(map('character'), map('character-2'))
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /déclarent toutes deux/ })
    expect(row.textContent).toContain(
      'Les cartes « character » et « character-2 » déclarent toutes deux l’action move : « character » l’emporte (priorité égale, ordre du projet).',
    )
    fireEvent.click(row)

    await waitFor(() => expect(opened).toEqual(['Controls/character-2.input.json']))
  })

  it('says the warning again once the map at fault is saved without the action', async () => {
    project(map('character'), map('character-2'))
    render(<Problems />)
    await screen.findByRole('button', { name: /déclarent toutes deux/ })

    const fs = useProjectStore.getState().fs
    await fs?.write(
      'Controls/character-2.input.json',
      JSON.stringify({ ...map('character-2'), actions: [] }),
    )

    await screen.findByText('Aucun problème')
  })

  it('says the Player Start stands over a floor with no body, and selects it', async () => {
    // The basic template's floor: a plane whose Physics is left at None.
    const floor = meshActor('plane', 'Floor', at([0, 0, 0], { rotation: [-90, 0, 0] }))
    const start: Actor = {
      ...createActor('playerStart', { name: 'PS-A' }),
      transform: at([0, 0, 1]),
    }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [floor, start] })
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /ne repose sur rien/ })
    expect(row.textContent).toContain('« PS-A » ne repose sur rien')
    fireEvent.click(row)

    await waitFor(() => expect(selected).toEqual([[start.id]]))
  })

  // The game builds no terrain while the terrain is off: the start then stands over nothing.
  it('says a Player Start over a terrain stands on nothing while the terrain is off', async () => {
    const start: Actor = {
      ...createActor('playerStart', { name: 'PS-A' }),
      transform: at([0, 0, 1]),
    }
    const origin = { x: -10, z: -10 }
    const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills', origin })
    const level = { ...emptyLevel('Main'), actors: [start], world: { layers: [hills] } }
    useProjectStore.setState({ project: projectOfModules({ terrain: false }) })
    openLevel('Scenes/Main.scene.json', level)
    render(<Problems />)

    await screen.findByRole('button', { name: /ne repose sur rien/ })
    useProjectStore.setState({ project: projectOfModules({}) })
    await screen.findByText('Aucun problème')
  })

  it('names an actor citing a file the project lacks, and selects it', async () => {
    const crate = meshActor('box', 'Crate')
    crate.material.map = 'Images/wood.png'
    project()
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /Images\/wood\.png/ })
    expect(row.textContent).toContain('« Crate » cite Images/wood.png')
    fireEvent.click(row)

    await waitFor(() => expect(selected).toEqual([[crate.id]]))
  })

  it('says the game mode’s start sequence the project lacks, and shows the Game Mode panel', async () => {
    project()
    const game = { startSequence: { sequence: 'Sequences/Gone.seq.json' } }
    // `as`: the panel reads the project's game mode alone.
    useProjectStore.setState({ project: { game } as Project })
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /Sequences\/Gone\.seq\.json/ })
    expect(row.textContent).toContain(
      'Le mode de jeu commence le jeu par la séquence Sequences/Gone.seq.json, qui n’est pas dans le projet',
    )
    fireEvent.click(row)

    await waitFor(() => expect(shown).toEqual(['gameMode']))
  })

  it('says what the start sequence leads to and the project lacks, and shows the Game Mode panel', async () => {
    const intro = putEvent(emptySequence('cinematic', null), {
      id: 'e1',
      at: 0,
      name: 'Leave',
      then: { kind: 'openScene', travel: { scene: 'Scenes/Gone.scene.json' } },
    })
    useProjectStore.setState({
      fs: watchedFileSystem(
        memoryFileSystem({ 'Sequences/Intro.seq.json': JSON.stringify(intro) }),
      ),
    })
    const end = { atEnd: 'openScene', endScene: { scene: 'Scenes/Lost.scene.json' } }
    const game = { startSequence: { sequence: 'Intro', ...end } }
    // `as`: the panel reads the project's game mode alone.
    useProjectStore.setState({ project: { game } as Project })
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    render(<Problems />)

    const ending = await screen.findByRole('button', { name: /Scenes\/Lost\.scene\.json/ })
    expect(ending.textContent).toContain(
      'À sa fin, la séquence de départ du mode de jeu renvoie à Scenes/Lost.scene.json',
    )
    const told = await screen.findByRole('button', { name: /Scenes\/Gone\.scene\.json/ })
    expect(told.textContent).toContain(
      'L’évènement « Leave » de la séquence Intro.seq.json, que le mode de jeu joue au début du jeu, renvoie à Scenes/Gone.scene.json',
    )
    fireEvent.click(ending)
    fireEvent.click(told)

    await waitFor(() => expect(shown).toEqual(['gameMode', 'gameMode']))
  })

  // An event of what the player's end plays was said as one of a sequence it played itself.
  it('names an event a player plays, or leads to, that opens a scene the project lacks', async () => {
    const leaving = (scene: string) =>
      putEvent(emptySequence('cinematic', null), {
        id: 'e1',
        at: 0,
        name: 'Leave',
        then: { kind: 'openScene', travel: { scene } },
      })
    useProjectStore.setState({
      fs: watchedFileSystem(
        memoryFileSystem({
          'Sequences/Intro.seq.json': JSON.stringify(leaving('Scenes/Gone.scene.json')),
          'Sequences/Outro.seq.json': JSON.stringify(leaving('Scenes/Lost.scene.json')),
        }),
      ),
    })
    const player = patchedActor(createActor('sequencePlayer', { name: 'Opening' }), {
      sequence: 'Sequences/Intro.seq.json',
      atEnd: 'playSequence',
      endSequence: 'Outro',
    })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [player] })
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /Scenes\/Gone\.scene\.json/ })
    expect(row.textContent).toContain(
      'L’évènement « Leave » de la séquence Intro.seq.json, que joue le lecteur « Opening », renvoie à Scenes/Gone.scene.json',
    )
    const led = await screen.findByRole('button', { name: /Scenes\/Lost\.scene\.json/ })
    expect(led.textContent).toContain(
      'L’évènement « Leave » de la séquence Outro.seq.json, que le lecteur « Opening » mène à jouer, renvoie à Scenes/Lost.scene.json',
    )
    fireEvent.click(row)

    await waitFor(() => expect(selected).toEqual([[player.id]]))
  })

  it('says a button of an interface the scene shows opens a scene the project lacks, and opens it', async () => {
    let serial = 0
    const id = () => `u${++serial}`
    const onClick: UiClick = { kind: 'openScene', travel: { scene: 'Scenes/Gone.scene.json' } }
    const door = { ...newUiElement('button', id), id: 'door', name: 'Door', onClick }
    const document = newUiDocument(id)
    const hud = uiPayload({ ...document, root: { ...document.root, children: [door] } })
    useProjectStore.setState({
      fs: watchedFileSystem(memoryFileSystem({ 'GUI/HUD.ui.json': JSON.stringify(hud) })),
    })
    const level = emptyLevel('Main')
    const settings = { ...level.settings, gui: ['GUI/HUD.ui.json'] }
    openLevel('Scenes/Main.scene.json', { ...level, settings })
    render(<Problems />)

    const row = await screen.findByRole('button', { name: /Scenes\/Gone\.scene\.json/ })
    expect(row.textContent).toContain(
      'Le bouton « Door » de l’interface HUD.ui.json renvoie à Scenes/Gone.scene.json, qui n’est pas dans le projet',
    )
    expect(row.getAttribute('data-tooltip-content')).toContain(
      'Un clic ouvre l’interface HUD.ui.json et y sélectionne « Door ».',
    )
    fireEvent.click(row)

    await waitFor(() => expect(elements).toEqual([['door']]))
    expect(interfaces).toEqual(['GUI/HUD.ui.json'])
  })

  it('says it no more once the file is there', async () => {
    const crate = meshActor('box', 'Crate')
    crate.material.map = 'Images/wood.png'
    project()
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
    render(<Problems />)
    await screen.findByRole('button', { name: /Images\/wood\.png/ })

    await useProjectStore.getState().fs?.write('Images/wood.png', new Uint8Array([1]))

    await screen.findByText('Aucun problème')
  })
})
