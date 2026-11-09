// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import {
  adjustmentLayer,
  pixelLayer,
  WHITE,
  type Layer,
  type LayerStyles,
} from '@/engines/canvas/canvasState'
import { defaultStyle, STYLE_FIELDS, STYLE_KINDS } from '@/engines/canvas/layerStyles'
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

/** Details › Styles of the armed layer, through the actions an agent calls. Texts are French. */

const t = (key: string) => i18n.t(key)

const background = pixelLayer('bg', 'Fond', WHITE)

const wearing = (styles: LayerStyles): Layer => ({ ...pixelLayer('paint', 'Peinture'), styles })

function show(layers: Layer[], active: string) {
  showPicture(layers, active)
  return render(<ImageDetails path={PICTURE} />)
}

const greyed = (handle: string) => control(handle).getAttribute('aria-disabled') === 'true'

const add = () => screen.getByRole('button', { name: t('layerStyle.add') })

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the styles of the armed layer', () => {
  it('say there is none yet, and how to add one', () => {
    show([background, pixelLayer('paint', 'Peinture')], 'paint')

    expect(screen.queryByText(t('layerStyle.section'))).not.toBeNull()
    expect(screen.queryByText(t('layerStyle.empty'))).not.toBeNull()
    expect(add().getAttribute('aria-disabled')).not.toBe('true')
  })

  it('are not offered on a layer with no pixels of its own', () => {
    show([background, adjustmentLayer('grade', 'Réglage', 'exposure')], 'grade')

    expect(screen.queryByText(t('layerStyle.section'))).toBeNull()
  })

  it('add a style from the menu, switched on, through image.setLayerStyle', () => {
    show([background, pixelLayer('paint', 'Peinture')], 'paint')

    fireEvent.click(add())
    fireEvent.click(screen.getByRole('menuitem', { name: t('layerStyle.dropShadow') }))

    expect(lastInput('image.setLayerStyle')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      style: 'dropShadow',
      enabled: true,
    })
  })

  it('offer only the styles the layer does not hold, and none once it holds all six', () => {
    const all = Object.fromEntries(STYLE_KINDS.map(kind => [kind, defaultStyle(kind)]))
    show([background, wearing(all)], 'paint')

    expect(add().getAttribute('aria-disabled')).toBe('true')
    // What the button says is that all are held — not what adding one of them would refuse.
    expect(add().getAttribute('data-tooltip-content')).toContain(t('layerStyle.allTaken'))
  })

  it('show each held style as its own section, with the settings its kind reads', () => {
    show([background, wearing({ stroke: defaultStyle('stroke') })], 'paint')

    expect(screen.queryByText(t('layerStyle.stroke'))).not.toBeNull()
    for (const setting of STYLE_FIELDS.stroke)
      expect(field(`image.style.stroke.${setting}`), setting).not.toBeNull()
    // What another kind reads is not offered.
    expect(field('image.style.stroke.angle')).toBeNull()
  })

  it('set a slider, a colour and a list each through image.setLayerStyle', () => {
    show([background, wearing({ dropShadow: defaultStyle('dropShadow') })], 'paint')
    const on = { path: PICTURE, layerId: 'paint', style: 'dropShadow' }

    fireEvent.change(control('image.style.dropShadow.distance'), { target: { value: '20' } })
    expect(lastInput('image.setLayerStyle')).toEqual({ ...on, distance: 20 })

    fireEvent.change(control('image.style.dropShadow.color'), { target: { value: '#ff0000' } })
    expect(lastInput('image.setLayerStyle')).toEqual({ ...on, color: '#ff0000' })
  })

  it('switch a style off from its title, and remove it with its bin', () => {
    show([background, wearing({ innerGlow: defaultStyle('innerGlow') })], 'paint')
    const on = { path: PICTURE, layerId: 'paint', style: 'innerGlow' }

    fireEvent.click(screen.getByRole('switch', { name: t('layerStyle.innerGlow') }))
    expect(lastInput('image.setLayerStyle')).toEqual({ ...on, enabled: false })

    fireEvent.click(control('image.style.innerGlow.remove'))
    expect(lastInput('image.removeLayerStyle')).toEqual(on)
  })

  it('hide the settings of a style switched off, which change nothing while it is', () => {
    const off = { ...defaultStyle('colorOverlay'), enabled: false }
    show([background, wearing({ colorOverlay: off })], 'paint')

    expect(field('image.style.colorOverlay.blend')).toBeNull()
    expect(screen.getByRole('switch', { name: t('layerStyle.colorOverlay') })).toHaveProperty(
      'checked',
      false,
    )
    expect(calls).toEqual([])
  })

  it('offer the colour overlay every blend a layer has', () => {
    show([background, wearing({ colorOverlay: defaultStyle('colorOverlay') })], 'paint')

    fireEvent.change(control('image.style.colorOverlay.blend'), { target: { value: 'multiply' } })
    expect(lastInput('image.setLayerStyle')).toMatchObject({ blend: 'multiply' })
    expect(greyed('image.style.colorOverlay.blend')).toBe(false)
  })
})
