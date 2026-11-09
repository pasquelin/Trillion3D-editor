// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { commandFor, commandsFor, conflicts, platformDefaults } from '@shared/domain/command'
import { registerAllActions } from '@/core/actions/catalog'
import { actionNamed } from '@/core/actions/registry'
import { PICTURE_FILTERS } from '@/engines/canvas/pictureFilter'
import { pixelLayer, textLayer, UNLOCKED, type Layer } from '@/engines/canvas/canvasState'
import { entryLabelKey, menuRows, shownMenus, type MenuRowEntry } from '@/features/shell/menus'
import { useFrontDocument } from '@/features/shell/documents'
import type { PanelState } from '@/features/shell/panels'
import { i18n } from '@/i18n/i18n'
import { forgetCanvas } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { FILTER_SETTINGS } from './filterSettings'
import { FILTER_WORDS, SETTING_HINTS, SETTING_WORDS } from './components/filterWords'
import { PICTURE as WALL, showPicture } from './components/imagePanels-fixtures'
import { rememberFilter, useFilterMemory } from './filterMemory'
import { FILTER_MENU } from './imageMenus'
import { REFUSAL_KEYS } from './layerRules'

/** The Filter menu of the menu bar: its rows, what they run, and when they are greyed. */

const PICTURE: PanelState = { documentKind: 'image', materialType: null, picture: true }
const LEVEL: PanelState = { documentKind: 'level', materialType: null }

const rows = (): MenuRowEntry[] => menuRows(FILTER_MENU)

/** The row of `filter`, which the menu holds once. */
function rowOf(filter: string): Extract<MenuRowEntry, { type: 'action' }> {
  const found = rows().filter(
    row => row.type === 'action' && JSON.stringify(row.input) === JSON.stringify({ filter }),
  )
  const [row] = found
  if (found.length !== 1 || row?.type !== 'action') throw new Error(`no row for ${filter}`)
  return row
}

/** The row a command is the key of. */
const boundRow = (command: string) => {
  const row = rows().find(one => 'binding' in one && one.binding === command)
  if (row?.type !== 'action') throw new Error(`no row for ${command}`)
  return row
}

const lastRow = () => boundRow('canvas.lastFilter')

/** The picture in front, holding `layers`, `active` armed, its pixels read. */
function front(layers: Layer[], active: string): void {
  useProjectStore.setState({ fs: memoryFileSystem({}), roles: {} })
  showPicture(layers, active)
}

const said = (key: string) => i18n.t(key)

beforeAll(() => registerAllActions())
beforeEach(() => useFilterMemory.setState({ last: null, settings: {} }))
afterEach(() => {
  useFrontDocument.setState({ id: null })
  useCanvasViews.getState().forget(WALL)
  forgetCanvas(WALL)
})

describe('the Filter menu', () => {
  it('is offered while a picture is in front, after the Image menu', () => {
    const ids = (state: PanelState) => shownMenus(state).map(menu => menu.id)

    expect(ids(PICTURE)).toContain('filter')
    expect(ids(PICTURE).indexOf('filter')).toBe(ids(PICTURE).indexOf('image') + 1)
    expect(ids(LEVEL)).not.toContain('filter')
  })

  it('holds every filter once: set first where it has settings, else applied at once', () => {
    for (const filter of PICTURE_FILTERS) {
      const row = rowOf(filter)
      const opens = FILTER_SETTINGS[filter].length > 0
      expect(row.action, filter).toBe(opens ? 'image.showFilter' : 'image.applyFilter')
      // « … » says settings come first, as in every editor.
      expect(said(entryLabelKey(row)).endsWith('…'), filter).toBe(opens)
      expect(actionNamed(row.action)).toBeTruthy()
    }
  })

  it('names and explains each setting Details shows, in the words of its filter', () => {
    for (const filter of PICTURE_FILTERS) {
      expect(said(FILTER_WORDS[filter].hint)).not.toBe(said(FILTER_WORDS[filter].name))
      for (const { name } of FILTER_SETTINGS[filter]) {
        const hint = SETTING_HINTS[filter][name]
        expect(hint, `${filter}.${name}`).toBeDefined()
        expect(i18n.exists(hint ?? ''), `${filter}.${name}`).toBe(true)
        expect(said(hint ?? '')).not.toBe(said(SETTING_WORDS[name]))
      }
    }
  })

  it('greys every filter where painting is refused, saying what to do first', () => {
    front([{ ...pixelLayer('wall', 'Wall'), locked: { ...UNLOCKED, pixels: true } }], 'wall')

    for (const filter of PICTURE_FILTERS)
      expect(rowOf(filter).refuses?.(), filter).toBe(said(REFUSAL_KEYS.paintLocked))
  })

  it('greys them on a caption, which is drawn from its settings', () => {
    front([pixelLayer('wall', 'Wall'), textLayer('words', 'Hi', { x: 0, y: 0 })], 'words')

    expect(rowOf('gaussianBlur').refuses?.()).toBe(said(REFUSAL_KEYS.paintDrawn))
  })

  it('greys the normal map alone while the tab paints a mask', () => {
    front([{ ...pixelLayer('wall', 'Wall'), mask: { enabled: true, linked: true } }], 'wall')
    useCanvasViews.getState().setToolOptions(WALL, { paintsMask: true })

    expect(rowOf('normalMap').refuses?.()).toBe(said(REFUSAL_KEYS.filterMask))
    expect(rowOf('gaussianBlur').refuses?.()).toBeNull()
    expect(rowOf('sharpen').refuses?.()).toBeNull()
  })

  it('greys Last filter until a filter is applied, and wakes when one is', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')

    expect(lastRow().refuses?.()).toBe(said(REFUSAL_KEYS.noLastFilter))
    expect(lastRow().follows).toContain(useFilterMemory)
    rememberFilter({ filter: 'median', settings: { radius: 2 } })
    expect(lastRow().refuses?.()).toBeNull()
  })

  // Photoshop's ⌃⌘F is a Mac's full screen, which no page hears, and ⌥⌘F Chrome's web search:
  // ⌃⌥F there, the keys Ctrl+Alt+F is pressed with elsewhere — none taken by another command.
  it('repeats the last filter on ⌃⌥F, Ctrl+Alt+F away from a Mac', () => {
    expect(commandFor('Ctrl+Alt+KeyF', 'canvas', platformDefaults(true))).toBe('canvas.lastFilter')
    expect(commandFor('Ctrl+Meta+KeyF', 'canvas', platformDefaults(true))).toBeNull()
    expect(commandFor('Alt+Meta+KeyF', 'canvas', platformDefaults(true))).toBeNull()
    expect(commandFor('Alt+Meta+KeyF', 'canvas', platformDefaults(false))).toBe('canvas.lastFilter')
    expect(conflicts(platformDefaults(true))).toEqual([])
    expect(conflicts(platformDefaults(false))).toEqual([])
  })

  it('greys Apply and Abandon the filter until one is being set', () => {
    front([pixelLayer('wall', 'Wall')], 'wall')
    const apply = boundRow('canvas.filterApply')
    const cancel = boundRow('canvas.filterCancel')

    expect(apply.action).toBe('image.applyFilter')
    expect(cancel.action).toBe('image.cancelFilter')
    expect(apply.refuses?.()).toBe(said(REFUSAL_KEYS.noFilterSet))
    expect(cancel.refuses?.()).toBe(said(REFUSAL_KEYS.noFilterSet))
    useCanvasViews.getState().setFiltering(WALL, {
      filter: 'median',
      settings: { radius: 1 },
      layerId: 'wall',
      surface: 'pixels',
    })
    expect(apply.refuses?.()).toBeNull()
    expect(cancel.refuses?.()).toBeNull()
  })

  // A crop frame and a filter being set are never both pending: ⏎ answers whichever is.
  it('applies the filter being set on ⏎, which the crop shares without a clash', () => {
    expect(commandsFor('Enter', 'canvas', {})).toEqual(['canvas.cropApply', 'canvas.filterApply'])
    expect(conflicts({})).toEqual([])
  })
})
