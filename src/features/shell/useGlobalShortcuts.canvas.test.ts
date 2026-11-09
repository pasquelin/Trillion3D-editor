// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { renderHook } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { DEFAULT_CANVAS, pixelLayer, textLayer } from '@/engines/canvas/canvasState'
import { addLayer } from '@/engines/canvas/commands'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { IS_MAC } from '@/helpers/platform'
import {
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  runCanvasCommand,
} from '@/stores/canvases'
import { selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { fakeCanvasHost } from '@/features/image/canvasHost-fixtures'
import { holdCanvasHost } from '@/features/image/canvasHosts'
import { PICTURE_STORES } from '@/features/image/imageMenus'
import { IMAGE_KEYS } from '@/features/image/imageKeys'
import { useDocumentVerbs } from '@/hooks/useDocumentKeys'
import { holdFrontScope } from './frontVerbs'
import { useGlobalShortcuts } from './useGlobalShortcuts'

const WALL = 'Textures/Wall.png'

/** A picture's keys heard page-wide, from anywhere a field does not use them. */
let letGo = (): void => undefined

/** The picture's pixels held by a double, as its engine would: an edit waits for them. */
let releaseHost = (): void => undefined

/** The `key` a code types, as the predicate of who takes a key reads it. */
const KEY_OF: Record<string, string> = { Enter: 'Enter', Space: ' ', Escape: 'Escape' }

const press = (code: string, from: Element = document.body, init: KeyboardEventInit = {}) => {
  const key = code.startsWith('Arrow')
    ? code
    : code.startsWith('Key')
      ? code.slice(3).toLowerCase()
      : (KEY_OF[code] ?? '')
  const event = new KeyboardEvent('keydown', {
    code,
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  from.dispatchEvent(event)
  return event
}

/** What an action run from a key has written, once its promise has settled. */
const settled = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

const armed = () => toolOf(useCanvasViews.getState(), WALL).armed

/** ⌘ on a Mac, Ctrl elsewhere: the keymap's `Meta`. */
const CHORD: KeyboardEventInit = IS_MAC ? { metaKey: true } : { ctrlKey: true }

const element = (tag: string, type?: string, within: Element = document.body) => {
  const made = within.appendChild(document.createElement(tag))
  if (made instanceof HTMLInputElement && type) made.type = type
  return made
}

/** A row of a tree, as `Tree` draws the Layers panel's. */
const treeRow = () => {
  const tree = element('ul')
  tree.setAttribute('role', 'tree')
  const row = element('li', undefined, tree)
  row.setAttribute('role', 'treeitem')
  row.tabIndex = 0
  return row
}

/** The actions the keys ran, by name. */
const ran: string[] = []

beforeAll(() => {
  registerAllActions()
  useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
  onAction(event => ran.push(event.name))
})

beforeEach(() => {
  ran.length = 0
  holdCanvas(WALL, { ...DEFAULT_CANVAS, layers: [pixelLayer('layer-1', 'Wall')] }, [])
  const generation = canvasEntryOf(WALL)?.generation ?? 0
  releaseHost = holdCanvasHost(generation, fakeCanvasHost())
  markCanvasReady(generation)
  useFrontDocument.setState({ id: documentId('image', WALL) })
  renderHook(() => useGlobalShortcuts())
  letGo = holdFrontScope('canvas')
})

afterEach(() => {
  letGo()
  releaseHost()
  document.body.replaceChildren()
  useFrontDocument.setState({ id: null })
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
})

describe('the keys of a picture’s tab, heard page-wide', () => {
  it('runs a tool’s menu row on its key', async () => {
    const event = press('KeyE')
    await settled()

    expect(event.defaultPrevented).toBe(true)
    expect(armed()).toBe('eraser')
  })

  it('hears nothing of the canvas once its tab lets the scope go', async () => {
    letGo()

    press('KeyB')
    await settled()

    expect(armed()).toBe('move')
  })

  // The level answers its keys from the Outliner; a picture from Calques, the same way.
  it('hears its keys from a panel’s row, and from a colour square just picked', async () => {
    press('KeyE', treeRow())
    await settled()
    expect(armed()).toBe('eraser')

    press('KeyB', element('input', 'color'))
    await settled()
    expect(armed()).toBe('brush')
  })

  it('leaves a text field its letters, a slider its arrows, but not a chord it has no use for', async () => {
    const field = element('input')
    press('KeyE', field)
    await settled()

    expect(armed()).toBe('move')
    expect(press('ArrowRight', element('input', 'range')).defaultPrevented).toBe(false)
    expect(press('KeyR', field, CHORD).defaultPrevented).toBe(true)
  })

  // A tree takes its arrows (`Tree`): what it took never nudges the layer.
  it('leaves a key a surface already took', async () => {
    const row = element('div')
    row.addEventListener('keydown', event => event.preventDefault())

    press('KeyE', row)
    await settled()

    expect(armed()).toBe('move')
  })

  // A button, a tick, a link: Enter and Space press them, as the browser does once the key is let
  // through — the crop waiting for Enter does not take it from them.
  it('leaves Enter and Space to a focused button or tick, a crop drawn or not', async () => {
    useCanvasViews.getState().setCropFrame(WALL, { x: 0, y: 0, width: 4, height: 4 })

    const enter = press('Enter', element('button'))
    const space = press('Space', element('input', 'checkbox'))
    await settled()

    expect(enter.defaultPrevented).toBe(false)
    expect(space.defaultPrevented).toBe(false)
    expect(ran).toEqual([])
  })

  // Greyed, a bare key is the page's — Enter with no crop drawn —, a ⌘ chord still the tab's:
  // ⌘E merging nothing must not reach the browser either.
  it('leaves a greyed row’s bare key to the page, and takes its ⌘ chord', async () => {
    const enter = press('Enter')
    const merge = press('KeyE', document.body, CHORD)
    await settled()

    expect(enter.defaultPrevented).toBe(false)
    expect(merge.defaultPrevented).toBe(true)
    expect(ran).toEqual([])
  })

  // The crop and a filter being set take turns on Enter: never both pending, each answers it alone.
  it('applies on Enter whichever of a crop frame and a filter being set is pending', async () => {
    useCanvasViews.getState().setCropFrame(WALL, { x: 0, y: 0, width: 4, height: 4 })
    press('Enter')
    await settled()
    useCanvasViews.getState().setFiltering(WALL, {
      filter: 'median',
      settings: { radius: 1 },
      layerId: 'layer-1',
      surface: 'pixels',
    })
    const enter = press('Enter')
    await settled()

    expect(enter.defaultPrevented).toBe(true)
    expect(ran).toEqual(['image.crop', 'image.applyFilter'])
  })

  // Esc takes turns as ⏎ does: what is pending on the picture first, in its order, then Deselect.
  it('lets go on Esc of the filter set, then the pen’s subpath, then the crop, then the selection', async () => {
    renderHook(() => useDocumentVerbs(true, WALL, IMAGE_KEYS, PICTURE_STORES))
    let drawing = true
    releaseHost()
    releaseHost = holdCanvasHost(
      canvasEntryOf(WALL)?.generation ?? 0,
      fakeCanvasHost([], {
        penDrawing: () => drawing,
        endPenPath: () => {
          drawing = false
          return true
        },
      }),
    )
    const views = useCanvasViews.getState()
    views.setSelection(WALL, { kind: 'rect', rect: { x: 0, y: 0, width: 4, height: 4 } })
    views.setCropFrame(WALL, { x: 0, y: 0, width: 4, height: 4 })
    views.setFiltering(WALL, {
      filter: 'median',
      settings: { radius: 1 },
      layerId: 'layer-1',
      surface: 'pixels',
    })

    for (let step = 0; step < 4; step += 1) {
      expect(press('Escape').defaultPrevented).toBe(true)
      await settled()
    }

    expect(ran).toEqual([
      'image.cancelFilter',
      'image.endSubpath',
      'image.cancelCrop',
      'image.deselect',
    ])
    expect(selectionOf(useCanvasViews.getState(), WALL)).toBeNull()
  })

  it('nudges the layer on an arrow from the canvas or a tick, never from a tree or a radio', async () => {
    const radio = element('input', 'radio')
    const fromTree = press('ArrowRight', treeRow())
    const fromRadio = press('ArrowRight', radio)
    await settled()
    expect(fromTree.defaultPrevented).toBe(false)
    expect(fromRadio.defaultPrevented).toBe(false)
    expect(ran).toEqual([])

    press('ArrowRight')
    press('ArrowLeft', element('input', 'checkbox'))
    await settled()
    expect(ran).toEqual(['image.nudge', 'image.nudge'])
  })

  // The tab holds its scope while a caption is typed: ⌘= zooms the picture, not the page, and the
  // field keeps its letters and the chords it has a use for, or that would change the stack.
  it('zooms the picture on ⌘= from a caption’s field, and leaves it ⌘E', async () => {
    runCanvasCommand(WALL, addLayer(textLayer('words', 'Hello', { x: 0, y: 0 })))
    useCanvasViews.getState().setTyping(WALL, 'words')
    const caption = element('textarea')

    const zoom = press('Equal', caption, { ...CHORD, key: '=' })
    const merge = press('KeyE', caption, CHORD)
    const letter = press('KeyB', caption)
    await settled()

    expect(zoom.defaultPrevented).toBe(true)
    expect(merge.defaultPrevented).toBe(false)
    expect(letter.defaultPrevented).toBe(false)
    expect(ran).toEqual(['image.zoom'])
    expect(armed()).toBe('move')
  })

  // A number typed in Details, then ⌘E: the stack stays as it was, as from any field.
  it('merges nothing on ⌘E from a number field, and merges from the page', async () => {
    runCanvasCommand(WALL, addLayer(pixelLayer('ink', 'Ink')))
    const number = element('input', 'number')

    expect(press('KeyE', number, CHORD).defaultPrevented).toBe(false)
    await settled()
    expect(ran).toEqual([])

    expect(press('KeyE', document.body, CHORD).defaultPrevented).toBe(true)
    await settled()
    expect(ran).toEqual(['image.mergeDown'])
  })

  // A held arrow nudges on every repeat, as every editor's does; a held letter arms once.
  it('runs again on a held key only what steps on while held', async () => {
    press('ArrowRight', document.body, { repeat: true })
    press('KeyE', document.body, { repeat: true })
    await settled()

    expect(ran).toEqual(['image.nudge'])
    expect(armed()).toBe('move')
  })
})
