import type { DockviewApi } from 'dockview-react'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AnimationGraph } from '@shared/domain/animationGraph'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { ANIMATION_GRAPH_ACTIONS } from '@/features/animation/actions'
import { animationGraphDocuments } from '@/features/animation/animationGraphDocuments'
import { documentId, openDocumentIds, setDocumentsApi } from '@/features/shell/documents'
import { ensureGui } from '@/features/gui/guiFiles'
import { documentIsMarkedModified, noteModified } from '@/stores/documentModified'
import { guiEntryOf, isGuiDirty, runGuiCommand, undoGui, useGuis } from '@/stores/gui'
import { useProjectStore } from '@/stores/project'
import { caseFoldingFileSystem, memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, walkFiles, type FileSystem } from '@/vfs/types'
import { FILE_WRITE_ACTIONS } from './fileWriteActions'

const GRAPH = 'Animations/character.anim.json'
const CLIP = 'Animations/run.glb'
const PIXELS = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])

/** The character's graph, its first state played from a clip of the project. */
function graphOn(clip: string): AnimationGraph {
  const graph = animationGraphPreset('character')
  const [layer] = graph.layers
  if (!layer) return graph
  const [first, ...rest] = layer.states
  if (!first) return graph
  const played = { ...first, source: { kind: 'asset' as const, assetId: clip, name: 'Run' } }
  return { ...graph, layers: [{ ...layer, states: [played, ...rest] }] }
}

const firstSource = (graph: AnimationGraph | undefined) => graph?.layers[0]?.states[0]?.source

function project(): FileSystem {
  const fs = memoryFileSystem({
    [GRAPH]: JSON.stringify(graphOn(CLIP)),
    [CLIP]: PIXELS,
    'Images/brick.png': PIXELS,
    'Images/Walls/stone.png': PIXELS,
    'Audio/step.ogg': PIXELS,
  })
  useProjectStore.setState({ fs, roles: {} })
  return fs
}

/**
 * A centre with the graph's tab open, as Dockview keeps it: one group, panels in order. A fake with
 * the members `documents.ts` reads and writes — a live Dockview needs a DOM to mount in.
 */
function centre(paths: readonly string[]) {
  type Panel = { id: string; title: string; params: { path: string }; group: Group; api: object }
  type Group = { panels: Panel[]; activePanel: Panel | undefined }
  const group: Group = { panels: [], activePanel: undefined }
  const panelOf = (id: string, path: string): Panel => {
    const panel: Panel = { id, title: path, params: { path }, group, api: {} }
    panel.api = {
      close: () => void group.panels.splice(group.panels.indexOf(panel), 1),
      setActive: () => void (group.activePanel = panel),
    }
    return panel
  }
  group.panels.push(...paths.map(path => panelOf(documentId('animationGraph', path), path)))
  group.activePanel = group.panels[0]
  const api = {
    get panels() {
      return group.panels
    },
    get activePanel() {
      return group.activePanel
    },
    getPanel: (id: string) => group.panels.find(one => one.id === id),
    addPanel: (options: { id: string; params: { path: string }; position: { index: number } }) =>
      group.panels.splice(options.position.index, 0, panelOf(options.id, options.params.path)),
    onDidActivePanelChange: () => ({ dispose: () => undefined }),
    onDidRemovePanel: () => ({ dispose: () => undefined }),
  }
  // `as`: the fake carries only the members the tabs' module reads and writes.
  setDocumentsApi(api as unknown as DockviewApi)
}

/** An unsaved edit of the graph, as its tab or an agent makes one. */
async function editGraph(path: string): Promise<void> {
  await animationGraphDocuments.ensure(path)
  const held = animationGraphDocuments.held(path).value
  animationGraphDocuments.change(path, { ...held, id: 'edited' })
  noteModified(documentId('animationGraph', path), true)
}

const move = (input: Record<string, unknown>) => runAction('files.move', input, 'ui')

beforeAll(() => {
  if (!actionNamed('files.move')) registerActions(FILE_WRITE_ACTIONS)
  if (!actionNamed('animationGraph.save')) registerActions(ANIMATION_GRAPH_ACTIONS)
})

beforeEach(() => {
  for (const path of Object.keys(animationGraphDocuments.useEntries.getState().entries))
    animationGraphDocuments.forget(path)
  centre([])
})

describe('an open document whose file moves', () => {
  it('follows it: its tab, its unsaved edits and its history go to the new path', async () => {
    const fs = project()
    centre([GRAPH])
    await editGraph(GRAPH)
    const moved = 'Animations/Locomotion/character.anim.json'

    expect((await move({ from: GRAPH, to: moved })).ok).toBe(true)

    expect(openDocumentIds()).toEqual([documentId('animationGraph', moved)])
    expect(documentIsMarkedModified(documentId('animationGraph', moved))).toBe(true)
    expect(animationGraphDocuments.entryOf(GRAPH)).toBeNull()
    expect(animationGraphDocuments.held(moved).value.id).toBe('edited')
    // Saved where the file now is, and never again where it was.
    expect((await runAction('animationGraph.save', { path: moved }, 'ui')).ok).toBe(true)
    expect(await readJson(fs, moved)).toMatchObject({ id: 'edited' })
    expect(await fs.stat(GRAPH)).toBeNull()
    expect(animationGraphDocuments.undo(moved)).toBe(true)
    expect(animationGraphDocuments.held(moved).value.id).toBe('character')
  })

  /** Saved as it was held, the graph wrote the old path back over what the move had rewritten. */
  it('follows a file it names, in one undo step, its edits kept', async () => {
    const fs = project()
    await editGraph(GRAPH)

    await fs.mkdir('Animations/Locomotion')
    expect((await move({ from: CLIP, to: 'Animations/Locomotion' })).ok).toBe(true)

    const entry = animationGraphDocuments.held(GRAPH)
    expect(firstSource(entry.value)).toMatchObject({ assetId: 'Animations/Locomotion/run.glb' })
    expect(entry.value.id).toBe('edited')
    expect(animationGraphDocuments.isDirty(entry)).toBe(true)
    await runAction('animationGraph.save', { path: GRAPH }, 'ui')
    expect(firstSource(await readJsonGraph(fs))).toMatchObject({
      assetId: 'Animations/Locomotion/run.glb',
    })
    animationGraphDocuments.undo(GRAPH)
    expect(firstSource(animationGraphDocuments.held(GRAPH).value)).toMatchObject({ assetId: CLIP })
  })

  it('keeps a clean document saved when its file was rewritten the same way', async () => {
    project()
    await animationGraphDocuments.ensure(GRAPH)
    await move({ from: CLIP, to: 'Animations/walk.glb' })

    const entry = animationGraphDocuments.held(GRAPH)
    expect(firstSource(entry.value)).toMatchObject({ assetId: 'Animations/walk.glb' })
    expect(animationGraphDocuments.isDirty(entry)).toBe(false)
  })

  /** ADS keeps the tab of a document whose file went: a save writes it back where it was. */
  it('closes with its file when it goes to the trash, what it held going too', async () => {
    project()
    centre([GRAPH])
    await editGraph(GRAPH)

    expect((await runAction('files.delete', { paths: [GRAPH] }, 'ui')).ok).toBe(true)

    expect(openDocumentIds()).toEqual([])
    expect(animationGraphDocuments.entryOf(GRAPH)).toBeNull()
  })
})

describe('an open interface', () => {
  const HUD = 'GUI/HUD.ui.json'
  const imageOf = (path: string) =>
    JSON.stringify(guiEntryOf(path)?.state.document).match(/"assetId":"([^"]*)"/)?.[1]

  it('follows its file and the pictures it names, its edits and history kept', async () => {
    const fs = project()
    const payload = {
      root: {
        type: 'screen',
        children: [{ type: 'image', image: { assetId: 'Images/brick.png' } }],
      },
    }
    await fs.write(HUD, JSON.stringify(payload))
    await ensureGui(HUD)
    runGuiCommand(HUD, {
      id: 'edit',
      apply: state => ({ ...state, document: { ...state.document, bindings: [] } }),
      revert: state => state,
    })

    await move({ from: 'Images/brick.png', to: 'Images/Walls' })
    await move({ from: HUD, to: 'GUI/Menus/HUD.ui.json' })

    const moved = 'GUI/Menus/HUD.ui.json'
    expect(guiEntryOf(HUD)).toBeNull()
    expect(imageOf(moved)).toBe('Images/Walls/brick.png')
    expect(isGuiDirty(useGuis.getState(), moved)).toBe(true)
    undoGui(moved)
    expect(imageOf(moved)).toBe('Images/brick.png')
  })
})

const readJsonGraph = async (fs: FileSystem): Promise<AnimationGraph> =>
  // `as`: written by the save under test, from a graph its parser accepted.
  (await readJson(fs, GRAPH)) as AnimationGraph

describe('several entries moved together', () => {
  /** A drag of thirty textures wrote the journal and read every document thirty times. */
  it('make one batch, a folder carrying the file inside it', async () => {
    const fs = project()
    let journals = 0
    const counting: FileSystem = {
      ...fs,
      write: async (path, data) => {
        if (path === PENDING_FILES_FILE) journals += 1
        await fs.write(path, data)
      },
    }
    useProjectStore.setState({ fs: counting })
    await fs.mkdir('Library')

    const answer = await move({
      from: ['Images', 'Images/Walls/stone.png', 'Audio/step.ogg'],
      to: 'Library',
    })

    expect(answer.ok).toBe(true)
    expect(journals).toBe(1)
    expect((await walkFiles(fs, 'Library')).map(entry => entry.path)).toEqual([
      'Library/Images/brick.png',
      'Library/Images/Walls/stone.png',
      'Library/step.ogg',
    ])
  })

  it('moves the others when one cannot go, and says which', async () => {
    const fs = project()
    await fs.write('Library/step.ogg', 'another sound')

    const answer = await move({ from: ['Images/brick.png', 'Audio/step.ogg'], to: 'Library' })

    expect(answer.ok && answer.data).toMatchObject({
      moved: [{ from: 'Images/brick.png', to: 'Library/brick.png' }],
      failed: [{ path: 'Audio/step.ogg' }],
    })
    expect(await fs.read('Audio/step.ogg')).toEqual(PIXELS)
  })
})

describe('a change of case', () => {
  /** A store that folds case answers `stat` for the file itself: every such rename was refused. */
  it('is a rename on a store that folds case, never « already exists »', async () => {
    const { fs, held } = caseFoldingFileSystem({ 'Images/brick.png': PIXELS })
    useProjectStore.setState({ fs, roles: {} })

    const answer = await move({ from: 'Images/brick.png', to: 'Images/Brick.png' })

    expect(answer.ok).toBe(true)
    expect((await walkFiles(held, 'Images')).map(entry => entry.path)).toEqual(['Images/Brick.png'])
  })

  it('refuses a name another entry holds in another case', async () => {
    project()

    const answer = await move({ from: 'Audio/step.ogg', to: 'Images/BRICK.png' })

    expect(answer.ok).toBe(false)
  })
})

describe('a layered picture copied', () => {
  const layered = async () => {
    const fs = project()
    await fs.write('Images/brick.ora', PIXELS.slice().reverse())
    await fs.write('Library/brick.ora', 'theirs')
    return fs
  }

  // Copied beside someone else's `.ora`, the copy reopened flat, or with their layers.
  it('takes a name free for the picture and its layers file in a folder', async () => {
    const fs = await layered()

    const answer = await runAction('files.copy', { from: 'Images/brick.png', to: 'Library' }, 'ui')

    expect(answer.ok && answer.data).toMatchObject({ path: 'Library/brick 2.png' })
    expect(await fs.read('Library/brick 2.ora')).toEqual(PIXELS.slice().reverse())
    expect(await fs.stat('Library/brick.png')).toBeNull()
  })

  it('refuses a path whose layers file is taken, copying nothing', async () => {
    const fs = await layered()

    const answer = await runAction(
      'files.copy',
      { from: 'Images/brick.png', to: 'Library/brick.png' },
      'ui',
    )

    expect(answer.ok).toBe(false)
    expect(await fs.stat('Library/brick.png')).toBeNull()
  })
})
