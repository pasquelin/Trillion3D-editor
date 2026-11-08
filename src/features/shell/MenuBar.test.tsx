// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createPanelsStore, PanelsProvider } from '@pasquelin/panels'
import { act, render, renderHook, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { createDocumentOfKind } from '@/features/document/newDocument'
import type { CreatableKind } from '@/features/document/creatable'
import { materialDocuments } from '@/features/material/materialDocuments'
import { newInstance } from '@/model/materialAsset'
import type { Project } from '@/model/project'
import { DEFAULT_CANVAS, pixelLayer } from '@/engines/canvas/canvasState'
import { addLayer } from '@/engines/canvas/commands'
import { IMAGE_KEYS } from '@/features/image/imageKeys'
import { PICTURE_STORES } from '@/features/image/imageMenus'
import { useDocumentVerbs } from '@/hooks/useDocumentKeys'
import {
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  runCanvasCommand,
} from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { COMMANDS } from './commands'
import { documentId, useFrontDocument } from './documents'
import { setMaximized } from './maximize'
import { MenuBar } from './MenuBar'
import type { CommandId } from './commands'

vi.mock('./commands', () => ({
  COMMANDS: { newDocument: vi.fn(), newProject: vi.fn() },
}))

vi.mock('@/features/document/newDocument', () => ({ createDocumentOfKind: vi.fn() }))

const PROJECT: Project = {
  format: 't3d-project',
  version: 1,
  id: 'p-test',
  name: 'Test',
  description: '',
  startLevel: '',
  created: 0,
  template: 'basic',
}

function renderBar() {
  render(
    <PanelsProvider store={createPanelsStore()} storage={null}>
      <MenuBar />
    </PanelsProvider>,
  )
}

async function openNewFile() {
  await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))
  await userEvent.click(screen.getByRole('menuitem', { name: /^Nouveau fichier/ }))
}

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({ project: PROJECT })
})

describe('Window over a material', () => {
  const PATH = 'Materials/Glass.mtlx'

  // Brought forward before its file is read, it counts as one with a graph: the rows follow the
  // read, with no other tab coming forward for them to be worked out again.
  it('takes the graph’s panels away once the file reads as an instance', async () => {
    materialDocuments.forget(PATH)
    useFrontDocument.setState({ id: documentId('material', PATH) })
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fenêtre' }))
    expect(screen.queryByRole('menuitemcheckbox', { name: /^Palette/ })).toBeTruthy()

    act(() => void materialDocuments.hold(PATH, newInstance('Materials/Parent.mtlx')))

    await waitFor(() =>
      expect(screen.queryByRole('menuitemcheckbox', { name: /^Palette/ })).toBeNull(),
    )
    materialDocuments.forget(PATH)
    useFrontDocument.setState({ id: null })
  })
})

describe('Window over a picture', () => {
  const PATH = 'Textures/Wall.png'

  // A switch of the picture's own view is read off its store, not the editor's: an agent's
  // `image.setView` ticks the open menu as a click would.
  it('ticks the rulers again when they are turned off while the menu is open', async () => {
    holdCanvas(PATH, DEFAULT_CANVAS, [])
    useFrontDocument.setState({ id: documentId('image', PATH) })
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fenêtre' }))
    const rulers = () => screen.getByRole('menuitemcheckbox', { name: /^Règles/ })
    expect(rulers().getAttribute('aria-checked')).toBe('true')

    act(() => useCanvasViews.getState().setView(PATH, { rulers: false }))

    expect(rulers().getAttribute('aria-checked')).toBe('false')
    forgetCanvas(PATH)
    useCanvasViews.getState().forget(PATH)
    useFrontDocument.setState({ id: null })
  })
})

describe('Window over the level', () => {
  // One form of switch: the editor's own and the dock's alike, each followed in the store it reads.
  it('ticks Snapping and Maximize again when they change while the menu is open', async () => {
    useFrontDocument.setState({ id: documentId('level', 'Maps/a.json') })
    useEditorStore.setState({ snapping: false })
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fenêtre' }))
    const snapping = () => screen.getByRole('menuitemcheckbox', { name: /^Magnétisme/ })
    expect(snapping().getAttribute('aria-checked')).toBe('false')

    act(() => useEditorStore.setState({ snapping: true }))
    expect(snapping().getAttribute('aria-checked')).toBe('true')

    await userEvent.click(screen.getByRole('menuitem', { name: /^Afficher/ }))
    const maximize = () => screen.getByRole('menuitemcheckbox', { name: /^Agrandir la vue/ })
    expect(maximize().getAttribute('aria-checked')).toBe('false')
    act(() => void setMaximized(true))
    expect(maximize().getAttribute('aria-checked')).toBe('true')

    act(() => void setMaximized(false))
    useFrontDocument.setState({ id: null })
  })
})

describe('File › New', () => {
  it.each<[RegExp, CommandId]>([
    [/^Nouveau…/, 'newDocument'],
    [/^Nouveau projet…/, 'newProject'],
  ])('« %s » runs %s, as ADS’s File menu does', async (label, command) => {
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))

    await userEvent.click(screen.getByRole('menuitem', { name: label }))

    expect(COMMANDS[command]).toHaveBeenCalledOnce()
  })

  it('opens its rows to the side, the menu under it still up', async () => {
    renderBar()
    await openNewFile()

    expect(screen.getAllByRole('menu')).toHaveLength(2)
    expect(screen.getByRole('menuitem', { name: /^Interface/ })).toBeTruthy()
  })

  it.each<[string, CreatableKind]>([
    ['Scène', 'level'],
    ['Interface', 'gui'],
    ['Script', 'script'],
  ])('« %s » opens the window on its section and closes every menu', async (label, kind) => {
    renderBar()
    await openNewFile()

    await userEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${label}`) }))

    expect(createDocumentOfKind).toHaveBeenCalledWith(kind)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  /** `aria-disabled` rather than `disabled`: a disabled button gets no hover, so the tip saying
   * why it is greyed never showed. The row still refuses the press. */
  it('greys its rows without a project, as a document needs one', async () => {
    useProjectStore.setState({ project: null })
    renderBar()
    await openNewFile()

    const row = screen.getByRole('menuitem', { name: /^Scène/ })
    expect(row).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(row)
    expect(createDocumentOfKind).not.toHaveBeenCalled()
  })

  it('opens from the keyboard and comes back with ArrowLeft', async () => {
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))
    const row = screen.getByRole('menuitem', { name: /^Nouveau fichier/ })
    row.focus()

    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getAllByRole('menu')).toHaveLength(2)

    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(document.activeElement).toBe(row)
  })
})

describe('menus over a picture that loads, then changes, while they are open', () => {
  const PATH = 'Textures/Wall.png'

  /** The picture held as its tab does, its pixels not read yet. */
  const opening = () => {
    const layers = [pixelLayer('wall', 'Wall'), pixelLayer('ink', 'Ink')]
    holdCanvas(PATH, { ...DEFAULT_CANVAS, layers, activeLayerId: 'ink' }, [])
    useFrontDocument.setState({ id: documentId('image', PATH) })
  }
  const read = () => markCanvasReady(canvasEntryOf(PATH)?.generation ?? 0)
  const row = (name: RegExp) => screen.getByRole('menuitem', { name })

  beforeAll(registerAllActions)

  // The picture's actions want a project's files to read and write.
  beforeEach(() => useProjectStore.setState({ fs: memoryFileSystem({}) }))

  afterEach(() => {
    forgetCanvas(PATH)
    useCanvasViews.getState().forget(PATH)
    useFrontDocument.setState({ id: null })
  })

  // Each row says which stores its refusal reads (`follows`): the menu follows them while open.
  it('wakes the Image menu’s rows once the picture is read', async () => {
    opening()
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Image' }))
    expect(row(/^Nouveau calque/)).toHaveAttribute('aria-disabled', 'true')

    act(read)

    expect(row(/^Nouveau calque/)).not.toHaveAttribute('aria-disabled', 'true')
  })

  // Édition's rows are the picture's verbs: greyed by what its surfaces and its history say.
  it('wakes Édition’s Delete once the picture is read, and its Undo after an edit', async () => {
    opening()
    const verbs = renderHook(() => useDocumentVerbs(true, PATH, IMAGE_KEYS, PICTURE_STORES))
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Édition' }))
    expect(row(/^Supprimer/)).toHaveAttribute('aria-disabled', 'true')
    expect(row(/^Annuler/)).toHaveAttribute('aria-disabled', 'true')

    act(read)
    expect(row(/^Supprimer/)).not.toHaveAttribute('aria-disabled', 'true')
    expect(row(/^Annuler/)).toHaveAttribute('aria-disabled', 'true')

    act(() => void runCanvasCommand(PATH, addLayer(pixelLayer('more', 'More'))))
    expect(row(/^Annuler/)).not.toHaveAttribute('aria-disabled', 'true')
    verbs.unmount()
  })
})
