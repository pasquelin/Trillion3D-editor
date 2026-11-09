// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { commandFor, commandsIn, conflicts } from '@shared/domain/command'
import { registerAllActions } from '@/core/actions/catalog'
import { actionNamed } from '@/core/actions/registry'
import {
  DEFAULT_CANVAS,
  groupLayer,
  pixelLayer,
  textLayer,
  type CanvasState,
  type Layer,
} from '@/engines/canvas/canvasState'
import { runCommand } from '@/features/shell/commandRunner'
import { entryChecked } from '@/features/shell/menuRunner'
import { menuRows, MENUS, shownMenus, type MenuRowEntry } from '@/features/shell/menus'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { openOfView, panelRefusal, panelsOffered, type PanelState } from '@/features/shell/panels'
import { i18n } from '@/i18n/i18n'
import { isDecodedPicture } from '@/model/project'
import { canvasEntryOf, forgetCanvas, holdCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_EXPORT_MENU, IMAGE_MENU, IMAGE_VIEW_ROWS } from './imageMenus'
import {
  armingCommand,
  engineToolOf,
  groupOf,
  IMAGE_TOOL_IDS,
  IMAGE_TOOLS,
  placesImage,
  toolArming,
} from './imageTools'
import { stackMenuRows } from './components/layerMenu'
import { REFUSAL_KEYS } from './layerRules'
import { PICTURE_KINDS } from './pictureKinds'

const PICTURE: PanelState = { documentKind: 'image', materialType: null, picture: true }
const FILM: PanelState = { documentKind: 'image', materialType: null }
const LEVEL: PanelState = { documentKind: 'level', materialType: null }

const WALL = 'Textures/Wall.png'

/** Every row of the menu bar, its submenus' included. */
const allRows = (): MenuRowEntry[] => MENUS.flatMap(menuRows)

beforeAll(() => registerAllActions())

afterEach(() => {
  useFrontDocument.setState({ id: null })
  useCanvasViews.getState().forget(WALL)
  forgetCanvas(WALL)
})

describe('the image editor in the menus', () => {
  it('gives every command of a picture’s tab one menu row, so its key does what the row does', () => {
    const bound = allRows().flatMap(row => ('binding' in row && row.binding ? [row.binding] : []))

    for (const { id } of commandsIn('canvas'))
      expect(bound.filter(one => one === id)).toHaveLength(1)
  })

  it('runs only actions that exist', () => {
    const rows = [...menuRows(IMAGE_MENU), ...IMAGE_VIEW_ROWS]
    for (const row of rows)
      if (row.type === 'action') expect(actionNamed(row.action), row.action).toBeTruthy()
  })

  it('arms every tool of the column from the Tools submenu', () => {
    expect(toolArming().map(entry => entry.tool)).toEqual(IMAGE_TOOL_IDS)
    expect(toolArming().every(entry => entry.icon)).toBe(true)
    const armed = menuRows(IMAGE_MENU).flatMap(row =>
      row.type === 'action' && row.action === 'image.setTool' && row.input ? [row.input] : [],
    )
    expect(armed).toEqual(expect.arrayContaining(IMAGE_TOOL_IDS.map(tool => ({ tool }))))
  })

  // A fourth way to select, beside the marquees and the lasso, on the key common editors give it.
  it('arms the magic wand with W, a mode of the selection button', () => {
    expect(commandFor('KeyW', 'canvas', {})).toBe('canvas.toolSelectWand')
    expect(conflicts({})).not.toContain('canvas.toolSelectWand')
    expect(groupOf('selectWand')).toEqual({ group: 'region', mode: 'wand' })
    expect(engineToolOf('selectWand')).toEqual({ tool: 'wand', selection: null, shape: null })
  })

  // S, as common editors give it; ⌘S is the save, a chord of its own.
  it('arms the clone stamp with S, a button of its own in the column', () => {
    expect(commandFor('KeyS', 'canvas', {})).toBe('canvas.toolClone')
    expect(conflicts({})).not.toContain('canvas.toolClone')
    expect(groupOf('clone')).toEqual({ group: 'clone', mode: undefined })
    expect(engineToolOf('clone')).toEqual({ tool: 'clone', selection: null, shape: null })
  })

  // R, as common editors give it, and ⇧R for its other mode: two modes of one button.
  it('arms the blur with R and the sharpen with ⇧R, the two modes of one button', () => {
    expect(commandFor('KeyR', 'canvas', {})).toBe('canvas.toolBlur')
    expect(commandFor('Shift+KeyR', 'canvas', {})).toBe('canvas.toolSharpen')
    expect(conflicts({})).not.toContain('canvas.toolBlur')
    expect(conflicts({})).not.toContain('canvas.toolSharpen')
    expect(groupOf('blur')).toEqual({ group: 'retouch', mode: 'blur' })
    expect(groupOf('sharpen')).toEqual({ group: 'retouch', mode: 'sharpen' })
    expect(engineToolOf('sharpen')).toEqual({ tool: 'sharpen', selection: null, shape: null })
  })

  // G, as common editors give it, and ⇧G for its other mode: two modes of one button.
  it('arms the bucket with G and the gradient with ⇧G, the two modes of one button', () => {
    expect(commandFor('KeyG', 'canvas', {})).toBe('canvas.toolFill')
    expect(commandFor('Shift+KeyG', 'canvas', {})).toBe('canvas.toolGradient')
    expect(conflicts({})).not.toContain('canvas.toolFill')
    expect(conflicts({})).not.toContain('canvas.toolGradient')
    expect(groupOf('fill')).toEqual({ group: 'fill', mode: 'fill' })
    expect(groupOf('gradient')).toEqual({ group: 'fill', mode: 'gradient' })
    expect(engineToolOf('gradient')).toEqual({ tool: 'gradient', selection: null, shape: null })
  })

  // Photoshop's P, and the second tool of the frame's and the type's buttons on ⇧, as the others.
  it('arms the pen with P, the slices with ⇧C and words on a path with ⇧T, modes of their buttons', () => {
    expect(commandFor('KeyP', 'canvas', {})).toBe('canvas.toolPen')
    expect(commandFor('Shift+KeyC', 'canvas', {})).toBe('canvas.toolSlice')
    expect(commandFor('Shift+KeyT', 'canvas', {})).toBe('canvas.toolTextPath')
    for (const id of ['canvas.toolPen', 'canvas.toolSlice', 'canvas.toolTextPath'])
      expect(conflicts({})).not.toContain(id)
    expect(groupOf('pen')).toEqual({ group: 'paint', mode: 'pen' })
    expect(groupOf('slice')).toEqual({ group: 'frame', mode: 'slice' })
    expect(groupOf('textPath')).toEqual({ group: 'text', mode: 'path' })
    expect(engineToolOf('textPath')).toEqual({ tool: 'textPath', selection: null, shape: null })
  })

  it('greys no tool of the column, and has no Section', () => {
    const modes = IMAGE_TOOLS.flatMap(tool => tool.modes ?? [])
    expect(modes.filter(mode => mode.disabled)).toEqual([])
    expect(modes.map(mode => mode.id)).not.toContain('section')
  })

  it('places a picture from « Image… » and from Image › Place a picture, one command', () => {
    expect(placesImage('shape', 'image')).toBe(true)
    expect(placesImage('shape', 'star')).toBe(false)
    expect(armingCommand('shape', 'image')).toBe('canvas.placeImage')
    const row = menuRows(IMAGE_MENU).find(
      one => 'binding' in one && one.binding === 'canvas.placeImage',
    )
    expect(row).toMatchObject({ type: 'command', command: 'placeImage' })
  })

  it('exports the slices from File › Export the picture, greyed while there are none', () => {
    useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
    holdCanvas(WALL, DEFAULT_CANVAS, [])
    markCanvasReady(canvasEntryOf(WALL)?.generation ?? 0)
    useFrontDocument.setState({ id: documentId('image', WALL) })
    const row = IMAGE_EXPORT_MENU.entries.find(
      one => one.type === 'action' && one.action === 'image.exportSlices',
    )
    if (row?.type !== 'action') throw new Error('no row')

    expect(row.refuses?.()).toBe(i18n.t(REFUSAL_KEYS.noSlices))
  })

  it('offers the Image menu and the picture’s view only while a picture is in front', () => {
    const ids = (state: PanelState) => shownMenus(state).map(menu => menu.id)
    const rows = (state: PanelState) => shownMenus(state).flatMap(menuRows)

    expect(ids(PICTURE)).toContain('image')
    expect(ids(FILM)).not.toContain('image')
    expect(ids(LEVEL)).not.toContain('image')
    expect(rows(PICTURE)).toEqual(expect.arrayContaining([...IMAGE_VIEW_ROWS]))
    expect(rows(LEVEL)).not.toEqual(expect.arrayContaining([IMAGE_VIEW_ROWS[0]]))
  })

  it('ticks the view switches from the picture in front', () => {
    useFrontDocument.setState({ id: documentId('image', WALL) })
    useCanvasViews.getState().setView(WALL, { rulers: false })
    const switchOf = (field: string) =>
      IMAGE_VIEW_ROWS.find(row => row.type === 'toggle' && 'field' in row && row.field === field)
    const rulers = switchOf('rulers')
    const grid = switchOf('grid')
    if (!rulers || !grid) throw new Error('no switch')

    expect(entryChecked(rulers)).toBe(false)
    expect(entryChecked(grid)).toBe(true)
  })

  it('names the pictures its panels wait for as the editor opens them, one list', () => {
    expect(panelRefusal('layers', LEVEL)).toContain(PICTURE_KINDS)
    for (const kind of PICTURE_KINDS.split(', '))
      expect(isDecodedPicture(`Textures/Wall${kind}`)).toBe(true)
  })

  it('offers a picture its Layers, Details and Text panels, opened on Layers over Details', () => {
    const offered = (state: PanelState) => panelsOffered('select', state).map(spec => spec.id)

    expect(offered(PICTURE)).toEqual(expect.arrayContaining(['layers', 'details', 'text']))
    expect(offered(FILM)).not.toEqual(expect.arrayContaining(['layers']))
    expect(offered(LEVEL)).not.toContain('layers')
    expect(openOfView('image').right).toEqual({ primary: 'layers', secondary: 'details' })
  })
})

/** The picture held, its pixels read as its tab's engine reads them: what its rows wait on. */
function hold(state: CanvasState): void {
  holdCanvas(WALL, state, [])
  markCanvasReady(canvasEntryOf(WALL)?.generation ?? 0)
}

describe('the rows of the Image menu an action would refuse', () => {
  /** The picture in front, holding `layers` bottom first, `active` armed. */
  function front(layers: Layer[], active: string): void {
    useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
    hold({ ...DEFAULT_CANVAS, layers, activeLayerId: active })
    useFrontDocument.setState({ id: documentId('image', WALL) })
  }

  /** Why the row of `binding` is greyed, or null. */
  const why = (binding: string): string | null => {
    const row = menuRows(IMAGE_MENU).find(one => 'binding' in one && one.binding === binding)
    if (row?.type !== 'action') throw new Error(`no row for ${binding}`)
    return row.refuses?.() ?? null
  }

  const said = (key: string) => i18n.t(key)

  const locked = { pixels: true, position: true, alpha: false }

  it('greys Flatten and Merge down on one plain layer, and leaves the rest', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')

    expect(why('canvas.flatten')).toBe(said(REFUSAL_KEYS.flat))
    expect(why('canvas.mergeDown')).toBe(said(REFUSAL_KEYS.mergeNone))
    expect(why('canvas.fill')).toBeNull()
    expect(why('canvas.nudgeLeft')).toBeNull()
  })

  it('greys Fill, Clear and the nudges of a padlocked layer, each saying why', () => {
    front([pixelLayer('wall', 'Wall'), { ...pixelLayer('ink', 'Ink'), locked }], 'ink')

    expect(why('canvas.fill')).toBe(said(REFUSAL_KEYS.paintLocked))
    expect(why('canvas.clear')).toBe(said(REFUSAL_KEYS.paintLocked))
    expect(why('canvas.nudgeRightFar')).toBe(said(REFUSAL_KEYS.positionLocked))
    expect(why('canvas.mergeDown')).toBeNull()
    expect(why('canvas.flatten')).toBeNull()
  })

  it('greys Fill on a caption, a shape’s kin, and on a group', () => {
    const caption = textLayer('words', 'Hello', { x: 0, y: 0 })
    front([pixelLayer('wall', 'Wall'), caption], 'words')
    expect(why('canvas.fill')).toBe(said(REFUSAL_KEYS.paintDrawn))

    forgetCanvas(WALL)
    front([groupLayer('group', 'Group', [pixelLayer('wall', 'Wall')])], 'group')
    expect(why('canvas.fill')).toBe(said(REFUSAL_KEYS.paintNoPixels))
  })

  it('greys Fill on a layer crushed to nothing, as the engine declines to paint it', () => {
    const wall = pixelLayer('wall', 'Wall')
    front([{ ...wall, transform: { ...wall.transform, scaleY: 0 } }], 'wall')

    expect(why('canvas.fill')).toBe(said(REFUSAL_KEYS.paintCrushed))
  })

  // The engine places a layer under every group it hangs in: a group crushed crushes the layer.
  it('greys Fill on a layer of a group crushed to nothing, as the engine declines to paint it', () => {
    const group = groupLayer('group', 'Group', [pixelLayer('wall', 'Wall')])
    front([{ ...group, transform: { ...group.transform, scaleX: 0 } }], 'wall')

    expect(why('canvas.fill')).toBe(said(REFUSAL_KEYS.paintCrushed))
    expect(why('canvas.clear')).toBe(said(REFUSAL_KEYS.paintCrushed))
  })

  it('greys Apply and Cancel crop without a frame, as both actions refuse', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')

    expect(why('canvas.cropApply')).toBe(said(REFUSAL_KEYS.noCropFrame))
    expect(why('canvas.cropCancel')).toBe(said(REFUSAL_KEYS.noCropFrame))
    useCanvasViews.getState().setCropFrame(WALL, { x: 0, y: 0, width: 1, height: 1 })
    expect(why('canvas.cropCancel')).toBeNull()
  })

  it('greys Half on a picture of one pixel, and Double past the largest side', () => {
    /** Why the Image size row scaling by `scale` is greyed, or null. */
    const scaling = (scale: number) => {
      const row = menuRows(IMAGE_MENU).find(
        one =>
          one.type === 'action' &&
          one.action === 'image.resizeImage' &&
          JSON.stringify(one.input) === JSON.stringify({ scale }),
      )
      if (row?.type !== 'action') throw new Error(`no row for ${scale}`)
      return row.refuses?.() ?? null
    }
    front([pixelLayer('wall', 'Wall')], 'wall')
    expect(scaling(0.5)).toBeNull()
    expect(scaling(2)).toBeNull()

    forgetCanvas(WALL)
    hold({ ...DEFAULT_CANVAS, width: 1, height: 1 })
    expect(scaling(0.5)).toBe(said(REFUSAL_KEYS.sizeSame))

    forgetCanvas(WALL)
    hold({ ...DEFAULT_CANVAS, width: 8192, height: 4 })
    expect(scaling(2)).toBe(said(REFUSAL_KEYS.sizeRange))
  })

  it('lets the arrows move a selection over a locked layer', () => {
    front([{ ...pixelLayer('wall', 'Wall'), locked }], 'wall')
    useCanvasViews.getState().setTool(WALL, 'selectRectangle')
    useCanvasViews
      .getState()
      .setSelection(WALL, { kind: 'rect', rect: { x: 0, y: 0, width: 1, height: 1 } })

    expect(why('canvas.nudgeUp')).toBeNull()
  })

  it('says what the Layers menu says, both reading the rule the action throws', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')
    const state = canvasEntryOf(WALL)?.state
    if (!state) throw new Error('not held')
    const layerIds = state.layers.map(layer => layer.id)
    const rows = stackMenuRows({ path: WALL, t: i18n.t, layerIds })

    const pairs: [string, string][] = [
      ['mergeDown', 'canvas.mergeDown'],
      ['flatten', 'canvas.flatten'],
    ]
    for (const [key, binding] of pairs) {
      const row = rows.find(one => one.key === key)
      expect(row?.disabled).toBe(true)
      expect(JSON.stringify(row?.tip)).toContain(why(binding))
    }
  })

  it('does nothing on the key of a greyed row', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')

    expect(runCommand('canvas.flatten')).toBe(false)
    expect(runCommand('canvas.mergeDown')).toBe(false)
  })
})
