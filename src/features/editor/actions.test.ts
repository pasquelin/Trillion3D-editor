// @vitest-environment jsdom
import type { DockviewApi } from 'dockview-react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  defineAction,
  onAction,
  registerActions,
  runAction,
  type ActionEvent,
} from '@/core/actions/registry'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { closeTab } from '@/features/shell/Document/documentTabMenu'
import {
  documentId,
  moveDocumentTab,
  openDocument,
  openDocumentIds,
  useFrontDocument,
} from '@/features/shell/documents'
import { createActor, emptyLevel } from '@/model/factory'
import { forgetCanvas, markCanvasSaved, useCanvases } from '@/stores/canvases'
import { i18n } from '@/i18n/i18n'
import { useEditorStore, useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useToolSections } from '@/stores/toolSections'
import { projectOfModules } from '@/testing/project-fixtures'
import {
  closeLevelDocuments,
  editLevel,
  isLevelDirty,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  selectActors,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import {
  documentsCentre,
  LEVEL_AND_MATERIAL,
  MATERIAL,
  SCENE,
} from '@/testing/documentsCentre-fixtures'
import { paintedPicture } from '@/testing/picture-fixtures'
import {
  OTHER_SCENE,
  saveSceneEditedMeanwhile,
  saveSceneInPlace,
  sceneSave,
} from '@/testing/scene-fixtures'
import { tabMenuPress } from '@/testing/tabMenu-fixtures'
import { markOf } from '@/core/history'
import { followFrontTab } from '@/features/viewport/frontDocument'
import { useEditorStart } from '@/features/shell/editorStart'
import { VIEWPORT_ACTIONS } from '@/features/viewport/actions'
import { EDITOR_ACTIONS } from './actions'

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

/** The files whose text, held in a code tab, has moved from what they hold. */
const editedTexts = new Set<string>()
const discardCodeFile = vi.fn((path: string) => editedTexts.delete(path))
// A text model needs Monaco: the code view's own edits stand in a set here.
vi.mock('@/features/code/codeModels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/code/codeModels')>()),
  codeFileIsDirty: (path: string) => editedTexts.has(path),
  discardCodeFile: (path: string) => discardCodeFile(path),
}))

const asAgent = (name: string, input: unknown) => runAction(name, input, 'mcp')
const front = () => useFrontDocument.getState().id

/** `image.save` writing a PNG over itself: the picture is held saved, where it was. */
function savePictureInPlace(path: string): unknown {
  const entry = useCanvases.getState().entries[path]
  if (entry) markCanvasSaved(path, markOf(entry.history))
  return { path, png: path, written: true }
}

/** What `image.save` was asked to write, and by whom. */
const pictureSaves = vi.fn((path: string, _source: string): unknown => savePictureInPlace(path))

/** What `level.save` was asked to write. */
const sceneSaves = vi.fn((path: string): unknown => saveSceneInPlace(path))

beforeAll(() =>
  registerActions([
    ...EDITOR_ACTIONS,
    ...VIEWPORT_ACTIONS,
    defineAction({
      name: 'image.save',
      title: 'actions.image.save',
      description: 'Stands for the picture’s save.',
      input: z.object({ path: z.string() }),
      risk: 'files',
      run: ({ path }, source) => pictureSaves(path, source),
    }),
    sceneSave(path => sceneSaves(path)),
  ]),
)

let dock: DockviewApi

beforeEach(() => {
  useEditorStore.setState({ mode: 'select' })
  dock = documentsCentre(LEVEL_AND_MATERIAL)
})

describe('a mode of the level’s viewport', () => {
  // Nothing would show it: its panel and its brush live in the level's tab, behind the material.
  it('is refused while another tab is in front, saying how to bring the level forward', async () => {
    const result = await asAgent('editor.setMode', { mode: 'landscape' })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/editor\.showDocument/),
    })
    expect(useEditorStore.getState().mode).toBe('select')
  })

  it('leaves for Select mode whatever is in front', async () => {
    useEditorStore.setState({ mode: 'landscape' })

    await expect(asAgent('editor.setMode', { mode: 'select' })).resolves.toMatchObject({ ok: true })
    expect(useEditorStore.getState().mode).toBe('select')
  })

  // The mode menu's Landscape submenu, for an agent: which of the mode's tools the column shows.
  it('enters a mode on the section asked for, which the mode then remembers', async () => {
    await asAgent('editor.showDocument', { path: 'level' })

    await expect(
      asAgent('editor.setMode', { mode: 'landscape', section: 'paint' }),
    ).resolves.toMatchObject({ ok: true, data: { mode: 'landscape', section: 'paint' } })
    expect(useToolSections.getState().shown.landscape).toBe('paint')

    await asAgent('editor.setMode', { mode: 'select' })
    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      data: { section: 'paint' },
    })
  })

  it('refuses a section the mode does not have, naming those it has', async () => {
    await asAgent('editor.showDocument', { path: 'level' })

    await expect(
      asAgent('editor.setMode', { mode: 'landscape', section: 'brushes' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/"manage"\|"sculpt"\|"paint"[\s\S]*section/),
    })
    await expect(
      asAgent('editor.setMode', { mode: 'foliage', section: 'sculpt' }),
    ).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/no sections/) })
    expect(useEditorStore.getState().mode).toBe('select')
  })
})

describe('a model’s modes', () => {
  const HERO = 'Models/Hero/Hero.glb'
  const part = { ...createActor('mesh'), id: 'part' }
  const hips = { ...createActor('bone', { name: 'Hips' }), id: 'hips' }

  /** The model open as a scene, edited, its tab in front, its part picked with Move in hand. */
  beforeEach(() => {
    const key = modelDocumentKey(HERO)
    parkLevelDocument(key, HERO, { ...emptyLevel('Hero'), actors: [part, hips] })
    showLevelDocument(key)
    openDocument('model', HERO)
    selectActors(['part'])
    useEditorStore.setState({ gizmoMode: 'translate' })
  })
  afterEach(() => closeLevelDocuments())

  it('offers its own, and refuses a scene’s', async () => {
    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/select, skeleton, animation, sculpt/),
    })
    await expect(asAgent('editor.setMode', { mode: 'skeleton' })).resolves.toMatchObject({
      ok: true,
    })
  })

  // Its Animation picks a bone the motion poses: no handle to drag it, nothing of the mesh held.
  it('puts down a tool its column hides, and keeps the selection to what it lists', async () => {
    await asAgent('editor.setMode', { mode: 'animation' })

    expect(useEditorStore.getState().gizmoMode).toBe('select')
    expect(useLevelStore.getState().selection).toEqual([])
  })

  it('keeps the tool and the bones its Skeleton shows', async () => {
    selectActors(['part', 'hips'])

    await asAgent('editor.setMode', { mode: 'skeleton' })

    expect(useEditorStore.getState().gizmoMode).toBe('translate')
    expect(useLevelStore.getState().selection).toEqual(['hips'])
  })

  // W in its Animation would arm a handle its column hides, on a bone the motion poses.
  it('refuses a handle its column hides', async () => {
    await asAgent('editor.setMode', { mode: 'animation' })

    await expect(asAgent('viewport.setTool', { mode: 'translate' })).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/animation mode has no translate handle/),
    })
    expect(useEditorStore.getState().gizmoMode).toBe('select')
  })

  // Left with its part picked, brought back while the mode is the Skeleton's: the bones alone.
  it('keeps to the mode it is brought back in', async () => {
    const stop = followFrontTab()
    await asAgent('editor.showDocument', { path: 'level' })
    useEditorStore.setState({ mode: 'skeleton' })

    await asAgent('editor.showDocument', { path: HERO })
    stop()

    expect(useLevelStore.getState().selection).toEqual([])
    expect(useEditorStore.getState().gizmoMode).toBe('translate')
  })
})

describe('the sections an agent reads', () => {
  // Drawn from the sections' own tables: a tool moved between sections moves in the sentence.
  it('lists each section of a mode with the tools it shows', () => {
    const setMode = EDITOR_ACTIONS.find(action => action.name === 'editor.setMode')

    expect(setMode?.description).toContain(
      'landscape: manage (create, import, generate, resize, spline), sculpt (raise, erase,',
    )
    expect(setMode?.description).toContain('paint (paint, paintGround, scatter)')
  })
})

describe('bringing a tab forward', () => {
  it('brings the level’s tab forward, after which its modes are offered', async () => {
    await expect(asAgent('editor.showDocument', { path: 'level' })).resolves.toMatchObject({
      ok: true,
      data: { kind: 'level', path: SCENE },
    })
    expect(front()).toBe('level')

    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: true,
    })
  })

  // Its view is a second canvas on the scene's world, which the terrain and foliage brushes do not
  // hear: it works in Select, and the scene's mode comes back with the scene's tab.
  it('works a sequence’s tab in Select, the scene’s own mode given back with its tab', async () => {
    const stop = followFrontTab()
    await asAgent('editor.showDocument', { path: 'level' })
    await asAgent('editor.setMode', { mode: 'landscape' })

    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    expect(useEditorStore.getState().mode).toBe('select')
    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: false,
    })

    await asAgent('editor.showDocument', { path: 'level' })
    stop()
    expect(useEditorStore.getState().mode).toBe('landscape')
  })

  it('finds a tab by the file it holds, the open scene’s path naming the level’s', async () => {
    await asAgent('editor.showDocument', { path: SCENE })
    expect(front()).toBe('level')

    await asAgent('editor.showDocument', { path: `./${MATERIAL}` })
    expect(front()).toBe(documentId('material', MATERIAL))
  })

  it('refuses a file no tab holds, naming the ones that are open', async () => {
    const result = await asAgent('editor.showDocument', { path: 'Scripts/Game.ts' })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(MATERIAL) })
    expect(front()).toBe(documentId('material', MATERIAL))
  })
})

const PHOTO = 'Images/Photo.png'
const SKETCH = 'Images/Sketch.png'
/** A JPEG, saved as the PNG beside it. */
const SCAN = 'Images/Scan.jpg'
const SCAN_PNG = 'Images/Scan.png'
const photoTab = documentId('image', PHOTO)

/** The paths the open tabs hold, in the order the centre lists them. */
const openPaths = () => openDocumentIds().map(id => id.slice(id.indexOf(':') + 1))

/** Two pictures opened beside the level and the material, nothing unsaved anywhere. */
function openPictures(): void {
  vi.clearAllMocks()
  editedTexts.clear()
  for (const path of [PHOTO, SKETCH, SCAN, SCAN_PNG]) forgetCanvas(path)
  openLevel(SCENE, emptyLevel('Main'))
  openDocument('image', PHOTO)
  openDocument('image', SKETCH)
}

describe('the Landscape mode while the project switches the terrain off', () => {
  /** The open project's word on the terrain. */
  const terrain = (on: boolean) =>
    useProjectStore.setState({ project: projectOfModules(on ? {} : { terrain: false }) })
  afterEach(() => useProjectStore.setState({ project: null }))

  it('is refused, told where the terrain comes back', async () => {
    await asAgent('editor.showDocument', { path: 'level' })
    terrain(false)

    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/The terrain module is switched off/),
    })
    await expect(asAgent('editor.setMode', { mode: 'foliage' })).resolves.toMatchObject({
      ok: true,
    })
  })

  // Its panel and its tools go with it: nothing of the landscape stays in front.
  it('falls back to Select when the terrain goes while it is in front', async () => {
    const stop = followFrontTab()
    await asAgent('editor.showDocument', { path: 'level' })
    await asAgent('editor.setMode', { mode: 'landscape' })

    terrain(false)
    expect(useEditorStore.getState().mode).toBe('select')

    terrain(true)
    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: true,
    })
    stop()
  })
})

describe('closing a tab', () => {
  beforeEach(openPictures)

  it('closes a saved picture’s tab and answers what closed and what is still open', async () => {
    const result = await asAgent('editor.closeDocument', { path: PHOTO })

    expect(result).toMatchObject({
      ok: true,
      data: {
        closed: [{ kind: 'image', path: PHOTO }],
        open: [
          { kind: 'level', path: SCENE },
          { kind: 'material', path: MATERIAL },
          { kind: 'image', path: SKETCH },
        ],
      },
    })
    expect(ask).not.toHaveBeenCalled()
  })

  // An agent no window reaches: never a silent loss, never a question it cannot answer.
  it('refuses an agent a picture holding unsaved work', async () => {
    paintedPicture(PHOTO)

    const result = await asAgent('editor.closeDocument', { path: PHOTO })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(PHOTO) })
    expect(result).toMatchObject({ error: expect.stringMatching(/saveFirst.*discardUnsaved/) })
    expect(openDocumentIds()).toContain(photoTab)
    expect(ask).not.toHaveBeenCalled()
  })

  it('drops the edits and closes when told discardUnsaved', async () => {
    paintedPicture(PHOTO)

    const result = await asAgent('editor.closeDocument', { path: PHOTO, discardUnsaved: true })

    expect(result).toMatchObject({ ok: true, data: { closed: [{ kind: 'image', path: PHOTO }] } })
    expect(openDocumentIds()).not.toContain(photoTab)
    expect(useCanvases.getState().entries[PHOTO]).toBeUndefined()
    expect(pictureSaves).not.toHaveBeenCalled()
  })

  it('saves as ⌘S does, for the agent, then closes when told saveFirst', async () => {
    paintedPicture(PHOTO)

    const result = await asAgent('editor.closeDocument', { path: PHOTO, saveFirst: true })

    expect(result).toMatchObject({ ok: true })
    expect(pictureSaves).toHaveBeenCalledWith(PHOTO, 'mcp')
    expect(openDocumentIds()).not.toContain(photoTab)
  })

  // A JPEG is saved as a PNG beside it, where its tab goes: that is what was closed.
  it('answers the PNG a save wrote, and closes the tab that went to it', async () => {
    openDocument('image', SCAN)
    paintedPicture(SCAN)
    pictureSaves.mockImplementationOnce(() => {
      moveDocumentTab(documentId('image', SCAN), SCAN_PNG)
      return { path: SCAN_PNG, written: true }
    })

    const result = await asAgent('editor.closeDocument', { path: SCAN, saveFirst: true })

    expect(result).toMatchObject({
      ok: true,
      data: { closed: [{ kind: 'image', path: SCAN_PNG }] },
    })
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH])
  })

  // A tab already held the PNG: the picture stays where it is, unsaved, and so does its tab.
  it('keeps a picture whose PNG another tab held, naming the PNG it wrote', async () => {
    openDocument('image', SCAN)
    openDocument('image', SCAN_PNG)
    paintedPicture(SCAN)
    pictureSaves.mockImplementationOnce(() => ({ path: SCAN, png: SCAN_PNG, written: true }))

    const result = await asAgent('editor.closeDocument', { path: SCAN, saveFirst: true })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining(`${SCAN} stays unsaved`),
    })
    expect(result).toMatchObject({ error: expect.stringContaining(SCAN_PNG) })
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH, SCAN, SCAN_PNG])
  })

  // Decided before anything closes: a tab at the place a save names is not the run's to close.
  it('never closes the tab of another document where a save says it wrote', async () => {
    openDocument('image', SCAN)
    openDocument('image', SCAN_PNG)
    paintedPicture(SCAN)
    paintedPicture(SCAN_PNG)
    pictureSaves.mockImplementationOnce(() => ({ path: SCAN_PNG, png: SCAN_PNG, written: true }))

    const result = await asAgent('editor.closeDocument', { path: SCAN, saveFirst: true })

    expect(result).toMatchObject({ ok: false })
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH, SCAN, SCAN_PNG])
    expect(useCanvases.getState().entries[SCAN_PNG]).toBeDefined()
  })

  // Stopped half way, the answer says what already went and what is left, not just the failure.
  it('stops on a save that does not write, saying what closed before and what stays open', async () => {
    paintedPicture(PHOTO)
    paintedPicture(SKETCH)
    pictureSaves.mockImplementationOnce(savePictureInPlace).mockImplementationOnce(() => {
      throw new Error('read-only')
    })

    const result = await asAgent('editor.closeDocument', {
      path: 'level',
      others: true,
      saveFirst: true,
    })

    expect(result).toMatchObject({ ok: false })
    const error = result.ok ? '' : result.error
    expect(error).toContain(`${SKETCH} could not be saved`)
    expect(error).toContain(`Closed before it: ${MATERIAL}, ${PHOTO}.`)
    expect(error).toContain(`The open tabs hold: ${SCENE}, ${SKETCH}`)
    expect(openPaths()).toEqual(['level', SKETCH])
  })

  // Work arriving after the first check must not open a window no agent can answer.
  it('refuses an agent a tab that takes on work during the run, never asking', async () => {
    const paintOnLeaving = dock.onDidRemovePanel(panel => {
      if (panel.id === documentId('material', MATERIAL)) paintedPicture(SKETCH)
    })

    const result = await asAgent('editor.closeDocument', { path: 'level', others: true })
    paintOnLeaving.dispose()

    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/saveFirst/) })
    expect(result).toMatchObject({
      error: expect.stringContaining(`Closed before it: ${MATERIAL}, ${PHOTO}`),
    })
    expect(ask).not.toHaveBeenCalled()
    expect(openPaths()).toEqual(['level', SKETCH])
  })

  it('refuses a file no tab holds, naming the ones that are open', async () => {
    const result = await asAgent('editor.closeDocument', { path: 'Images/Gone.png' })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(SKETCH) })
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH])
  })

  it('refuses a path climbing above the project, as a refusal', async () => {
    await expect(
      asAgent('editor.closeDocument', { path: '../Outside.png' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('climbs above the project'),
    })
  })

  // Each view holds its own edits: the scene's form and its text are two documents of one file.
  it('closes one view of a file open in two, by its kind, leaving the other’s work', async () => {
    openDocument('code', SCENE)
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    editedTexts.add(SCENE)

    const result = await asAgent('editor.closeDocument', {
      path: SCENE,
      kind: 'code',
      discardUnsaved: true,
    })

    expect(result).toMatchObject({ ok: true, data: { closed: [{ kind: 'code', path: SCENE }] } })
    expect(discardCodeFile).toHaveBeenCalledWith(SCENE)
    expect(openDocumentIds()).toContain('level')
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  // Saved one after the other, the text would be written over the form's work: kind is asked for.
  it('refuses to close two views of one file both holding unsaved work, without kind', async () => {
    openDocument('code', SCENE)
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    editedTexts.add(SCENE)

    const result = await asAgent('editor.closeDocument', { path: SCENE, saveFirst: true })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/\(level, code\).*passing kind/),
    })
    expect(sceneSaves).not.toHaveBeenCalled()
    expect(openDocumentIds()).toEqual(expect.arrayContaining(['level', documentId('code', SCENE)]))
  })

  // The same among every other tab: nothing saved, nothing closed, one view at a time asked for.
  it('refuses to close the others when two of them are views of one file holding unsaved work', async () => {
    openDocument('code', SCENE)
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    editedTexts.add(SCENE)

    const result = await asAgent('editor.closeDocument', {
      path: PHOTO,
      others: true,
      saveFirst: true,
    })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/\(level, code\).*passing kind/),
    })
    expect(sceneSaves).not.toHaveBeenCalled()
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH, SCENE])
  })

  it('keeps the named tab and closes every other one, as Close other tabs does', async () => {
    await expect(
      asAgent('editor.closeDocument', { path: 'level', others: true }),
    ).resolves.toMatchObject({ ok: true, data: { open: [{ kind: 'level', path: SCENE }] } })

    expect(openDocumentIds()).toEqual(['level'])
  })

  // The list is said before anything goes: a run refused half way leaves an agent guessing.
  it('closes none of the others while one of them holds unsaved work', async () => {
    paintedPicture(SKETCH)

    const result = await asAgent('editor.closeDocument', { path: 'level', others: true })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(SKETCH) })
    expect(openPaths()).toEqual(['level', MATERIAL, PHOTO, SKETCH])
  })
})

describe('the tab’s own close gestures', () => {
  beforeEach(openPictures)

  /** Every answer of the close action from now on, as they come — a save it runs answers first. */
  function closeAnswers(): { answers: ActionEvent[]; stop: () => void } {
    const answers: ActionEvent[] = []
    const stop = onAction(event => {
      if (event.name === 'editor.closeDocument') answers.push(event)
    })
    return { answers, stop }
  }

  /** What the close `gesture` ran answered, once it has: a click does not wait for it. */
  async function answerOf(gesture: () => void): Promise<ActionEvent> {
    const { answers, stop } = closeAnswers()
    gesture()
    await vi.waitFor(() => expect(answers).not.toHaveLength(0))
    stop()
    return answers[0] ?? expect.unreachable()
  }

  /** The next question, held open until `answer` is called. */
  function heldQuestion(): (choice: CloseChoice) => void {
    let answer: (choice: CloseChoice) => void = () => {}
    ask.mockImplementationOnce(
      () =>
        new Promise<CloseChoice>(resolve => {
          answer = resolve
        }),
    )
    return choice => answer(choice)
  }

  it('the cross runs the action an agent runs', async () => {
    const answer = await answerOf(() => closeTab(photoTab))

    expect(answer).toMatchObject({
      name: 'editor.closeDocument',
      source: 'ui',
      result: { ok: true },
    })
    expect(openDocumentIds()).not.toContain(photoTab)
  })

  // A person is asked rather than refused, and Cancel keeps the work where it is.
  it('the cross asks a person about unsaved work, and Cancel keeps the tab', async () => {
    paintedPicture(PHOTO)

    const answer = await answerOf(() => closeTab(photoTab))

    expect(ask).toHaveBeenCalled()
    expect(answer.result).toMatchObject({ ok: true, data: { cancelled: true } })
    expect(openDocumentIds()).toContain(photoTab)
  })

  // Not a Cancel: the person said Save, and the save's own line in the Output Log says why the
  // tab is still there — a second, agent-sized one would only repeat it.
  // Said once, in the person's words, by the one way a person is told a refusal.
  it('the cross keeps the tab whose save did not write, saying why', async () => {
    paintedPicture(PHOTO)
    ask.mockResolvedValueOnce('save')
    pictureSaves.mockImplementationOnce(() => {
      throw new Error('read-only')
    })
    useLogStore.setState({ entries: [] })

    const answer = await answerOf(() => closeTab(photoTab))

    expect(answer.result).toMatchObject({ ok: false })
    expect(useLogStore.getState().entries).toMatchObject([
      {
        level: 'error',
        text: i18n.t('documents.closeSaveFailed', { path: PHOTO, error: 'read-only' }),
      },
    ])
    expect(openDocumentIds()).toContain(photoTab)
  })

  it('the menu’s Close other tabs runs it too, keeping this tab', async () => {
    const answer = await answerOf(tabMenuPress(photoTab, 'closeOthers'))

    expect(answer).toMatchObject({ name: 'editor.closeDocument', source: 'ui' })
    expect(openDocumentIds()).toEqual([photoTab])
  })

  // The second click finds its tab's own close already asked: it asks nothing, runs nothing.
  it('a double click on the cross asks once', async () => {
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    const { answers, stop } = closeAnswers()

    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    closeTab(photoTab)
    answer('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    stop()

    expect(ask).toHaveBeenCalledTimes(1)
    expect(answers[0]?.result).toMatchObject({
      ok: true,
      data: { closed: [expect.objectContaining({ path: PHOTO })] },
    })
    expect(openDocumentIds()).not.toContain(photoTab)
  })

  // One question on screen at a time: whatever settles unsaved work waits its turn behind it —
  // even about another, clean tab —, but a refusal that needs no wait answers at once.
  it('has an agent wait behind a person’s question, refused at once when it said nothing', async () => {
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))

    await expect(asAgent('editor.closeDocument', { path: PHOTO })).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/saveFirst/),
    })
    let settled = false
    const other = asAgent('editor.closeDocument', { path: SKETCH }).finally(() => (settled = true))
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(settled).toBe(false)
    answer('cancel')

    await expect(other).resolves.toMatchObject({
      ok: true,
      data: { closed: [expect.objectContaining({ path: SKETCH })] },
    })
  })

  // Each call, its turn come, by what it said: no answer borrowed from the call before it.
  it('gives two agent calls on one picture each its own outcome', async () => {
    paintedPicture(PHOTO)
    pictureSaves.mockImplementationOnce(() => {
      throw new Error('read-only')
    })

    const [saving, dropping] = await Promise.all([
      asAgent('editor.closeDocument', { path: PHOTO, saveFirst: true }),
      asAgent('editor.closeDocument', { path: PHOTO, discardUnsaved: true }),
    ])

    expect(saving).toMatchObject({ ok: false, error: expect.stringContaining('read-only') })
    expect(dropping).toMatchObject({
      ok: true,
      data: { closed: [expect.objectContaining({ path: PHOTO })] },
    })
    expect(useCanvases.getState().entries[PHOTO]).toBeUndefined()
  })

  // The agent waits for the person, then closes for itself, by its own rules and in its words.
  it('has an agent wait for a person’s question on its tab, then close it by its own rules', async () => {
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    let settled = false
    const agent = asAgent('editor.closeDocument', { path: PHOTO, saveFirst: true }).finally(
      () => (settled = true),
    )
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(settled).toBe(false)
    pictureSaves.mockImplementationOnce(() => {
      throw new Error('read-only')
    })
    answer('cancel')

    const result = await agent
    expect(result).toMatchObject({ ok: false })
    const error = result.ok ? '' : result.error
    expect(error).toContain(`${PHOTO} could not be saved: read-only`)
    expect(error).toContain('The open tabs hold:')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(openDocumentIds()).toContain(photoTab)
  })

  // Closed by the person first: the agent's close finds it gone, and says so, doing nothing.
  it('tells an agent its tab was not open any more by its turn', async () => {
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    const agent = asAgent('editor.closeDocument', { path: PHOTO, discardUnsaved: true })
    answer('discard')

    await expect(agent).resolves.toMatchObject({
      ok: true,
      data: { closed: [], notes: [expect.stringContaining(`${PHOTO} is not open any more`)] },
    })
    expect(ask).toHaveBeenCalledTimes(1)
  })

  // The answer was about the scene on screen when asked: another one opened since is let be.
  it('lets be a tab that holds another document once the person answers', async () => {
    useLogStore.setState({ entries: [] })
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    const answer = heldQuestion()
    const { answers, stop } = closeAnswers()
    closeTab('level')
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))

    openLevel(OTHER_SCENE, emptyLevel('Other'))
    openDocument('level', OTHER_SCENE)
    answer('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    stop()

    expect(answers[0]?.result).toMatchObject({ ok: true, data: { closed: [] } })
    expect(useLogStore.getState().entries).toMatchObject([
      { level: 'info', text: i18n.t('documents.closeGone', { path: SCENE }) },
    ])
    expect(openDocumentIds()).toContain('level')
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
  })

  // Not a failure: what went meanwhile is said as news, and the tabs after it still close.
  it('goes on closing the others past a tab that went while a question was up', async () => {
    openDocument('image', SCAN)
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    const { answers, stop } = closeAnswers()
    useLogStore.setState({ entries: [] })

    tabMenuPress('level', 'closeOthers')()
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    dock.getPanel(documentId('image', SKETCH))?.api.close()
    answer('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    stop()

    expect(answers[0]?.result).toMatchObject({ ok: true })
    expect(openDocumentIds()).toEqual(['level'])
    expect(useLogStore.getState().entries).toMatchObject([
      { level: 'info', text: i18n.t('documents.closeGone', { path: SKETCH }) },
    ])
  })

  // Saved, asked again about work that came meanwhile, its tab gone before the answer: the person
  // is told the scene was saved, not that nothing was done.
  it('tells a person the scene was saved when its tab went before the second answer', async () => {
    useLogStore.setState({ entries: [] })
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    ask.mockResolvedValueOnce('save')
    sceneSaves.mockImplementationOnce(saveSceneEditedMeanwhile)
    const answer = heldQuestion()
    const { answers, stop } = closeAnswers()
    closeTab('level')
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))

    openLevel(OTHER_SCENE, emptyLevel('Other'))
    openDocument('level', OTHER_SCENE)
    answer('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    stop()

    expect(answers[0]?.result).toMatchObject({ ok: true, data: { closed: [] } })
    expect(useLogStore.getState().entries).toMatchObject([
      { level: 'info', text: i18n.t('documents.closeSavedGone', { path: SCENE }) },
    ])
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
  })

  // Named by its scene when asked: waiting its turn, the agent finds another scene there.
  it('lets an agent waiting on the level’s tab leave another scene opened into it', async () => {
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    const answer = heldQuestion()
    closeTab('level')
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    const agent = asAgent('editor.closeDocument', { path: SCENE, discardUnsaved: true })

    openLevel(OTHER_SCENE, emptyLevel('Other'))
    openDocument('level', OTHER_SCENE)
    answer('cancel')

    await expect(agent).resolves.toMatchObject({ ok: true, data: { closed: [] } })
    expect(openDocumentIds()).toContain('level')
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
  })

  // Saved while another scene was opened into the level's tab: that one is not the close's.
  it('does not close a scene opened into the level’s tab while its own was saved', async () => {
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    sceneSaves.mockImplementationOnce(path => {
      saveSceneInPlace(path)
      openLevel(OTHER_SCENE, emptyLevel('Other'))
      openDocument('level', OTHER_SCENE)
      return { path }
    })

    const result = await asAgent('editor.closeDocument', { path: 'level', saveFirst: true })

    expect(result).toMatchObject({
      ok: true,
      data: {
        closed: [],
        notes: [expect.stringContaining(`${SCENE} was saved; its tab is not open any more`)],
      },
    })
    expect(openDocumentIds()).toContain('level')
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
  })

  // The save said it, in the person's words: the close adds no line of its own.
  it('leaves the saying to the save that wrote a person’s picture beside it', async () => {
    openDocument('image', SCAN)
    openDocument('image', SCAN_PNG)
    paintedPicture(SCAN)
    ask.mockResolvedValueOnce('save')
    pictureSaves.mockImplementationOnce(() => ({ path: SCAN, png: SCAN_PNG, written: true }))
    useLogStore.setState({ entries: [] })

    await answerOf(() => closeTab(documentId('image', SCAN)))

    expect(useLogStore.getState().entries).toEqual([])
    expect(openDocumentIds()).toContain(documentId('image', SCAN))
  })

  // Its own explicit click is not the Close other tabs that held it and stopped before it.
  it('closes a tab clicked while Close other tabs held it, once that run stopped short', async () => {
    paintedPicture(PHOTO)
    paintedPicture(SKETCH)
    const answerPhoto = heldQuestion()
    const answerSketch = heldQuestion()
    const { answers, stop } = closeAnswers()

    tabMenuPress('level', 'closeOthers')()
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    closeTab(documentId('image', SKETCH))
    answerPhoto('cancel')
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
    answerSketch('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    stop()

    expect(openPaths()).toEqual(['level', PHOTO])
  })

  // An edit landing during the agent's save is new work: refused, not "could not be saved".
  it('refuses an agent new work that landed on the scene during its save', async () => {
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    sceneSaves.mockImplementationOnce(saveSceneEditedMeanwhile)

    const result = await asAgent('editor.closeDocument', { path: 'level', saveFirst: true })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/new unsaved work came/),
    })
    expect(result).not.toMatchObject({ error: expect.stringMatching(/could not be saved/) })
    expect(openDocumentIds()).toContain('level')
  })

  // A person is asked about it again, and their second answer closes the tab.
  it('asks a person again about work that landed on the scene during their save', async () => {
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    sceneSaves.mockImplementationOnce(saveSceneEditedMeanwhile)
    ask.mockResolvedValueOnce('save').mockResolvedValueOnce('discard')

    await answerOf(() => closeTab('level'))

    expect(ask).toHaveBeenCalledTimes(2)
    expect(openDocumentIds()).not.toContain('level')
  })

  // Moved while the close waited its turn — saved as the PNG beside it —: that tab is not the
  // one named, and nothing is done to it, nor to the picture reopened under the old name.
  it('closes nothing else once the tab it named is gone by its turn', async () => {
    openDocument('image', SCAN)
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    const agent = asAgent('editor.closeDocument', { path: SCAN })

    moveDocumentTab(documentId('image', SCAN), SCAN_PNG)
    answer('cancel')

    await expect(agent).resolves.toMatchObject({
      ok: true,
      data: { closed: [], notes: [expect.stringContaining(`${SCAN} is not open any more`)] },
    })
    expect(openDocumentIds()).toContain(documentId('image', SCAN_PNG))
  })

  // Renamed while the person answered: nothing done, and said to them once.
  it('does nothing to a tab renamed while its question was on screen, saying so once', async () => {
    const MOVED = 'Images/Photo moved.png'
    paintedPicture(PHOTO)
    const answer = heldQuestion()
    useLogStore.setState({ entries: [] })
    const { answers, stop } = closeAnswers()
    closeTab(photoTab)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))

    moveDocumentTab(photoTab, MOVED)
    answer('discard')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    stop()

    const said = useLogStore.getState().entries.filter(entry => entry.text.includes(PHOTO))
    expect(said).toHaveLength(1)
    expect(openDocumentIds()).toContain(documentId('image', MOVED))
    expect(useCanvases.getState().entries[PHOTO]).toBeDefined()
  })

  // A tab opened by a path written loosely carries it written as every tab writes it.
  it('closes by its cross a tab opened by a loosely written path', async () => {
    openDocument('code', 'Scripts//Spin.ts')
    expect(openDocumentIds()).toContain('code:Scripts/Spin.ts')

    const answer = await answerOf(() => closeTab('code:Scripts/Spin.ts'))

    expect(answer.result).toMatchObject({ ok: true })
    expect(openDocumentIds()).not.toContain('code:Scripts/Spin.ts')
  })
})

describe('the open tabs, as editor.state lists them', () => {
  beforeEach(openPictures)

  it('names each tab’s kind, file and title, and whether it holds unsaved work', async () => {
    paintedPicture(PHOTO)

    const result = await asAgent('editor.state', {})

    expect(result).toMatchObject({
      ok: true,
      data: {
        documents: [
          { kind: 'level', path: SCENE, title: expect.any(String), unsaved: false },
          { kind: 'material', path: MATERIAL, unsaved: false },
          { kind: 'image', path: PHOTO, unsaved: true },
          { kind: 'image', path: SKETCH, unsaved: false },
        ],
      },
    })
  })
})

describe('the editor’s start, as editor.state says it', () => {
  afterEach(() => {
    useEditorStart.setState({ waiting: null, wayOut: false })
    useProjectStore.setState({ known: false })
  })

  it('says what it waits for while it starts, and null once it has started', async () => {
    useEditorStart.setState({
      waiting: { on: 'scene', step: 'fields', completed: 2, total: 5 },
    })
    expect(await asAgent('editor.state', {})).toMatchObject({
      ok: true,
      data: { starting: { on: 'scene', step: 'fields', completed: 2, total: 5, wayOut: false } },
    })
    useEditorStart.setState({ waiting: null })
    expect(await asAgent('editor.state', {})).toMatchObject({ ok: true, data: { starting: null } })
  })

  it('says when the way out is offered, and editor.showNow takes it', async () => {
    // Offered once the last project's reopening is known (`followEditorStart`).
    useProjectStore.setState({ known: true })
    useEditorStart.setState({
      waiting: { on: 'scene', step: 'network', completed: null, total: null },
      wayOut: true,
    })
    expect(await asAgent('editor.state', {})).toMatchObject({
      data: { starting: { on: 'scene', wayOut: true } },
    })
    expect(await asAgent('editor.showNow', {})).toMatchObject({
      ok: true,
      data: { starting: null },
    })
    expect(useEditorStart.getState().waiting).toBeNull()
  })

  // Asked for alone, a panel the loading keeps off is refused: a success would say it is shown.
  it('refuses editor.showPanel while it loads, saying when to ask again', async () => {
    useEditorStart.setState({
      waiting: { on: 'scene', step: null, completed: null, total: null },
    })
    expect(await asAgent('editor.showPanel', { panel: 'history' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/loading: editor\.state says when it is done/),
    })
  })
})
