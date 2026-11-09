// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  WHITE,
  type Layer,
  type LayerStyleKind,
  type LayerStyles,
} from '@/engines/canvas/canvasState'
import { defaultStyle, STYLE_FIELDS } from '@/engines/canvas/layerStyles'
import { canvasEntryOf, holdCanvas, markCanvasReady } from '@/stores/canvases'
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
import { ImageDetails } from './ImageDetails'

/** Details of the style picked under its layer in the Layers panel. Texts are French. */

const t = (key: string) => i18n.t(key)

const background = pixelLayer('bg', 'Fond', WHITE)

const wearing = (styles: LayerStyles): Layer => ({ ...pixelLayer('paint', 'Peinture'), styles })

/** The picture with `layers`, `paint` armed and its `style` picked when one is named. */
function show(layers: Layer[], style?: LayerStyleKind) {
  showPicture(layers, 'paint')
  if (style) useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'style', id: style })
  return render(<ImageDetails path={PICTURE} />)
}

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the style picked in the Layers panel', () => {
  it('replaces the layer in Details, saying what it is and whose it is', () => {
    show([background, wearing({ stroke: defaultStyle('stroke') })], 'stroke')

    expect(screen.queryByText(t('imageDetails.style'))).not.toBeNull()
    expect(screen.getAllByText(t('layerStyle.stroke')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Peinture')).not.toBeNull()
    // The layer's own sections give way, as they do for an adjustment picked.
    expect(screen.queryByText(t('imageDetails.compositing'))).toBeNull()
  })

  it('is not shown while none is picked: Details shows the layer, with no list of styles', () => {
    show([background, wearing({ stroke: defaultStyle('stroke') })])

    expect(screen.queryByText(t('imageDetails.compositing'))).not.toBeNull()
    expect(field('image.style.stroke.size')).toBeNull()
  })

  it('shows the settings its kind reads, and none another reads', () => {
    show([background, wearing({ stroke: defaultStyle('stroke') })], 'stroke')

    for (const setting of STYLE_FIELDS.stroke)
      expect(field(`image.style.stroke.${setting}`), setting).not.toBeNull()
    expect(field('image.style.stroke.angle')).toBeNull()
  })

  it('sets a slider and a colour each through image.setLayerStyle', () => {
    show([background, wearing({ dropShadow: defaultStyle('dropShadow') })], 'dropShadow')
    const on = { path: PICTURE, layerId: 'paint', style: 'dropShadow' }

    fireEvent.change(control('image.style.dropShadow.distance'), { target: { value: '20' } })
    expect(lastInput('image.setLayerStyle')).toEqual({ ...on, distance: 20 })

    fireEvent.change(control('image.style.dropShadow.color'), { target: { value: '#ff0000' } })
    expect(lastInput('image.setLayerStyle')).toEqual({ ...on, color: '#ff0000' })
  })

  it('keeps its settings at hand while it is switched off, its eye in the Layers panel', () => {
    const off = { ...defaultStyle('colorOverlay'), enabled: false }
    show([background, wearing({ colorOverlay: off })], 'colorOverlay')

    expect(field('image.style.colorOverlay.blend')).not.toBeNull()
    expect(screen.queryByRole('switch', { name: t('layerStyle.colorOverlay') })).toBeNull()
    expect(calls).toEqual([])
  })

  // Rule 9: what would cut a float picture's light is offered greyed, saying why.
  it('greys the blends a float picture refuses, as the layer’s own are', () => {
    holdCanvas(
      PICTURE,
      {
        ...DEFAULT_CANVAS,
        layers: [wearing({ colorOverlay: defaultStyle('colorOverlay') })],
        activeLayerId: 'paint',
        depth: 'float',
      },
      [],
    )
    markCanvasReady(canvasEntryOf(PICTURE)?.generation ?? 0)
    useCanvasViews.getState().setPickedPart(PICTURE, { kind: 'style', id: 'colorOverlay' })
    render(<ImageDetails path={PICTURE} />)

    const options = [...control('image.style.colorOverlay.blend').querySelectorAll('option')]
    const disabled = (mode: string) => options.find(option => option.value === mode)?.disabled
    expect(disabled('screen')).toBe(true)
    expect(disabled('multiply')).toBe(false)
  })

  it('offers the colour overlay every blend a layer has', () => {
    show([background, wearing({ colorOverlay: defaultStyle('colorOverlay') })], 'colorOverlay')

    fireEvent.change(control('image.style.colorOverlay.blend'), { target: { value: 'multiply' } })
    expect(lastInput('image.setLayerStyle')).toMatchObject({ blend: 'multiply' })
  })
})
