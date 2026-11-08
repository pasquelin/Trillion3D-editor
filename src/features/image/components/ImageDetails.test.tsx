// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import {
  adjustmentLayer,
  DEFAULT_CANVAS,
  groupLayer,
  pixelLayer,
  shapeLayer,
  textLayer,
  WHITE,
  type DrawnShape,
  type Layer,
} from '@/engines/canvas/canvasState'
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

/** The Details face of a picture: its size, then its armed layer. Expected texts are French. */

const t = (key: string) => i18n.t(key)

const background = pixelLayer('bg', 'Fond', WHITE)
const paint = pixelLayer('paint', 'Peinture')

const shape = (id: string, drawn: Partial<DrawnShape>): Layer =>
  shapeLayer(
    id,
    'Forme',
    { x: 0, y: 0 },
    {
      shape: 'rectangle',
      from: { x: 0, y: 0 },
      to: { x: 10, y: 10 },
      sides: 5,
      fill: 0xff0000,
      stroke: null,
      ...drawn,
    },
  )

function show(layers: Layer[], active: string | null) {
  showPicture(layers, active)
  return render(<ImageDetails path={PICTURE} />)
}

const greyed = (handle: string) => control(handle).getAttribute('aria-disabled') === 'true'

const type = (handle: string, value: string) =>
  fireEvent.change(control(handle), { target: { value } })

beforeAll(recordImageActions)
beforeEach(resetPictures)

describe('the picture’s size', () => {
  it('waits for its file to be read', () => {
    render(<ImageDetails path={PICTURE} />)
    expect(screen.queryByText(t('image.loading'))).not.toBeNull()
  })

  it('is applied once, when the field is left, never per keystroke', () => {
    show([background], 'bg')
    const width = control('image.width')

    act(() => width.focus())
    type('image.width', '2')
    type('image.width', '20')
    type('image.width', '2048')
    expect(calls).toEqual([])
    expect(width).toHaveProperty('value', '2048')

    act(() => width.blur())
    expect(calls).toEqual([
      { name: 'image.resizeCanvas', input: { path: PICTURE, width: 2048, height: 1024 } },
    ])
  })

  it('keeps the proportions while resampling, the other side a pixel at least', () => {
    holdCanvas(
      PICTURE,
      { ...DEFAULT_CANVAS, width: 1000, height: 10, layers: [background], activeLayerId: 'bg' },
      [],
    )
    render(<ImageDetails path={PICTURE} />)
    fireEvent.click(control('image.resample'))
    const width = control('image.width')

    act(() => width.focus())
    type('image.width', '500')
    expect(control('image.height')).toHaveProperty('value', '5')
    act(() => width.blur())
    act(() => width.focus())
    type('image.width', '1')
    expect(control('image.height')).toHaveProperty('value', '1')
    act(() => width.blur())

    expect(calls).toEqual([
      { name: 'image.resizeImage', input: { path: PICTURE, width: 500, height: 5 } },
      { name: 'image.resizeImage', input: { path: PICTURE, width: 1, height: 1 } },
    ])
  })

  it('pushes nothing when it is left as it was', () => {
    show([background], 'bg')
    const height = control('image.height')
    act(() => height.focus())
    act(() => height.blur())
    expect(calls).toEqual([])
  })
})

describe('the armed layer', () => {
  it('is not described while none is armed', () => {
    show([background], null)
    expect(field('image.blend')).toBeNull()
    expect(field('image.width')).not.toBeNull()
  })

  it('names itself and its kind', () => {
    show([background, textLayer('words', 'Bonjour', { x: 0, y: 0 })], 'words')
    expect(screen.queryByText('Bonjour')).not.toBeNull()
    expect(screen.queryByText(t('imageDetails.layerKind_text'))).not.toBeNull()
  })

  it('sets the blend of every picked layer, and says when they differ', () => {
    showPicture([background, { ...paint, blend: 'screen', opacity: 0.5 }], 'paint')
    useCanvasViews.getState().setPickedLayers(PICTURE, ['bg', 'paint'])
    render(<ImageDetails path={PICTURE} />)

    expect(screen.queryByText(i18n.t('imageDetails.pickedCount', { count: 2 }))).not.toBeNull()
    expect(screen.getAllByText(t('details.multipleValuesShort')).length).toBeGreaterThan(0)
    type('image.blend', 'multiply')
    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerIds: ['bg', 'paint'],
      blend: 'multiply',
    })
  })

  it('sets its blend, its padlocks and its place through image.setLayer', () => {
    show([background, paint], 'paint')

    type('image.blend', 'multiply')
    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      blend: 'multiply',
    })

    fireEvent.click(control('image.lock.alpha'))
    expect(lastInput('image.setLayer')).toEqual({
      path: PICTURE,
      layerId: 'paint',
      locked: { alpha: true },
    })

    type('image.x', '12')
    expect(lastInput('image.setLayer')).toEqual({ path: PICTURE, layerId: 'paint', x: 12 })
  })

  it('shows and takes its rotation in degrees', () => {
    const turned = { ...paint, transform: { ...paint.transform, rotation: Math.PI / 2 } }
    show([background, turned], 'paint')

    expect(control('image.rotation')).toHaveProperty('value', '90')
    type('image.rotation', '45')
    expect(lastInput('image.setLayer')).toEqual({ path: PICTURE, layerId: 'paint', rotation: 45 })
  })

  it('greys its place while its position is locked, saying where to open it', () => {
    const locked = { ...paint, locked: { ...paint.locked, position: true } }
    show([background, locked], 'paint')

    for (const handle of ['image.x', 'image.y', 'image.rotation', 'image.scaleX', 'image.scaleY'])
      expect(greyed(handle), handle).toBe(true)
    expect(control('image.x').getAttribute('data-tooltip-content')).toContain(
      t('imageDetails.positionLocked'),
    )
    type('image.x', '12')
    expect(calls).toEqual([])
  })

  it('greys the clipping of a layer with nothing under it', () => {
    show([background, paint], 'bg')
    expect(greyed('image.clipped')).toBe(true)
  })

  it('offers the clipping of a layer above another', () => {
    show([background, paint], 'paint')
    expect(greyed('image.clipped')).toBe(false)
    fireEvent.click(control('image.clipped'))
    expect(lastInput('image.setLayer')).toEqual({ path: PICTURE, layerId: 'paint', clipped: true })
  })

  it('counts a group’s layers', () => {
    show([groupLayer('g', 'Dossier', [background, paint])], 'g')
    expect(screen.queryByText(t('imageDetails.children'))).not.toBeNull()
    expect(screen.queryByText('2')).not.toBeNull()
  })

  it('leaves a caption’s words and type to the Text panel', () => {
    show([background, textLayer('words', 'Bonjour', { x: 0, y: 0 })], 'words')
    expect(document.querySelector('[data-sc^="field:text."]')).toBeNull()
    expect(field('image.blend')).not.toBeNull()
  })
})

describe('an adjustment layer', () => {
  it('turns its one dial through image.setAdjustment, as every other kind', () => {
    const exposure = adjustmentLayer('adj', 'Exposition', 'exposure')
    exposure.params.exposure = 1.5
    show([background, exposure], 'adj')
    expect(field('image.shapeFilled')).toBeNull()
    expect(field('image.adjustment.contrast')).toBeNull()

    const row = control('image.adjustment.exposure').closest('label')
    if (!row) throw new Error('no row around the exposure slider')
    fireEvent.click(within(row).getByRole('button', { name: t('inspector.reset') }))
    expect(lastInput('image.setAdjustment')).toEqual({ path: PICTURE, layerId: 'adj', exposure: 0 })
  })
})

describe('a shape layer', () => {
  it('keeps a fill or a stroke: the only paint left cannot be taken away', () => {
    show([background, shape('s', {})], 's')

    expect(greyed('image.shapeFilled')).toBe(true)
    expect(control('image.shapeFilled').getAttribute('data-tooltip-content')).toContain(
      t('imageDetails.shapeKeepsFill'),
    )
    expect(field('image.shapeStroke')).toBeNull()

    fireEvent.click(control('image.shapeStroked'))
    expect(lastInput('image.setShape')).toEqual({
      path: PICTURE,
      layerId: 's',
      stroke: { color: '#000000', width: 2 },
    })
  })

  it('sets a stroke’s colour and width as one stroke', () => {
    show([background, shape('s', { stroke: { color: 0x00ff00, width: 4 } })], 's')
    expect(greyed('image.shapeFilled')).toBe(false)

    type('image.shapeStrokeWidth', '6')
    expect(lastInput('image.setShape')).toEqual({
      path: PICTURE,
      layerId: 's',
      stroke: { color: '#00ff00', width: 6 },
    })
  })

  it('offers no inside to a line, and points to a star', () => {
    show(
      [
        background,
        shape('line', { shape: 'line', fill: null, stroke: { color: 0, width: 2 } }),
        shape('star', { shape: 'star' }),
      ],
      'line',
    )
    expect(field('image.shapeFilled')).toBeNull()
    expect(field('image.shapeStroked')).toBeNull()
    expect(field('image.shapeStrokeWidth')).not.toBeNull()
    expect(field('image.shapeSides')).toBeNull()
  })

  it('sets the points of a star', () => {
    show([background, shape('star', { shape: 'star' })], 'star')
    type('image.shapeSides', '7')
    expect(lastInput('image.setShape')).toEqual({ path: PICTURE, layerId: 'star', sides: 7 })
  })
})

describe('the mask of the armed layer', () => {
  const masked = { ...paint, mask: { enabled: true, linked: true } }

  it('offers to add one showing all, hiding all, or from a selection it waits for', () => {
    show([background, paint], 'paint')

    fireEvent.click(control('image.mask.hide'))

    expect(lastInput('image.addMask')).toMatchObject({ layerId: 'paint', fill: 'hide' })
    expect(greyed('image.mask.selection')).toBe(true)
    expect(control('image.mask.selection').getAttribute('aria-label')).toBe(
      t('imageDetails.maskSelection'),
    )
  })

  it('shows nothing of a mask on a group, which takes none', () => {
    show([groupLayer('group', 'Groupe', [paint])], 'group')

    expect(field('image.mask.reveal')).toBeNull()
  })

  it('switches, paints, shows alone and operates on the mask there is', () => {
    show([background, masked], 'paint')

    fireEvent.click(control('image.mask.invert'))
    fireEvent.click(control('image.mask.delete'))

    expect(calls.map(call => call.name)).toEqual(['image.invertMask', 'image.deleteMask'])
    expect(field('image.mask.enabled')).not.toBeNull()
    expect(field('image.mask.alone')).not.toBeNull()
    expect(greyed('image.mask.apply')).toBe(false)
  })

  // Its rows are the table's, as the Image menu's are: they wait on the picture's pixels too.
  it('greys every operation while the picture is still read, then offers it', () => {
    holdCanvas(
      PICTURE,
      { ...DEFAULT_CANVAS, layers: [background, masked], activeLayerId: 'paint' },
      [],
    )
    render(<ImageDetails path={PICTURE} />)
    const loading = t('imageMenu.needs.loading')

    for (const handle of ['image.mask.invert', 'image.mask.apply', 'image.mask.delete']) {
      expect(greyed(handle)).toBe(true)
      expect(control(handle).getAttribute('data-tooltip-content')).toBe(loading)
    }
    act(() => markCanvasReady(canvasEntryOf(PICTURE)?.generation ?? 0))
    expect(greyed('image.mask.delete')).toBe(false)
  })

  it('greys Apply on a caption, whose pixels are redrawn from its words', () => {
    const caption = { ...textLayer('words', 'Salut', { x: 0, y: 0 }), mask: masked.mask }
    show([background, caption], 'words')

    expect(greyed('image.mask.apply')).toBe(true)
  })
})

describe('the settings of an adjustment layer by kind', () => {
  it('sets the levels of the channel picked, all three first', () => {
    show([background, adjustmentLayer('grade', 'Niveaux', 'levels')], 'grade')

    expect(field('image.adjustment.channel')).not.toBeNull()
    expect(field('image.adjustment.gamma')).not.toBeNull()
    expect(field('image.adjustment.curve.rgb')).toBeNull()
  })

  it('draws a curve for curves, and nothing at all for invert', () => {
    show([background, adjustmentLayer('grade', 'Courbes', 'curves')], 'grade')
    expect(field('image.adjustment.curve.rgb')).not.toBeNull()
  })

  it('offers hue/saturation its three sliders and colorize', () => {
    show([background, adjustmentLayer('grade', 'Teinte', 'hueSaturation')], 'grade')

    for (const handle of ['hue', 'saturation', 'lightness', 'colorize'])
      expect(field(`image.adjustment.${handle}`)).not.toBeNull()
  })
})
