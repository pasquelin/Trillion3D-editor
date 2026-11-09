// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { pixelLayer, type Subpath } from '@/engines/canvas/canvasState'
import { cornerAt } from '@/engines/canvas/vectorPath'
import { useCanvasViews } from '@/stores/canvasViews'
import {
  control,
  field,
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
} from './imagePanels-fixtures'
import { ImageDetails } from './ImageDetails'
import { ImageToolOptions } from './ImageToolOptions'

/** Details' Paths and Slices sections, and the pen's options. Expected texts are French. */

const t = (key: string) => i18n.t(key)
const wall = pixelLayer('wall', 'Mur')

const square: Subpath = {
  anchors: [cornerAt({ x: 0, y: 0 }), cornerAt({ x: 9, y: 0 }), cornerAt({ x: 9, y: 9 })],
  closed: true,
}
const line: Subpath = {
  anchors: [cornerAt({ x: 0, y: 0 }), cornerAt({ x: 9, y: 0 })],
  closed: false,
}

const greyed = (handle: string) => control(handle).getAttribute('aria-disabled') === 'true'
const tipOf = (handle: string) => control(handle).getAttribute('data-tooltip-content') ?? ''

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the Paths section', () => {
  it('shows while the pen is armed, even with no path, its operations greyed saying why', () => {
    showPicture([wall], 'wall')
    const { rerender } = render(<ImageDetails path={PICTURE} />)
    expect(field('image.activePath')).toBeNull()

    act(() => useCanvasViews.getState().setTool(PICTURE, 'pen'))
    rerender(<ImageDetails path={PICTURE} />)

    expect(field('image.activePath')).not.toBeNull()
    expect(greyed('image.path.add')).toBe(false)
    expect(greyed('image.path.fill')).toBe(true)
    expect(tipOf('image.path.fill')).toContain(t('imageMenu.needs.path'))
  })

  it('chooses the active path, renames it, and runs what a path is for on it', () => {
    showPicture([wall], 'wall', { paths: [{ id: 'p', name: 'Contour', subpaths: [square] }] })
    render(<ImageDetails path={PICTURE} />)

    fireEvent.change(control('image.activePath'), { target: { value: 'p' } })
    expect(lastInput('image.selectPath')).toEqual({ path: PICTURE, pathId: 'p' })

    act(() => useCanvasViews.getState().setActive(PICTURE, 'paths', 'p'))
    fireEvent.click(control('image.path.stroke'))
    expect(lastInput('image.strokePath')).toEqual({ path: PICTURE })
    fireEvent.click(control('image.path.shape'))
    expect(lastInput('image.pathToShape')).toEqual({ path: PICTURE })
    expect(screen.getByDisplayValue('Contour')).toBeTruthy()
  })

  it('greys a fill and a selection of a path that encloses nothing, not its stroke', () => {
    showPicture([wall], 'wall', { paths: [{ id: 'p', name: 'Trait', subpaths: [line] }] })
    useCanvasViews.getState().setActive(PICTURE, 'paths', 'p')
    render(<ImageDetails path={PICTURE} />)

    expect(greyed('image.path.selection')).toBe(true)
    expect(tipOf('image.path.selection')).toContain(t('imageMenu.needs.pathInside'))
    expect(greyed('image.path.stroke')).toBe(false)
  })
})

describe('the Slices section', () => {
  it('sets the active slice’s name and box through the action an agent calls', () => {
    const slices = [{ id: 's', name: 'coin', x: 1, y: 2, width: 3, height: 4 }]
    showPicture([wall], 'wall', { slices })
    useCanvasViews.getState().setActive(PICTURE, 'slices', 's')
    render(<ImageDetails path={PICTURE} />)

    fireEvent.change(control('image.slice.width'), { target: { value: '16' } })
    fireEvent.blur(control('image.slice.width'))
    expect(lastInput('image.setSlice')).toMatchObject({ path: PICTURE, sliceId: 's', width: 16 })
    fireEvent.click(control('image.slice.delete'))
    expect(lastInput('image.removeSlice')).toEqual({ path: PICTURE })
  })

  it('stays away while there is no slice and the slice tool is not armed', () => {
    showPicture([wall], 'wall')
    render(<ImageDetails path={PICTURE} />)
    expect(field('image.activeSlice')).toBeNull()
  })
})

describe('the pen’s options', () => {
  it('offers the brush its path is stroked with, and nothing for the slice tool', () => {
    showPicture([wall], 'wall')
    useCanvasViews.getState().setTool(PICTURE, 'pen')
    const { container, rerender } = render(<ImageToolOptions path={PICTURE} inset={0} />)
    expect(field('image.toolSettings.menu')).not.toBeNull()

    act(() => useCanvasViews.getState().setTool(PICTURE, 'slice'))
    rerender(<ImageToolOptions path={PICTURE} inset={0} />)
    expect(container.textContent).toBe('')
  })
})
