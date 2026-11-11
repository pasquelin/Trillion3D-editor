// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { pixelLayer, TEXT_RANGE, textLayer, WHITE } from '@/engines/canvas/canvasState'
import { useCanvasViews } from '@/stores/canvasViews'
import {
  calls,
  control,
  field,
  lastInput,
  PICTURE,
  recordImageActions,
  resetPictures,
  showPicture,
} from './imagePanels-fixtures'
import { TextPanel } from './TextPanel'

/** The Text panel over the armed caption of the picture in front. Expected texts are French. */

const t = (key: string) => i18n.t(key)

/** What every tooltip drawn says: a row's sentence sits on its name, not on its control. */
const tips = () =>
  [...document.querySelectorAll('[data-tooltip-content]')].map(one =>
    one.getAttribute('data-tooltip-content'),
  )

const background = pixelLayer('bg', 'Fond', WHITE)
const point = textLayer('point', 'Bonjour', { x: 10, y: 20 })
const paragraph = textLayer(
  'paragraph',
  'Il était une fois',
  { x: 0, y: 0 },
  {
    width: 300,
    height: 90,
  },
)

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the Text panel', () => {
  it('says to open a picture while none is in front', () => {
    render(<TextPanel />)
    expect(screen.queryByText(t('text.noPicture'))).not.toBeNull()
  })

  it('offers the Text tool while no caption is armed', () => {
    showPicture([background], 'bg')
    render(<TextPanel />)

    expect(screen.queryByText(t('text.noCaption'))).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: t('text.armTool') }))
    expect(lastInput('image.setTool')).toEqual({ path: PICTURE, tool: 'text' })
  })

  it('does not offer the Text tool once it is armed', () => {
    showPicture([background], 'bg')
    useCanvasViews.getState().setTool(PICTURE, 'text')
    render(<TextPanel />)

    expect(screen.queryByText(t('text.noCaption'))).not.toBeNull()
    expect(screen.queryByRole('button', { name: t('text.armTool') })).toBeNull()
  })

  it('sets the armed caption’s type through image.setText', () => {
    showPicture([background, point], 'point')
    render(<TextPanel />)

    fireEvent.change(control('text.font'), { target: { value: 'IBM Plex Mono' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'point',
      font: 'IBM Plex Mono',
    })

    fireEvent.change(control('text.size'), { target: { value: '64' } })
    expect(lastInput('image.setText')).toEqual({ path: PICTURE, layerId: 'point', size: 64 })

    fireEvent.change(control('text.colour'), { target: { value: '#ff8800' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'point',
      color: '#ff8800',
    })
  })

  // In stops, as an HDR colour picker sets it: a picture of bytes holds no light past white.
  it('sets how far past white its words shine, on a float picture only', () => {
    showPicture([background, point], 'point')
    render(<TextPanel />)
    expect(field('text.intensity')).toBeNull()

    act(() => showPicture([background, point], 'point', { depth: 'half' }))
    expect(control('text.intensity')).toHaveProperty('value', '0')
    expect(tips()).toContain(t('imageDetails.intensityHint'))
    fireEvent.change(control('text.intensity'), { target: { value: '-2' } })
    expect(lastInput('image.setText')).toEqual({ path: PICTURE, layerId: 'point', intensity: -2 })
  })

  it('holds the leading and the tracking to the range image.setText takes', () => {
    showPicture([background, point], 'point')
    render(<TextPanel />)

    // A value the action refused would leave no record: the field gives only what it takes.
    fireEvent.change(control('text.lineHeight'), { target: { value: '9' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'point',
      lineHeight: TEXT_RANGE.lineHeight.max,
    })
    fireEvent.change(control('text.tracking'), { target: { value: '-1000' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'point',
      tracking: TEXT_RANGE.tracking.min,
    })
  })

  it('aligns its lines from the choice a GUI text is aligned by', () => {
    showPicture([background, point], 'point')
    render(<TextPanel />)

    expect(control('text.align')).toHaveProperty('value', 'left')
    fireEvent.change(control('text.align'), { target: { value: 'center' } })
    expect(lastInput('image.setText')).toEqual({ path: PICTURE, layerId: 'point', align: 'center' })
  })
})

describe('a caption’s box', () => {
  it('is given to a single line, which has none to size', () => {
    showPicture([background, point], 'point')
    render(<TextPanel />)

    expect(field('text.boxWidth')).toBeNull()
    expect(control('text.flow')).toHaveProperty('value', 'point')
    fireEvent.change(control('text.flow'), { target: { value: 'box' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'point',
      width: 480,
      height: 120,
    })
  })

  it('is sized on a paragraph, and taken away to go back to one line', () => {
    showPicture([background, paragraph], 'paragraph')
    render(<TextPanel />)

    expect(control('text.boxWidth')).toHaveProperty('value', '300')
    fireEvent.change(control('text.boxHeight'), { target: { value: '140' } })
    expect(lastInput('image.setText')).toEqual({
      path: PICTURE,
      layerId: 'paragraph',
      height: 140,
    })

    fireEvent.change(control('text.flow'), { target: { value: 'point' } })
    expect(lastInput('image.setText')).toEqual({ path: PICTURE, layerId: 'paragraph', point: true })
    expect(calls.every(call => call.name === 'image.setText')).toBe(true)
  })
})
