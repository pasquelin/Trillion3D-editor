// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mdiStarOutline } from '@mdi/js'
import { act, fireEvent, render, screen, waitFor, within } from '@/testing/library-fixtures'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { i18n } from '@/i18n/i18n'
import {
  groupLayer,
  layerAdjustment,
  pixelLayer,
  shapeLayer,
  textLayer,
  WHITE,
} from '@/engines/canvas/canvasState'
import { removeLayer } from '@/engines/canvas/commands'
import { defaultStyle } from '@/engines/canvas/layerStyles'
import { canvasEntryOf, runCanvasCommand, useCanvases } from '@/stores/canvases'
import { typingOf, useCanvasViews } from '@/stores/canvasViews'
import {
  calls,
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
} from './imagePanels-fixtures'
import { LayersPanel, LayersPanelActions } from './LayersPanel'

/** The Layers panel and its title row over a held picture. Expected texts are French. */

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options)

const background = pixelLayer('bg', 'Fond', WHITE)
const paint = pixelLayer('paint', 'Peinture')
const ink = pixelLayer('ink', 'Encre')
/** The background carrying Courbes, then Négatif over it. */
const graded = {
  ...background,
  adjustments: [layerAdjustment('curves', 'curves'), layerAdjustment('invert', 'invert')],
}

/** The row of the layer named `name`, as the tree draws it. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest<HTMLElement>('[role="treeitem"]')
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

const names = () =>
  screen.getAllByRole('treeitem').map(row => within(row).getAllByText(/./)[0]?.textContent)

/** The list and its title row, as the panel draws them: the row's Fold all folds the list. */
const PanelWithTitleRow = () => (
  <>
    <LayersPanelActions />
    <LayersPanel />
  </>
)

/** A row of the open menu, by its words. */
const menuRow = (label: string) =>
  within(screen.getByRole('menu')).getByText(label).closest('button')

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the Layers panel', () => {
  it('says to open a picture while none is in front', () => {
    render(<LayersPanel />)
    expect(screen.queryByText(t('layers.noDocument'))).not.toBeNull()
  })

  it('lists the stack top first, the armed layer picked', () => {
    showPicture([background, paint, ink], 'paint')
    render(<LayersPanel />)

    expect(names()).toEqual(['Encre', 'Peinture', 'Fond'])
    expect(rowOf('Peinture').getAttribute('aria-selected')).toBe('true')
  })

  it('arms the row it is pressed on', () => {
    showPicture([background, paint], 'bg')
    render(<LayersPanel />)

    fireEvent.pointerDown(rowOf('Peinture'))
    expect(lastInput('image.selectLayers')).toEqual({ path: PICTURE, layerIds: ['paint'] })
  })

  it('hides a layer from its eye, without arming it', () => {
    showPicture([background, paint], 'bg')
    render(<LayersPanel />)

    fireEvent.click(within(rowOf('Peinture')).getByRole('button', { name: t('layers.visible') }))
    expect(calls).toEqual([
      { name: 'image.setLayer', input: { path: PICTURE, layerIds: ['paint'], visible: false } },
    ])
  })

  it('aims the brush at a layer’s mask from its chip, and shows the mask alone with ⌥', () => {
    const masked = { ...paint, mask: { enabled: true, linked: true } }
    showPicture([background, masked], 'paint')
    render(<LayersPanel />)
    const chip = within(rowOf('Peinture')).getByRole('button', { name: t('layers.mask') })

    fireEvent.click(chip)
    fireEvent.click(chip, { altKey: true })

    expect(calls).toEqual([
      { name: 'image.setTool', input: { path: PICTURE, mask: true } },
      { name: 'image.setView', input: { path: PICTURE, maskAlone: true } },
    ])
    expect(within(rowOf('Fond')).queryByRole('button', { name: t('layers.mask') })).toBeNull()
  })

  it('arms a layer from its mask chip before aiming the brush at the mask', async () => {
    const masked = { ...paint, mask: { enabled: true, linked: true } }
    showPicture([background, masked], 'bg')
    render(<LayersPanel />)

    fireEvent.click(within(rowOf('Peinture')).getByRole('button', { name: t('layers.mask') }))

    await waitFor(() =>
      expect(calls).toEqual([
        { name: 'image.selectLayers', input: { path: PICTURE, layerIds: ['paint'] } },
        { name: 'image.setTool', input: { path: PICTURE, mask: true } },
      ]),
    )
  })

  it('shows a shape layer with the glyph of the tool that drew it', () => {
    const star = shapeLayer(
      'star',
      'Étoile',
      { x: 0, y: 0 },
      {
        shape: 'star',
        from: { x: 0, y: 0 },
        to: { x: 10, y: 10 },
        sides: 5,
        fill: WHITE,
        stroke: null,
      },
    )
    showPicture([background, star], 'star')
    render(<LayersPanel />)

    expect(rowOf('Étoile').querySelector(`path[d="${mdiStarOutline}"]`)).not.toBeNull()
  })

  it('renames a layer typed over where it reads', () => {
    showPicture([background, paint], 'paint')
    render(<LayersPanel />)

    fireEvent.dblClick(screen.getByText('Peinture'))
    const typed = screen.getByRole('textbox', { name: t('layers.rename') })
    fireEvent.change(typed, { target: { value: 'Ombres' } })
    fireEvent.keyDown(typed, { key: 'Enter' })

    expect(lastInput('image.renameLayer')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      name: 'Ombres',
    })
  })

  it('locks a padlock from the row’s menu', () => {
    showPicture([background, paint], 'paint')
    render(<LayersPanel />)

    fireEvent.click(within(rowOf('Peinture')).getByRole('button', { name: t('layers.locks') }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: t('imageDetails.lock_position') }))

    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerIds: ['paint'],
      locked: { position: true },
    })
  })

  it('opens a folded group through the action an agent runs', () => {
    const group = { ...groupLayer('g', 'Dossier', [paint]), collapsed: true }
    showPicture([background, group], 'bg')
    render(<LayersPanel />)
    expect(screen.queryByText('Peinture')).toBeNull()

    const chevron = rowOf('Dossier').querySelector('[data-chevron]')
    if (!chevron) throw new Error('no chevron')
    fireEvent.pointerDown(chevron)

    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, layerId: 'g', collapsed: false })
  })
})

describe('the search of the Layers panel', () => {
  const group = { ...groupLayer('g', 'Visage', [paint, ink]), collapsed: true }
  const search = (words: string) =>
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: words } })

  it('explains what it filters, not its own name', () => {
    showPicture([background, paint], 'bg')
    render(<LayersPanel />)

    expect(document.body.innerHTML).toContain(t('layers.searchHint'))
  })

  it('keeps the layers whose name holds the words, their folded group shown open', () => {
    showPicture([background, group], 'bg')
    render(<LayersPanel />)

    search('encr')

    expect(names()).toEqual(['Visage', 'Encre'])
    // The stack keeps its folds: the search shows the group open, it does not open it.
    expect(calls.filter(call => call.name === 'image.foldLayer')).toEqual([])
    search('')
    expect(names()).toEqual(['Visage', 'Fond'])
  })

  it('folds a group it opened in the view alone, for as long as it stands', () => {
    showPicture([background, group], 'bg')
    render(<LayersPanel />)
    search('encr')

    const chevron = rowOf('Visage').querySelector('[data-chevron]')
    if (!chevron) throw new Error('no chevron')
    fireEvent.pointerDown(chevron)

    expect(names()).toEqual(['Visage'])
    expect(calls.filter(call => call.name === 'image.foldLayer')).toEqual([])
    search('enc')
    expect(names()).toEqual(['Visage', 'Encre'])
  })

  it('says so when no name holds the words', () => {
    showPicture([background, paint], 'bg')
    render(<LayersPanel />)

    search('ciel')

    expect(screen.queryAllByRole('treeitem')).toEqual([])
    expect(screen.queryByText(t('layers.noMatch'))).not.toBeNull()
  })

  // The title row's button reads and folds what the list draws, the groups the search opened too.
  it('folds the groups it opened under Fold all', () => {
    showPicture([background, group], 'bg')
    render(<PanelWithTitleRow />)
    search('encr')

    fireEvent.click(screen.getByRole('button', { name: t('inspector.foldAll') }))

    expect(names()).toEqual(['Visage'])
    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, all: true, collapsed: true })
  })
})

describe('the adjustments of a layer', () => {
  it('lists them under their layer, top first, one step in, each with its eye', () => {
    showPicture([graded, paint], 'paint')
    render(<LayersPanel />)

    expect(names()).toEqual(['Peinture', 'Fond', 'Négatif', 'Courbes'])
    expect(rowOf('Courbes').getAttribute('aria-level')).toBe('2')
    expect(rowOf('Fond').getAttribute('aria-level')).toBe('1')
    expect(within(rowOf('Courbes')).getByRole('button', { name: t('layers.visible') })).toBeTruthy()
    // Their own row, not their layer's: no padlocks, no thumbnail.
    expect(within(rowOf('Courbes')).queryByRole('button', { name: t('layers.locks') })).toBeNull()
  })

  // Under a group they must not read as one more layer of it: first, in the quiet ink of a row
  // that is read, where its layers are in the ink of the stack.
  it('lists a group’s right under it, before its layers, apart from them', () => {
    const group = {
      ...groupLayer('g', 'Dossier', [paint]),
      adjustments: [layerAdjustment('invert', 'invert')],
    }
    showPicture([background, group], 'paint')
    render(<LayersPanel />)

    expect(names()).toEqual(['Dossier', 'Négatif', 'Peinture', 'Fond'])
    expect(rowOf('Négatif').getAttribute('aria-level')).toBe('2')
    expect(screen.getByText('Négatif').className).toContain('text-muted')
    expect(screen.getByText('Peinture').className).not.toContain('text-muted')
  })

  it('picks one on a click, its row then the one selected', () => {
    showPicture([graded, paint], 'paint')
    const { rerender } = render(<LayersPanel />)

    fireEvent.pointerDown(rowOf('Courbes'))
    expect(lastInput('image.selectAdjustment')).toEqual({
      path: PICTURE,
      layerId: 'bg',
      adjustmentId: 'curves',
    })

    act(() => {
      useCanvases.setState(state => {
        const entry = state.entries[PICTURE]
        return entry
          ? { entries: { [PICTURE]: { ...entry, state: { ...entry.state, activeLayerId: 'bg' } } } }
          : state
      })
      useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'adjustment', id: 'curves' })
    })
    rerender(<LayersPanel />)
    expect(rowOf('Courbes').getAttribute('aria-selected')).toBe('true')
    expect(rowOf('Fond').getAttribute('aria-selected')).toBe('false')

    // Its layer clicked again is the layer picked, not the adjustment.
    fireEvent.pointerDown(rowOf('Fond'))
    expect(lastInput('image.selectLayers')).toEqual({ path: PICTURE, layerIds: ['bg'] })
  })

  it('switches one off from its eye, its layer untouched', () => {
    showPicture([graded], 'bg')
    render(<LayersPanel />)

    fireEvent.click(within(rowOf('Courbes')).getByRole('button', { name: t('layers.visible') }))
    expect(calls).toEqual([
      {
        name: 'image.setAdjustment',
        input: { path: PICTURE, layerId: 'bg', adjustmentId: 'curves', visible: false },
      },
    ])
  })

  it('folds them under their layer from its arrow', () => {
    showPicture([graded], 'bg')
    render(<LayersPanel />)
    const chevron = rowOf('Fond').querySelector('[data-chevron] svg')
    if (!chevron?.parentElement) throw new Error('no chevron')

    fireEvent.pointerDown(chevron.parentElement)
    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, layerId: 'bg', collapsed: true })
  })

  it('hides them while their layer is folded', () => {
    showPicture([{ ...graded, adjustmentsFolded: true }], 'bg')
    render(<LayersPanel />)

    expect(names()).toEqual(['Fond'])
  })

  it('reorders one among its layer’s by a drag, counted from the bottom', () => {
    showPicture([graded], 'bg')
    render(<LayersPanel />)
    const dataTransfer = dragTransfer()

    fireEvent.dragStart(rowOf('Courbes'), { dataTransfer })
    fireEvent.dragOver(rowOf('Négatif'), { dataTransfer, clientY: -1 })
    fireEvent.drop(rowOf('Négatif'), { dataTransfer, clientY: -1 })

    expect(lastInput('image.moveAdjustment')).toEqual({
      path: PICTURE,
      layerId: 'bg',
      adjustmentId: 'curves',
      index: 1,
    })
    expect(lastInput('image.moveLayer')).toBeUndefined()
  })
})

describe('the styles of a layer', () => {
  /** Peinture wearing a drop shadow and a stroke switched off, and carrying Courbes. */
  const styled = {
    ...pixelLayer('paint', 'Peinture'),
    styles: {
      dropShadow: defaultStyle('dropShadow'),
      stroke: { ...defaultStyle('stroke'), enabled: false },
    },
    adjustments: [layerAdjustment('curves', 'curves')],
  }

  it('lists them under their layer in Photoshop’s order, above its adjustments, the fx mark gone', () => {
    showPicture([background, styled], 'paint')
    render(<LayersPanel />)

    expect(names()).toEqual(['Peinture', 'Contour', 'Ombre portée', 'Courbes', 'Fond'])
    expect(rowOf('Ombre portée').getAttribute('aria-level')).toBe('2')
    expect(screen.getByText('Ombre portée').className).toContain('text-muted')
    expect(within(rowOf('Peinture')).queryByText('fx')).toBeNull()
  })

  it('folds them with the adjustments, and alone on a layer that carries none', () => {
    const bare = { ...styled, adjustments: undefined }
    showPicture([background, { ...bare, adjustmentsFolded: true }], 'paint')
    const { rerender } = render(<LayersPanel />)
    expect(names()).toEqual(['Peinture', 'Fond'])

    showPicture([background, bare], 'paint')
    rerender(<LayersPanel />)
    const chevron = rowOf('Peinture').querySelector('[data-chevron] svg')
    if (!chevron?.parentElement) throw new Error('no chevron')
    fireEvent.pointerDown(chevron.parentElement)
    expect(lastInput('image.foldLayer')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      collapsed: true,
    })
  })

  it('switches one off and on from its eye, struck through while it is off', () => {
    showPicture([background, styled], 'paint')
    render(<LayersPanel />)
    const eye = (name: string) =>
      within(rowOf(name)).getByRole('button', { name: t('layers.visible') })

    fireEvent.click(eye('Ombre portée'))
    expect(lastInput('image.setLayerStyle')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      style: 'dropShadow',
      enabled: false,
    })
    fireEvent.click(eye('Contour'))
    expect(lastInput('image.setLayerStyle')).toMatchObject({ style: 'stroke', enabled: true })
    expect(screen.getByText('Contour').className).toContain('line-through')
    expect(screen.getByText('Ombre portée').className).not.toContain('line-through')
  })

  it('picks one on a click, its row then the one selected, apart from the adjustment', () => {
    showPicture([background, styled], 'paint')
    const { rerender } = render(<LayersPanel />)

    fireEvent.pointerDown(rowOf('Ombre portée'))
    expect(lastInput('image.selectLayerStyle')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      style: 'dropShadow',
    })

    act(() => useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'style', id: 'dropShadow' }))
    rerender(<LayersPanel />)
    expect(rowOf('Ombre portée').getAttribute('aria-selected')).toBe('true')
    expect(rowOf('Peinture').getAttribute('aria-selected')).toBe('false')
    expect(rowOf('Courbes').getAttribute('aria-selected')).toBe('false')
  })

  it('stays where Photoshop’s order puts it: a style row does not drag', () => {
    showPicture([background, styled], 'paint')
    render(<LayersPanel />)

    expect(rowOf('Ombre portée').getAttribute('draggable')).not.toBe('true')
    expect(rowOf('Courbes').getAttribute('draggable')).toBe('true')
  })

  it('lets go of the style picked when another layer is armed, or when it is removed', () => {
    showPicture([background, styled], 'paint')
    const pick = () =>
      act(() => useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'style', id: 'stroke' }))
    const arm = (activeLayerId: string, layers = [background, styled]) =>
      act(() =>
        useCanvases.setState(state => {
          const entry = state.entries[PICTURE]
          return entry
            ? {
                entries: {
                  [PICTURE]: { ...entry, state: { ...entry.state, layers, activeLayerId } },
                },
              }
            : state
        }),
      )

    pick()
    arm('bg')
    expect(useCanvasViews.getState().sessions[PICTURE]?.part).toBeUndefined()

    arm('paint')
    pick()
    arm('paint', [background, { ...styled, styles: { dropShadow: defaultStyle('dropShadow') } }])
    expect(useCanvasViews.getState().sessions[PICTURE]?.part).toBeUndefined()
  })
})

describe('a drag in the stack', () => {
  it('moves a layer between two others, counted from the bottom', () => {
    showPicture([background, paint, ink], 'ink')
    render(<LayersPanel />)
    const dataTransfer = dragTransfer()

    fireEvent.dragStart(rowOf('Fond'), { dataTransfer })
    // Above the top row: jsdom lays nothing out, so a pointer above the row is « before » it.
    fireEvent.dragOver(rowOf('Encre'), { dataTransfer, clientY: -1 })
    fireEvent.drop(rowOf('Encre'), { dataTransfer, clientY: -1 })

    expect(lastInput('image.moveLayer')).toEqual({
      path: PICTURE,
      layerIds: ['bg'],
      parentId: null,
      index: 2,
    })
  })

  it('drops a layer into a group, at its top, and opens it', () => {
    const group = { ...groupLayer('g', 'Dossier', [ink]), collapsed: true }
    showPicture([background, paint, group], 'paint')
    render(<LayersPanel />)
    const dataTransfer = dragTransfer()

    fireEvent.dragStart(rowOf('Peinture'), { dataTransfer })
    fireEvent.dragOver(rowOf('Dossier'), { dataTransfer })
    fireEvent.drop(rowOf('Dossier'), { dataTransfer })

    // No index: the action lands them on top of the group.
    expect(lastInput('image.moveLayer')).toEqual({
      path: PICTURE,
      layerIds: ['paint'],
      parentId: 'g',
    })
    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, layerId: 'g', collapsed: false })
  })
})

describe('the right-click menu of a row', () => {
  it('runs on the layer it was opened on', () => {
    showPicture([background, paint], 'bg')
    render(<LayersPanel />)

    fireEvent.contextMenu(rowOf('Peinture'))
    const duplicate = menuRow(t('layers.duplicate'))
    if (!duplicate) throw new Error('no duplicate row')
    fireEvent.click(duplicate)

    expect(lastInput('image.duplicateLayer')).toEqual({ path: PICTURE, layerIds: ['paint'] })
  })

  it('greys what cannot run, its tooltip saying why', () => {
    showPicture([background], 'bg')
    render(<LayersPanel />)

    fireEvent.contextMenu(rowOf('Fond'))
    const refused = {
      [t('layers.ungroup')]: t('layers.ungroupNone'),
      [t('commands.canvasMergeDown.title')]: t('layers.mergeDownNone'),
      [t('layers.remove')]: t('layers.removeLast'),
    }
    for (const [label, reason] of Object.entries(refused)) {
      const row = menuRow(label)
      expect(row?.getAttribute('aria-disabled'), label).toBe('true')
      expect(row?.getAttribute('data-tooltip-content'), label).toBe(reason)
    }
    expect(menuRow(t('layers.group'))?.getAttribute('aria-disabled')).toBeNull()

    const remove = menuRow(t('layers.remove'))
    if (!remove) throw new Error('no delete row')
    fireEvent.click(remove)
    expect(lastInput('image.removeLayer')).toBeUndefined()
  })

  it('does not merge a group, and groups a layer wherever it hangs', () => {
    showPicture([background, groupLayer('g', 'Dossier', [paint])], 'paint')
    render(<LayersPanel />)

    fireEvent.contextMenu(rowOf('Peinture'))
    expect(menuRow(t('layers.group'))?.getAttribute('aria-disabled')).toBeNull()
    fireEvent.contextMenu(rowOf('Dossier'))
    expect(menuRow(t('commands.canvasMergeDown.title'))?.getAttribute('data-tooltip-content')).toBe(
      t('layers.mergeDownPixels'),
    )
    expect(menuRow(t('layers.ungroup'))?.getAttribute('aria-disabled')).toBeNull()
  })
})

describe('the Layers panel’s title row', () => {
  it('shows nothing while no picture is in front', () => {
    const { container } = render(<LayersPanelActions />)
    expect(container.childElementCount).toBe(0)
  })

  // As every panel holding a tree: one button, its word following what the list draws open.
  it('folds every group while one is open, and unfolds them all once none is', () => {
    showPicture([background, groupLayer('g', 'Dossier', [paint])], 'bg')
    const { unmount } = render(<PanelWithTitleRow />)

    fireEvent.click(screen.getByRole('button', { name: t('inspector.foldAll') }))
    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, all: true, collapsed: true })
    unmount()

    showPicture([background, { ...groupLayer('g', 'Dossier', [paint]), collapsed: true }], 'bg')
    render(<PanelWithTitleRow />)
    fireEvent.click(screen.getByRole('button', { name: t('inspector.unfoldAll') }))
    expect(lastInput('image.foldLayer')).toEqual({ path: PICTURE, all: true, collapsed: false })
  })

  // Rule 9: greyed, its tooltip saying what folds, rather than doing nothing under a click.
  it('greys Fold all on a stack where nothing folds, and says what would', () => {
    showPicture([background, paint], 'paint')
    render(<PanelWithTitleRow />)

    const fold = screen.getByRole('button', { name: t('inspector.unfoldAll') })
    expect(fold.getAttribute('aria-disabled')).toBe('true')
    expect(fold.getAttribute('data-tooltip-content')).toContain(t('layers.nothingToFold'))
    fireEvent.click(fold)
    expect(lastInput('image.foldLayer')).toBeUndefined()
  })

  it('adds a layer, and an adjustment to the active layer rather than a layer', () => {
    showPicture([background], 'bg')
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layers.add') }))
    expect(lastInput('image.addLayer')).toEqual({ path: PICTURE })

    fireEvent.click(screen.getByRole('button', { name: t('adjustment.add') }))
    fireEvent.click(screen.getByRole('menuitem', { name: t('adjustment.exposure') }))
    expect(lastInput('image.addAdjustment')).toEqual({ path: PICTURE, kind: 'exposure' })
    expect(calls.filter(call => call.name === 'image.addLayer')).toHaveLength(1)
  })

  it('adds a style to the active layer from its own menu, the rows of Image › Layer Styles', () => {
    showPicture([background], 'bg')
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layerStyle.add') }))
    fireEvent.click(screen.getByRole('menuitem', { name: t('layerStyle.stroke') }))
    expect(lastInput('image.setLayerStyle')).toEqual({
      path: PICTURE,
      style: 'stroke',
      enabled: true,
    })
  })

  it('deletes the style selected rather than its layer', () => {
    const styled = { ...background, styles: { stroke: defaultStyle('stroke') } }
    showPicture([styled, paint], 'bg')
    act(() => useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'style', id: 'stroke' }))
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layerStyle.remove') }))

    expect(lastInput('image.removeLayerStyle')).toEqual({ path: PICTURE })
    expect(lastInput('image.removeLayer')).toBeUndefined()
  })

  it('deletes the adjustment selected rather than its layer', () => {
    showPicture([graded, paint], 'bg')
    act(() =>
      useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'adjustment', id: 'curves' }),
    )
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('adjustment.remove') }))

    expect(lastInput('image.removeAdjustment')).toEqual({ path: PICTURE })
    expect(lastInput('image.removeLayer')).toBeUndefined()
  })

  it('refuses to delete the last layer to paint on, saying so', () => {
    showPicture([background], 'bg')
    render(<LayersPanelActions />)
    const remove = screen.getByRole('button', { name: t('layers.remove') })

    expect(remove.getAttribute('aria-disabled')).toBe('true')
    expect(remove.getAttribute('data-tooltip-content')).toBe(t('layers.removeLast'))
    fireEvent.click(remove)
    expect(calls).toEqual([])
  })

  // A caption typed holds no key the stack needs (`reachesFromField`): the panel's buttons stay
  // live under it, and a caption taken from under its field is no longer typed.
  it('keeps adding and deleting while a caption is typed, and lets the caption go with its layer', () => {
    const words = textLayer('words', 'Bonjour', { x: 0, y: 0 })
    showPicture([background, words], 'words')
    act(() => useCanvasViews.getState().setTyping(PICTURE, 'words'))
    render(<LayersPanelActions />)
    const remove = () => screen.getByRole('button', { name: t('layers.remove') })
    const add = () => screen.getByRole('button', { name: t('layers.add') })

    expect(add().getAttribute('aria-disabled')).toBeNull()
    expect(remove().getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(remove())
    // The selected layers, as Delete takes them: the action's own default.
    expect(lastInput('image.removeLayer')).toEqual({ path: PICTURE })

    // Taken by an agent while the field is up: nothing is typed any more.
    act(() => void runCanvasCommand(PICTURE, removeLayer('words')))
    const stack = canvasEntryOf(PICTURE)?.state
    expect(typingOf(useCanvasViews.getState(), PICTURE, stack)).toBeNull()
    expect(remove().getAttribute('data-tooltip-content')).toBe(t('layers.removeLast'))
  })

  it('deletes the armed layer, and offers its operations and the flatten', () => {
    showPicture([background, paint], 'paint')
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layers.remove') }))
    // The selected layers, as Delete takes them: the action's own default.
    expect(lastInput('image.removeLayer')).toEqual({ path: PICTURE })

    const choose = (label: string) => {
      fireEvent.click(screen.getByRole('button', { name: t('layers.operations') }))
      const row = menuRow(label)
      if (!row) throw new Error(`no row ${label}`)
      fireEvent.click(row)
    }
    // The rows carry their chord too (⌘E), so they are found by their words.
    choose(t('commands.canvasMergeDown.title'))
    expect(lastInput('image.mergeDown')).toEqual({ path: PICTURE, layerIds: ['paint'] })
    choose(t('commands.canvasFlatten.title'))
    expect(lastInput('image.flatten')).toEqual({ path: PICTURE })
  })
})

/** `ids` picked in the panel, the last one armed — as `image.selectLayers` leaves them. */
function pick(ids: string[]): void {
  const armed = ids.at(-1) ?? null
  useCanvases.setState(state => {
    const entry = state.entries[PICTURE]
    return entry
      ? {
          entries: {
            ...state.entries,
            [PICTURE]: { ...entry, state: { ...entry.state, activeLayerId: armed } },
          },
        }
      : state
  })
  useCanvasViews.getState().setPickedLayers(PICTURE, ids)
}

describe('several layers picked', () => {
  it('adds a layer with ⌘, a range with ⇧, from the armed one', () => {
    showPicture([background, paint, ink], 'ink')
    render(<LayersPanel />)

    fireEvent.pointerDown(rowOf('Fond'), { metaKey: true })
    expect(lastInput('image.selectLayers')).toEqual({ path: PICTURE, layerIds: ['ink', 'bg'] })

    fireEvent.pointerDown(rowOf('Fond'), { shiftKey: true })
    expect(lastInput('image.selectLayers')).toEqual({
      path: PICTURE,
      layerIds: ['ink', 'paint', 'bg'],
    })
  })

  it('shows every picked row selected, the armed one marked apart', () => {
    showPicture([background, paint, ink], 'ink')
    pick(['bg', 'ink'])
    render(<LayersPanel />)

    expect(rowOf('Fond').getAttribute('aria-selected')).toBe('true')
    expect(rowOf('Encre').getAttribute('aria-selected')).toBe('true')
    expect(rowOf('Peinture').getAttribute('aria-selected')).toBe('false')
    expect(screen.getByText('Encre').closest('.font-semibold')).not.toBeNull()
    expect(screen.getByText('Fond').closest('.font-semibold')).toBeNull()
  })

  it('keeps one layer armed: ⌘ on the only one picked does nothing', () => {
    showPicture([background, paint], 'paint')
    render(<LayersPanel />)

    fireEvent.pointerDown(rowOf('Peinture'), { metaKey: true })
    expect(calls).toEqual([])
  })

  it('extends the pick with ⇧ and an arrow, and takes it back walking back', () => {
    showPicture([background, paint, ink], 'ink')
    render(<LayersPanel />)

    fireEvent.keyDown(rowOf('Encre'), { key: 'ArrowDown', shiftKey: true })
    expect(lastInput('image.selectLayers')).toEqual({ path: PICTURE, layerIds: ['ink', 'paint'] })

    act(() => pick(['ink', 'paint']))
    fireEvent.keyDown(rowOf('Peinture'), { key: 'ArrowUp', shiftKey: true })
    expect(lastInput('image.selectLayers')).toEqual({ path: PICTURE, layerIds: ['ink'] })
  })

  // The range runs from the layer picked, not from the row the focus walked to without ⇧.
  it('extends with ⇧ and an arrow from where the pick started, however far the focus walked', () => {
    showPicture([background, paint, ink, pixelLayer('top', 'Dessus')], 'top')
    render(<LayersPanel />)

    fireEvent.keyDown(rowOf('Dessus'), { key: 'ArrowDown' })
    fireEvent.keyDown(rowOf('Encre'), { key: 'ArrowDown' })
    fireEvent.keyDown(rowOf('Peinture'), { key: 'ArrowDown', shiftKey: true })
    expect(lastInput('image.selectLayers')).toEqual({
      path: PICTURE,
      layerIds: ['top', 'ink', 'paint', 'bg'],
    })

    act(() => pick(['top', 'ink', 'paint', 'bg']))
    fireEvent.keyDown(rowOf('Fond'), { key: 'ArrowUp', shiftKey: true })
    expect(lastInput('image.selectLayers')).toEqual({
      path: PICTURE,
      layerIds: ['top', 'ink', 'paint'],
    })
  })

  it('picks every layer with ⌘A in the panel, leaving the canvas its own ⌘A', () => {
    showPicture([background, paint], 'paint')
    render(<LayersPanel />)

    fireEvent.keyDown(rowOf('Peinture'), { key: 'a', code: 'KeyA', metaKey: true })
    expect(calls).toEqual([{ name: 'image.selectLayers', input: { path: PICTURE, mode: 'all' } }])
  })

  it('hides, locks and acts on all of them from one of their rows, on one alone from another', () => {
    showPicture([background, paint, ink], 'ink')
    pick(['paint', 'ink'])
    render(<LayersPanel />)

    fireEvent.click(within(rowOf('Peinture')).getByRole('button', { name: t('layers.visible') }))
    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerIds: ['paint', 'ink'],
      visible: false,
    })

    fireEvent.contextMenu(rowOf('Encre'))
    const remove = menuRow(t('layers.remove'))
    if (!remove) throw new Error('no delete row')
    fireEvent.click(remove)
    expect(lastInput('image.removeLayer')).toEqual({ path: PICTURE, layerIds: ['paint', 'ink'] })

    fireEvent.click(within(rowOf('Fond')).getByRole('button', { name: t('layers.visible') }))
    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerIds: ['bg'],
      visible: false,
    })
  })

  it('drags the picked rows as one block, one action', () => {
    showPicture([background, paint, ink], 'ink')
    pick(['paint', 'ink'])
    render(<LayersPanel />)
    const dataTransfer = dragTransfer()

    fireEvent.dragStart(rowOf('Encre'), { dataTransfer })
    // Below the bottom row: past the middle of a row jsdom lays out at zero height.
    fireEvent.dragOver(rowOf('Fond'), { dataTransfer, clientY: 1 })
    fireEvent.drop(rowOf('Fond'), { dataTransfer, clientY: 1 })

    expect(calls.filter(call => call.name === 'image.moveLayer')).toEqual([
      {
        name: 'image.moveLayer',
        input: { path: PICTURE, layerIds: ['ink', 'paint'], parentId: null, index: 0 },
      },
    ])
  })

  it('deletes and merges every picked layer from the title row', () => {
    showPicture([background, paint, ink], 'ink')
    pick(['paint', 'ink'])
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layers.remove') }))
    // The selected layers, as Delete takes them: the action's own default.
    expect(lastInput('image.removeLayer')).toEqual({ path: PICTURE })

    fireEvent.click(screen.getByRole('button', { name: t('layers.operations') }))
    const merge = menuRow(t('commands.canvasMergeDown.title'))
    if (!merge) throw new Error('no merge row')
    fireEvent.click(merge)
    expect(lastInput('image.mergeDown')).toEqual({ path: PICTURE, layerIds: ['paint', 'ink'] })
  })

  it('greys an ungroup naming why when a picked layer is not a group', () => {
    showPicture([background, groupLayer('g', 'Dossier', [paint]), ink], 'ink')
    pick(['g', 'ink'])
    render(<LayersPanelActions />)

    fireEvent.click(screen.getByRole('button', { name: t('layers.operations') }))
    const ungroup = menuRow(t('layers.ungroup'))
    expect(ungroup?.getAttribute('aria-disabled')).toBe('true')
    expect(ungroup?.getAttribute('data-tooltip-content')).toBe(t('layers.ungroupNone'))
  })
})

describe('the thumbnails of a layer', () => {
  it('shows the pixels and the mask, the one the brush paints outlined; ⇧ switches the mask', () => {
    const masked = { ...paint, mask: { enabled: false, linked: true } }
    showPicture([background, masked], 'paint')
    useCanvasViews.getState().setThumbnails(PICTURE, {
      paint: { pixels: 'data:image/png;base64,AA==', mask: 'data:image/png;base64,AA==' },
    })
    render(<LayersPanel />)
    const row = within(rowOf('Peinture'))
    const pixels = row.getByRole('button', { name: t('layers.pixels') })
    const mask = row.getByRole('button', { name: t('layers.mask') })

    expect(pixels.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(mask, { shiftKey: true })
    fireEvent.click(pixels)

    expect(calls).toEqual([
      { name: 'image.setMask', input: { path: PICTURE, layerId: 'paint', enabled: true } },
      { name: 'image.setTool', input: { path: PICTURE, mask: false } },
    ])
  })
})
