// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { renderHook } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { DEFAULT_CANVAS, pixelLayer, textLayer } from '@/engines/canvas/canvasState'
import { addLayer, removeLayer } from '@/engines/canvas/commands'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { runCommand } from '@/features/shell/commandRunner'
import { entryUnavailable } from '@/features/shell/menuRunner'
import { menuRows, MENUS, type MenuRowEntry } from '@/features/shell/menus'
import { useDocumentVerbs } from '@/hooks/useDocumentKeys'
import { i18n } from '@/i18n/i18n'
import {
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  runCanvasCommand,
} from '@/stores/canvases'
import { typingOf, useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_KEYS } from './imageKeys'
import { PICTURE_STORES } from './imageMenus'
import { REFUSAL_KEYS } from './layerRules'

/** Édition and Image over a picture: a row its action would refuse is greyed, saying why. */

const WALL = 'Textures/Wall.png'

const rows = (): MenuRowEntry[] => MENUS.flatMap(menuRows)

/** Why Édition's row of `verb` is greyed over the picture, or null. */
const editRefusal = (verb: string): string | null => {
  const row = rows().find(one => 'front' in one && one.front === verb)
  if (!row) throw new Error(`no Édition row for ${verb}`)
  return entryUnavailable(row)
}

/** Why the Image menu's row of `binding` is greyed, or null. */
const imageRefusal = (binding: string): string | null => {
  const row = rows().find(one => 'binding' in one && one.binding === binding)
  if (!row) throw new Error(`no row for ${binding}`)
  return entryUnavailable(row)
}

const ready = () => markCanvasReady(canvasEntryOf(WALL)?.generation ?? 0)

let unmount = (): void => undefined

beforeAll(() => {
  registerAllActions()
  useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
})

beforeEach(() => {
  const layers = [pixelLayer('wall', 'Wall')]
  holdCanvas(WALL, { ...DEFAULT_CANVAS, layers, activeLayerId: 'wall' }, [])
  useFrontDocument.setState({ id: documentId('image', WALL) })
  unmount = renderHook(() => useDocumentVerbs(true, WALL, IMAGE_KEYS, PICTURE_STORES)).unmount
})

afterEach(() => {
  unmount()
  useFrontDocument.setState({ id: null })
  useCanvasViews.getState().forget(WALL)
  forgetCanvas(WALL)
})

describe('Édition over a picture', () => {
  it('greys Undo and Redo on a picture just opened, and lights Undo after a step', () => {
    ready()

    expect(editRefusal('undo')).toBe(i18n.t('menus.needs.nothingToUndo'))
    expect(editRefusal('redo')).toBe(i18n.t('menus.needs.nothingToRedo'))

    runCanvasCommand(WALL, addLayer(pixelLayer('ink', 'Ink')))
    expect(editRefusal('undo')).toBeNull()
  })

  it('greys Delete on the last layer to paint on, as the action refuses it', () => {
    ready()

    expect(editRefusal('delete')).toBe(i18n.t(REFUSAL_KEYS.removeLast))
    expect(editRefusal('duplicate')).toBeNull()
  })

  it('waits on the picture opening, saying so', () => {
    const loading = i18n.t('imageMenu.needs.loading')

    expect(editRefusal('selectAll')).toBe(loading)
    expect(imageRefusal('canvas.flatten')).toBe(loading)
  })
})

describe('the Image menu while a caption is typed', () => {
  /** The picture holding a pixel layer under a caption, the caption typed into. */
  const typing = () => {
    const layers = [pixelLayer('wall', 'Wall'), textLayer('words', 'Hello', { x: 0, y: 0 })]
    holdCanvas(WALL, { ...DEFAULT_CANVAS, layers, activeLayerId: 'words' }, [])
    ready()
    useCanvasViews.getState().setTyping(WALL, 'words')
  }

  // A field hears only the view's chords, so ⌘E there merges nothing: the menu's rows, clicked,
  // stay offered as their rules say — the caption's field ends once its layer goes.
  it('offers what changes the stack as its rules say, a caption typed or not', () => {
    typing()

    expect(imageRefusal('canvas.mergeDown')).toBeNull()
    expect(editRefusal('delete')).toBeNull()
    expect(editRefusal('group')).toBeNull()
    expect(imageRefusal('canvas.zoomIn')).toBeNull()
    expect(imageRefusal('canvas.toolBrush')).toBeNull()
  })

  // The Layers panel's trash takes the caption from under its field, which no blur reports.
  it('lets go of the caption typed once it is deleted under its field', () => {
    typing()

    runCanvasCommand(WALL, removeLayer('words'))

    const stack = canvasEntryOf(WALL)?.state
    expect(typingOf(useCanvasViews.getState(), WALL, stack)).toBeNull()
    expect(imageRefusal('canvas.mergeDown')).toBe(i18n.t(REFUSAL_KEYS.mergeNone))
    expect(imageRefusal('canvas.newLayer')).toBeNull()
  })
})

describe('Grouper and Dégrouper over a picture', () => {
  // ⌘G is Édition's row on a picture as on the level: one road, greyed as the action refuses.
  it('group the selected layers through Édition, and its key', () => {
    ready()

    expect(editRefusal('ungroup')).toBe(i18n.t(REFUSAL_KEYS.notGroup))
    expect(editRefusal('group')).toBeNull()
    expect(runCommand('scene.group')).toBe(true)
  })
})
