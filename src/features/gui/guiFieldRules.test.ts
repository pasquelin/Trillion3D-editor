// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_GRID,
  DEFAULT_PLACEMENT,
  DEFAULT_STACK,
  DEFAULT_STYLE,
  NO_EDGES,
  type UiBindingSource,
  type UiBoxes,
  type UiElement,
  type UiElementType,
  type UiGrid,
  type UiInteraction,
  type UiPlacement,
  type UiSizing,
  type UiStack,
  type UiStyle,
} from '@shared/domain/ui'
import { newUiElement } from '@shared/domain/uiDocument'
import { createDomUiRenderer } from '@/runtime/ui/domUiRenderer'
import { createGuiLayer, type GuiLayer } from '@/runtime/ui/guiLayer'
import { uiDocumentOf, uiScreen } from '@/runtime/ui/ui-fixtures'
import { layoutOf, type UiMeasure } from '@/runtime/ui/uiLayout'
import {
  aspectCounts,
  bindableOf,
  bindingWaitsOn,
  borderColorCounts,
  cursorCounts,
  enabledCounts,
  GUI_SAID,
  guiRowWaitsOn,
  hangsFreely,
  heightCounts,
  justifyCounts,
  opacityCounts,
  paddingCounts,
  pictureChosen,
  radiusCounts,
  takesStackShare,
  trackCounts,
  widthCounts,
  type GuiRow,
} from './guiFieldRules'

/**
 * Each rule says an option does nothing in some state, and the Details panel greys or leaves it out
 * there. So each is held here to what it claims, by the code that would read the option: the solver
 * for a placement, the renderer for a look, a running layer for a gesture. Both ways: changing the
 * option changes nothing where the rule says so, and something where it does not.
 */

const px = (value: number): UiSizing => ({ mode: 'fixed', length: { unit: 'px', value } })

const at = (place: Partial<UiPlacement>): UiPlacement => ({ ...DEFAULT_PLACEMENT, ...place })

const FIXED = { width: px(80), height: px(30) }

const child = (place: Partial<UiPlacement> = {}, id = 'child'): UiElement => ({
  ...newUiElement('spacer', () => id),
  place: at(place),
})

const ROOMY = at({ size: { width: px(600), height: px(400) } })

const stackOf = (children: readonly UiElement[], fields: Partial<UiStack> = {}) => ({
  ...newUiElement('stack', () => 'parent'),
  stack: { ...DEFAULT_STACK, ...fields },
  place: ROOMY,
  children,
})

const gridOf = (children: readonly UiElement[], fields: Partial<UiGrid> = {}): UiElement => ({
  ...newUiElement('grid', () => 'parent'),
  grid: { ...DEFAULT_GRID, ...fields },
  place: ROOMY,
  children,
})

const panelOf = (children: readonly UiElement[]): UiElement => ({
  ...newUiElement('panel', () => 'parent'),
  place: ROOMY,
  children,
})

const measured: UiMeasure = () => ({ width: 40, height: 20 })

const laid = (parent: UiElement): UiBoxes =>
  layoutOf(uiScreen([parent]), { width: 1000, height: 500 }, measured)

const boxes = (parent: UiElement) => [...laid(parent).entries()]

describe('anchor, pivot and offset', () => {
  const moved = {
    anchor: 'bottomRight',
    pivot: 'center',
    offset: { x: 33, y: 44 },
  } satisfies Partial<UiPlacement>

  it.each([
    ['a stack', (kids: UiElement[]) => stackOf(kids)],
    ['a grid', (kids: UiElement[]) => gridOf(kids)],
  ])('do nothing under %s, which lays its children out', (_, parentOf) => {
    expect(boxes(parentOf([child({ size: FIXED, ...moved })]))).toEqual(
      boxes(parentOf([child({ size: FIXED })])),
    )
    expect(hangsFreely(parentOf([]))).toBe(false)
  })

  it('place a child everywhere else', () => {
    expect(boxes(panelOf([child({ size: FIXED, ...moved })]))).not.toEqual(
      boxes(panelOf([child({ size: FIXED })])),
    )
    expect(hangsFreely(panelOf([]))).toBe(true)
    expect(hangsFreely(null)).toBe(true)
  })
})

describe('a share of the spare room', () => {
  const beside = child({ size: FIXED }, 'other')

  it('reaches a child of a stack', () => {
    expect(boxes(stackOf([child({ size: FIXED, grow: 1 }), beside]))).not.toEqual(
      boxes(stackOf([child({ size: FIXED }), beside])),
    )
    expect(takesStackShare(stackOf([]))).toBe(true)
  })

  it.each([
    ['a panel', panelOf],
    ['a grid', (kids: UiElement[]) => gridOf(kids)],
  ])('does nothing under %s', (_, parentOf) => {
    expect(boxes(parentOf([child({ size: FIXED, grow: 3 }), beside]))).toEqual(
      boxes(parentOf([child({ size: FIXED }), beside])),
    )
    expect(takesStackShare(parentOf([]))).toBe(false)
  })
})

describe('width and height against a parent that stretches', () => {
  const tall = { width: px(11), height: px(22) }
  const short = { width: px(55), height: px(66) }

  it('drops the height across a row, the aspect with it', () => {
    const row = (place: Partial<UiPlacement>) =>
      stackOf([child(place)], { direction: 'row', align: 'stretch' })
    const element = child({ size: tall })

    expect(boxes(row({ size: tall }))).toEqual(boxes(row({ size: { ...tall, height: px(99) } })))
    expect(boxes(row({ size: tall }))).toEqual(boxes(row({ size: tall, aspect: 2 })))
    expect(heightCounts(element, row({}))).toBe(false)
    expect(aspectCounts(row({}))).toBe(false)
    // The width still leads along the row.
    expect(boxes(row({ size: tall }))).not.toEqual(boxes(row({ size: short })))
    expect(widthCounts(element, row({}))).toBe(true)
  })

  it('drops the width across a column', () => {
    const column = (place: Partial<UiPlacement>) => stackOf([child(place)], { align: 'stretch' })
    const element = child({ size: tall })

    expect(boxes(column({ size: tall }))).toEqual(
      boxes(column({ size: { ...tall, width: px(99) } })),
    )
    expect(widthCounts(element, column({}))).toBe(false)
    expect(heightCounts(element, column({}))).toBe(true)
    expect(aspectCounts(column({}))).toBe(true)
  })

  it('keeps the width across a column while an aspect turns it into the height', () => {
    const column = (place: Partial<UiPlacement>) => stackOf([child(place)], { align: 'stretch' })
    const held = child({ size: tall, aspect: 2 })

    expect(boxes(column({ size: tall, aspect: 2 }))).not.toEqual(
      boxes(column({ size: { ...tall, width: px(99) }, aspect: 2 })),
    )
    expect(widthCounts(held, column({}))).toBe(true)
  })

  it('keeps both while the stack wraps: several lines take what each child holds', () => {
    const wrapped = (place: Partial<UiPlacement>) =>
      stackOf([child(place), child({ size: { width: px(590), height: px(10) } }, 'next')], {
        direction: 'row',
        align: 'stretch',
        wrap: true,
      })
    const element = child({ size: tall })

    expect(boxes(wrapped({ size: tall }))).not.toEqual(
      boxes(wrapped({ size: { ...tall, height: px(99) } })),
    )
    expect(heightCounts(element, wrapped({}))).toBe(true)
    expect(
      widthCounts(element, stackOf([element, child({}, 'next')], { align: 'stretch', wrap: true })),
    ).toBe(true)
  })

  it('drops the width in a grid that stretches, and keeps the height that makes the row', () => {
    const stretched = (place: Partial<UiPlacement>) =>
      gridOf([child(place), child({ size: FIXED }, 'next')], { align: 'stretch' })
    const element = child({ size: tall })

    expect(boxes(stretched({ size: tall }))).toEqual(
      boxes(stretched({ size: { ...tall, width: px(99) } })),
    )
    expect(boxes(stretched({ size: tall }))).not.toEqual(
      boxes(stretched({ size: { ...tall, height: px(99) } })),
    )
    expect(widthCounts(element, stretched({}))).toBe(false)
    expect(heightCounts(element, stretched({}))).toBe(true)
    expect(aspectCounts(stretched({}))).toBe(true)
  })

  it('keeps everything under a parent that does not stretch', () => {
    for (const parent of [panelOf([]), stackOf([]), gridOf([])]) {
      const element = child({ size: tall })
      expect(widthCounts(element, parent)).toBe(true)
      expect(heightCounts(element, parent)).toBe(true)
      expect(aspectCounts(parent)).toBe(true)
    }
    expect(boxes(panelOf([child({ size: tall })]))).not.toEqual(
      boxes(panelOf([child({ size: short })])),
    )
  })
})

describe('the bounds of an axis a parent sets', () => {
  const bound = { width: 300, height: 300 }
  const tall = { width: px(11), height: px(22) }

  it('do nothing on the width across a stretching column, and act on the height', () => {
    const column = (place: Partial<UiPlacement>) => stackOf([child(place)], { align: 'stretch' })
    const element = child({ size: tall })

    expect(boxes(column({ size: tall, min: { width: 300, height: 0 } }))).toEqual(
      boxes(column({ size: tall })),
    )
    expect(boxes(column({ size: tall, min: { width: 0, height: 300 } }))).not.toEqual(
      boxes(column({ size: tall })),
    )
    expect(guiRowWaitsOn('limitWidth', element, column({}))).toEqual({
      own: 'gui.needs.stretchedByStack',
    })
    expect(guiRowWaitsOn('limitHeight', element, column({}))).toBeUndefined()
  })

  it('do nothing on the height across a stretching row, and act on the width', () => {
    const row = (place: Partial<UiPlacement>) =>
      stackOf([child(place)], { align: 'stretch', direction: 'row' })
    const element = child({ size: tall })

    expect(boxes(row({ size: tall, min: { width: 0, height: 300 } }))).toEqual(
      boxes(row({ size: tall })),
    )
    expect(boxes(row({ size: tall, min: { width: 300, height: 0 } }))).not.toEqual(
      boxes(row({ size: tall })),
    )
    expect(guiRowWaitsOn('limitHeight', element, row({}))).toEqual({
      own: 'gui.needs.stretchedByStack',
    })
    expect(guiRowWaitsOn('limitWidth', element, row({}))).toBeUndefined()
  })

  it('act on both under a parent that does not stretch', () => {
    const element = child({ size: tall, min: bound })

    expect(boxes(panelOf([element]))).not.toEqual(boxes(panelOf([child({ size: tall })])))
    expect(guiRowWaitsOn('limitWidth', element, panelOf([]))).toBeUndefined()
    expect(guiRowWaitsOn('limitHeight', element, panelOf([]))).toBeUndefined()
  })
})

describe('the opacity of what draws nothing', () => {
  const painted = {
    ...DEFAULT_STYLE,
    background: { kind: 'color', color: '#112233' },
  } satisfies UiStyle

  it('waits on some paint for a spacer, a bare image and an empty frame', () => {
    for (const type of [
      'spacer',
      'image',
      'panel',
      'stack',
      'grid',
      'scroll',
    ] satisfies UiElementType[]) {
      const bare = newUiElement(type, () => 'a')
      expect(opacityCounts(bare), type).toBe(false)
      expect(guiRowWaitsOn('opacity', bare, null), type).toEqual({ own: 'gui.needs.paint' })
      expect(opacityCounts({ ...bare, style: painted }), type).toBe(true)
    }
  })

  it('acts on what holds something, and on what gets its words while the game runs', () => {
    expect(opacityCounts({ ...newUiElement('panel', () => 'a'), children: [child()] })).toBe(true)
    for (const type of [
      'text',
      'button',
      'input',
      'checkbox',
      'progress',
      'slider',
    ] satisfies UiElementType[])
      expect(opacityCounts(newUiElement(type, () => 'a')), type).toBe(true)
  })
})

describe('the height of an element held to an aspect', () => {
  const held = (height: UiSizing) => child({ size: { width: px(100), height }, aspect: 2 })

  it.each([
    ['a panel', panelOf],
    ['a grid', (kids: UiElement[]) => gridOf(kids)],
    ['a row', (kids: UiElement[]) => stackOf(kids, { direction: 'row' })],
    ['a column', (kids: UiElement[]) => stackOf(kids)],
  ])('is the width over the aspect under %s, whatever it says', (_, parentOf) => {
    expect(boxes(parentOf([held(px(11))]))).toEqual(boxes(parentOf([held({ mode: 'auto' })])))
    expect(heightCounts(held(px(11)), parentOf([]))).toBe(false)
  })

  it('still claims a share of a column when it stretches along it', () => {
    const column = (height: UiSizing) =>
      stackOf([held(height), child({ size: FIXED }, 'next')], { justify: 'center' })

    expect(boxes(column({ mode: 'stretch' }))).not.toEqual(boxes(column(px(11))))
    expect(heightCounts(held({ mode: 'stretch' }), column({ mode: 'stretch' }))).toBe(true)
  })

  it('is what it says with no aspect', () => {
    const free = child({ size: { width: px(100), height: px(11) } })

    expect(heightCounts(free, panelOf([]))).toBe(true)
  })
})

describe('the room a stack has left', () => {
  const spread = (kids: readonly UiElement[], fields: Partial<UiStack> = {}) =>
    stackOf(kids, { justify: 'center', ...fields })
  const start = (kids: readonly UiElement[], fields: Partial<UiStack> = {}) =>
    stackOf(kids, { justify: 'start', ...fields })

  it('is shared by justify while no child claims it', () => {
    const kids = [child({ size: FIXED })]

    expect(boxes(spread(kids))).not.toEqual(boxes(start(kids)))
    expect(justifyCounts(spread(kids))).toBe(true)
  })

  it.each([
    ['grows', { size: FIXED, grow: 1 }],
    ['stretches along it', { size: { width: px(80), height: { mode: 'stretch' } } }],
  ] satisfies [string, Partial<UiPlacement>][])(
    'is out of justify’s hands once a child %s',
    (_, place) => {
      const kids = [child(place), child({ size: FIXED }, 'next')]

      expect(boxes(spread(kids))).toEqual(boxes(start(kids)))
      expect(justifyCounts(spread(kids))).toBe(false)
    },
  )

  it('stays justify’s while the stack wraps, a line without a grower having its own slack', () => {
    const kids = [
      child({ size: { width: px(590), height: px(30) } }),
      child({ size: { width: px(590), height: px(30) } }, 'second'),
      child({ size: FIXED, grow: 1 }, 'third'),
    ]
    const fields = { direction: 'row', wrap: true } satisfies Partial<UiStack>

    expect(boxes(spread(kids, fields))).not.toEqual(boxes(start(kids, fields)))
    expect(justifyCounts(spread(kids, fields))).toBe(true)
  })
})

describe('the padding of a leaf that draws nothing inside it', () => {
  const PADDED = { top: 9, right: 9, bottom: 9, left: 9 }
  const padded = (element: UiElement): UiElement => ({
    ...element,
    style: { ...element.style, padding: PADDED },
  })
  const TYPES = ['spacer', 'image', 'progress', 'slider', 'checkbox'] satisfies UiElementType[]
  const typed = (type: (typeof TYPES)[number]) => newUiElement(type, () => 'child')

  it.each(TYPES)('does nothing on a %s of a fixed size', type => {
    const element: UiElement = { ...typed(type), place: at({ size: FIXED }) }

    expect(boxes(panelOf([padded(element)]))).toEqual(boxes(panelOf([element])))
    expect(paddingCounts(element)).toBe(false)
  })

  it.each(TYPES)('grows a %s sized by its content', type => {
    const element: UiElement = { ...typed(type), place: at({}) }

    expect(boxes(panelOf([padded(element)]))).not.toEqual(boxes(panelOf([element])))
    expect(paddingCounts(element)).toBe(true)
  })

  it('does nothing on an empty frame of a fixed size', () => {
    const frame: UiElement = { ...newUiElement('panel', () => 'child'), place: at({ size: FIXED }) }

    expect(boxes(panelOf([padded(frame)]))).toEqual(boxes(panelOf([frame])))
    expect(paddingCounts(frame)).toBe(false)
    expect(paddingCounts({ ...frame, place: at({}) })).toBe(true)
  })

  it('moves the words of a text and the children of a panel, whatever their size', () => {
    const text: UiElement = { ...newUiElement('text', () => 'a'), place: at({ size: FIXED }) }
    const inner = child({ size: FIXED }, 'inner')
    const framed: UiElement = {
      ...newUiElement('panel', () => 'child'),
      place: at({ size: FIXED }),
      children: [inner],
    }

    expect(paddingCounts(text)).toBe(true)
    expect(paddingCounts(framed)).toBe(true)
    expect(boxes(panelOf([padded(framed)]))).not.toEqual(boxes(panelOf([framed])))
  })
})

describe('what the renderer paints', () => {
  const host = (): HTMLElement => {
    const made = document.createElement('div')
    document.body.append(made)
    return made
  }
  const paintOf = (element: UiElement): string => {
    const into = host()
    const box = { x: 0, y: 0, width: 100, height: 100 }
    createDomUiRenderer({
      host: into,
      assets: { urlOf: ref => `blob:${ref.id}` },
    }).draw([
      {
        ui: 'one',
        document: uiDocumentOf(uiScreen([element])),
        boxes: new Map([
          ['root', box],
          [element.id, box],
        ]),
        values: new Map(),
        order: 0,
      },
    ])
    return into.querySelector(`[data-ui-element="${element.id}"]`)?.getAttribute('style') ?? ''
  }
  const styled = (element: UiElement, style: Partial<UiStyle>): UiElement => ({
    ...element,
    style: { ...DEFAULT_STYLE, ...style },
  })
  const border = (fields: Partial<UiStyle['border']>): UiStyle['border'] => ({
    ...DEFAULT_STYLE.border,
    ...fields,
  })
  const panel = newUiElement('panel', () => 'one')
  const RED = { kind: 'color', color: '#aa0000' } satisfies UiStyle['background']

  afterEach(() => document.body.replaceChildren())

  it('draws no border colour while the border has no width', () => {
    const none = styled(panel, { border: border({ width: 0, color: '#112233' }) })

    expect(paintOf(none)).toBe(paintOf(styled(panel, { border: border({ width: 0 }) })))
    expect(borderColorCounts(none)).toBe(false)

    const drawn = styled(panel, { border: border({ width: 2, color: '#112233' }) })
    expect(paintOf(drawn)).not.toBe(paintOf(styled(panel, { border: border({ width: 2 }) })))
    expect(borderColorCounts(drawn)).toBe(true)
  })

  it('reads the track of a bar only while the style paints no background', () => {
    const bar = newUiElement('progress', () => 'one')
    const track = (color: string) => ({ ...bar, progress: { ...bar.progress, track: color } })

    expect(paintOf(styled(track('#112233'), { background: RED }))).toBe(
      paintOf(styled(track('#445566'), { background: RED })),
    )
    expect(trackCounts(styled(bar, { background: RED }))).toBe(false)

    expect(paintOf(track('#112233'))).not.toBe(paintOf(track('#445566')))
    expect(trackCounts(bar)).toBe(true)
  })

  it('reads the fit and the tint of a picture only once there is a picture', () => {
    const image = newUiElement('image', () => 'one')
    const of = (assetId: string, fit: 'cover' | 'none', tint: string) => ({
      ...image,
      image: { assetId, fit, tint },
    })

    expect(paintOf(of('', 'cover', '#112233'))).toBe(paintOf(of('', 'none', '#445566')))
    expect(pictureChosen('')).toBe(false)

    expect(paintOf(of('a.png', 'cover', '#ffffff'))).not.toBe(
      paintOf(of('a.png', 'none', '#ffffff')),
    )
    expect(pictureChosen('a.png')).toBe(true)
  })

  it('lets an image’s own picture cover the picture and the fit of its background', () => {
    const image = newUiElement('image', () => 'one')
    const pictured = { ...image, image: { ...image.image, assetId: 'own.png' } }
    const behind = (fit: 'cover' | 'none'): UiStyle['background'] => ({
      kind: 'image',
      assetId: 'fill.png',
      fit,
    })

    expect(paintOf(styled(pictured, { background: behind('cover') }))).toBe(
      paintOf(styled(pictured, { background: behind('none') })),
    )
    expect(
      guiRowWaitsOn('backgroundFit', styled(pictured, { background: behind('none') }), null),
    ).toEqual({ own: 'gui.needs.ownPicture' })
    expect(
      guiRowWaitsOn('backgroundFit', styled(image, { background: behind('none') }), null),
    ).toBeUndefined()
  })

  it('lets a tint cover the colour of a background, and white leave it showing', () => {
    const image = newUiElement('image', () => 'one')
    const tinted = (tint: string) => ({ ...image, image: { ...image.image, assetId: 'a', tint } })
    const fill = (color: string): UiStyle['background'] => ({ kind: 'color', color })

    expect(paintOf(styled(tinted('#112233'), { background: fill('#aa0000') }))).toBe(
      paintOf(styled(tinted('#112233'), { background: fill('#00aa00') })),
    )
    expect(guiRowWaitsOn('backgroundColor', tinted('#112233'), null)).toEqual({
      own: 'gui.needs.whiteTint',
    })

    expect(paintOf(styled(tinted('#ffffff'), { background: fill('#aa0000') }))).not.toBe(
      paintOf(styled(tinted('#ffffff'), { background: fill('#00aa00') })),
    )
    expect(guiRowWaitsOn('backgroundColor', tinted('#FFFFFF'), null)).toBeUndefined()
  })

  it('draws no part of a bar whose ends make no range, whatever its fill or value', () => {
    const bar = newUiElement('progress', () => 'one')
    const flat = (fill: string, value: number) => ({
      ...bar,
      progress: { ...bar.progress, min: 5, max: 5, fill, value },
    })
    const partOf = (element: UiElement) => {
      paintOf(element)
      const nodes = document.querySelectorAll('[data-ui-element="one"]')
      return nodes[nodes.length - 1]?.firstElementChild?.getAttribute('style') ?? ''
    }

    expect(partOf(flat('#112233', 1))).toContain('width: 0%')
    for (const row of ['value', 'fill'] satisfies GuiRow[])
      expect(guiRowWaitsOn(row, flat('#112233', 1), null), row).toEqual({
        turn: 'raise',
        names: [{ key: 'gui.fields.max' }],
        past: 5,
      })
    for (const row of ['value', 'fill'] satisfies GuiRow[])
      expect(guiRowWaitsOn(row, bar, null), row).toBeUndefined()
  })

  it('reads the fit of a background only once there is a picture', () => {
    const fill = (assetId: string, fit: 'cover' | 'none'): UiStyle['background'] => ({
      kind: 'image',
      assetId,
      fit,
    })

    expect(paintOf(styled(panel, { background: fill('', 'cover') }))).toBe(
      paintOf(styled(panel, { background: fill('', 'none') })),
    )
    expect(paintOf(styled(panel, { background: fill('a.png', 'cover') }))).not.toBe(
      paintOf(styled(panel, { background: fill('a.png', 'none') })),
    )
  })

  it('rounds only what is painted: a fill, a border, a picture, a bar, a slider', () => {
    expect(radiusCounts(panel)).toBe(false)
    expect(radiusCounts(newUiElement('text', () => 'one'))).toBe(false)
    expect(radiusCounts(newUiElement('button', () => 'one'))).toBe(false)
    expect(radiusCounts(newUiElement('image', () => 'one'))).toBe(false)
    expect(
      radiusCounts(styled(panel, { background: { kind: 'image', assetId: '', fit: 'cover' } })),
    ).toBe(false)

    expect(radiusCounts(styled(panel, { background: RED }))).toBe(true)
    expect(radiusCounts(styled(panel, { border: border({ width: 1 }) }))).toBe(true)
    expect(
      radiusCounts(styled(panel, { background: { kind: 'image', assetId: 'a', fit: 'cover' } })),
    ).toBe(true)
    expect(radiusCounts(newUiElement('progress', () => 'one'))).toBe(true)
    expect(radiusCounts(newUiElement('slider', () => 'one'))).toBe(true)
    const image = newUiElement('image', () => 'one')
    expect(radiusCounts({ ...image, image: { ...image.image, assetId: 'a.png' } })).toBe(true)
  })

  it('has nothing to round on a box it paints nothing on', () => {
    const paint = paintOf(panel)

    expect(paint).not.toContain('background')
    expect(paint).not.toContain('border:')
  })
})

describe('a running game', () => {
  let made: GuiLayer | null = null
  const fixedAt = (x: number) =>
    at({ offset: { x, y: 0 }, size: { width: px(50), height: px(50) } })

  async function run(elements: readonly UiElement[], state: Record<string, unknown> = {}) {
    const host = document.createElement('div')
    const holder = document.createElement('div')
    const canvas = document.createElement('canvas')
    holder.append(canvas, host)
    document.body.append(holder)
    const document_ = uiDocumentOf(uiScreen(elements))
    const bindings = elements.flatMap(element =>
      Object.keys(state).map(path => ({
        element: element.id,
        property: 'value',
        source: { kind: 'game', path } satisfies UiBindingSource,
        fallback: null,
      })),
    )
    const layer = createGuiLayer({
      host,
      canvas,
      source: {
        list: async () => ['GUI/One.ui.json'],
        read: async () => JSON.parse(JSON.stringify({ ...document_, bindings })),
      },
      url: async path => path,
      fonts: null,
      warn: () => {},
    })
    made = layer
    await layer.load()
    const heard: string[] = []
    layer.begin(['GUI/One.ui.json'], {
      state,
      component: () => undefined,
      action: event => void heard.push(event.element),
      click: () => {},
      emit: () => {},
    })
    layer.update()
    const point = (type: string, x: number) => {
      const event = new MouseEvent(type, {
        clientX: x,
        clientY: 5,
        bubbles: true,
        cancelable: true,
      })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      canvas.dispatchEvent(event)
      return event.defaultPrevented
    }
    return { canvas, heard, point }
  }

  afterEach(() => {
    made?.dispose()
    made = null
    document.body.replaceChildren()
  })

  const text = (
    id: string,
    x: number,
    fields: { interaction?: UiInteraction } = {},
  ): UiElement => ({
    ...newUiElement('text', () => id),
    place: fixedAt(x),
    ...fields,
  })

  it('lets a press through a text with no action, enabled or not', async () => {
    const element = text('plain', 0)
    expect(enabledCounts(element)).toBe(false)

    for (const enabled of [true, false]) {
      const { heard, point } = await run([{ ...element, enabled }])
      expect(point('pointerdown', 5)).toBe(false)
      point('pointerup', 5)
      expect(heard).toEqual([])
      made?.dispose()
      made = null
    }
  })

  it('reads enabled on a control, on anything given an action, and down a container', async () => {
    const button: UiElement = { ...newUiElement('button', () => 'press'), place: fixedAt(0) }
    expect(enabledCounts(button)).toBe(true)

    const on = await run([button])
    on.point('pointerdown', 5)
    on.point('pointerup', 5)
    expect(on.heard).toEqual(['press'])
    made?.dispose()

    const off = await run([{ ...button, enabled: false }])
    off.point('pointerdown', 5)
    off.point('pointerup', 5)
    expect(off.heard).toEqual([])

    const action: UiInteraction = { action: 'go', focusable: false, cursor: 'default' }
    expect(enabledCounts(text('word', 0, { interaction: action }))).toBe(true)
    expect(enabledCounts(newUiElement('panel', () => 'holder'))).toBe(true)
    expect(enabledCounts(newUiElement('spacer', () => 'gap'))).toBe(false)
    expect(enabledCounts(newUiElement('progress', () => 'bar'))).toBe(false)
    expect(enabledCounts(newUiElement('image', () => 'picture'))).toBe(false)
  })

  it('wears the cursor only over what answers the hand', async () => {
    const hand: UiInteraction = { action: '', focusable: false, cursor: 'pointer' }
    const plain = text('plain', 0, { interaction: hand })
    const acting = text('acting', 60, { interaction: { ...hand, action: 'go' } })
    const button: UiElement = {
      ...newUiElement('button', () => 'press'),
      place: fixedAt(120),
      interaction: hand,
    }
    const { canvas, point } = await run([plain, acting, button])

    point('pointermove', 5)
    expect(canvas.style.cursor).toBe('')
    expect(cursorCounts(plain)).toBe(false)

    point('pointermove', 65)
    expect(canvas.style.cursor).toBe('pointer')
    expect(cursorCounts(acting)).toBe(true)

    canvas.style.cursor = ''
    point('pointermove', 125)
    expect(canvas.style.cursor).toBe('pointer')
    expect(cursorCounts(button)).toBe(true)
  })

  it('lays a bound value only into what shows one', async () => {
    const panel: UiElement = { ...newUiElement('panel', () => 'holder'), place: fixedAt(0) }
    const words = text('words', 60)
    const { heard } = await run([panel, words], { score: 12 })

    expect(document.querySelector('[data-ui-element="holder"]')?.textContent).toBe('')
    expect(document.querySelector('[data-ui-element="words"]')?.textContent).toBe('12')
    expect(heard).toEqual([])
  })

  it('offers a value only to what shows one, its kind deciding', () => {
    const ALL = ['value', 'visible', 'enabled']
    const NO_VALUE = ['visible', 'enabled']
    for (const type of [
      'panel',
      'stack',
      'grid',
      'scroll',
      'spacer',
      'image',
    ] satisfies UiElementType[])
      expect(bindableOf(newUiElement(type, () => 'a')), type).toEqual(NO_VALUE)
    for (const type of [
      'text',
      'progress',
      'button',
      'slider',
      'input',
      'checkbox',
    ] satisfies UiElementType[])
      expect(bindableOf(newUiElement(type, () => 'a')), type).toEqual(ALL)
  })

  it('lets enabled wait on an action where nothing else would read it', () => {
    const action: UiInteraction = { action: 'go', focusable: false, cursor: 'default' }

    const waits = { own: 'gui.needs.bindEnabled' }

    expect(
      bindingWaitsOn(
        'enabled',
        newUiElement('image', () => 'a'),
      ),
    ).toEqual(waits)
    expect(
      bindingWaitsOn(
        'enabled',
        newUiElement('text', () => 'a'),
      ),
    ).toEqual(waits)
    expect(
      bindingWaitsOn('enabled', { ...newUiElement('text', () => 'a'), interaction: action }),
    ).toBeUndefined()
    expect(
      bindingWaitsOn(
        'enabled',
        newUiElement('panel', () => 'a'),
      ),
    ).toBeUndefined()
    expect(
      bindingWaitsOn(
        'enabled',
        newUiElement('slider', () => 'a'),
      ),
    ).toBeUndefined()
    expect(
      bindingWaitsOn(
        'visible',
        newUiElement('image', () => 'a'),
      ),
    ).toBeUndefined()
  })
})

describe('a stack with nothing, or one thing, in it', () => {
  const SETTINGS = [
    { direction: 'row' },
    { gap: 40 },
    { align: 'center' },
    { justify: 'end' },
    { wrap: true },
  ] satisfies Partial<UiStack>[]
  const kid = child({ size: FIXED })

  it.each(SETTINGS)('lays out the same whatever %o says, while empty', fields => {
    expect(boxes(stackOf([], fields))).toEqual(boxes(stackOf([])))
  })

  it('lays out the same whatever its gap or wrap say, with one child', () => {
    expect(boxes(stackOf([kid], { gap: 40 }))).toEqual(boxes(stackOf([kid])))
    expect(boxes(stackOf([kid], { wrap: true }))).toEqual(boxes(stackOf([kid])))
    expect(boxes(stackOf([kid], { justify: 'end' }))).not.toEqual(boxes(stackOf([kid])))
  })

  it('stretches a lone child even while it wraps: one line is one line', () => {
    const lone = child({ size: FIXED })
    const stretched = { direction: 'row', align: 'stretch' } satisfies Partial<UiStack>

    expect(boxes(stackOf([lone], { ...stretched, wrap: true }))).toEqual(
      boxes(stackOf([lone], stretched)),
    )
    expect(heightCounts(lone, stackOf([lone], { ...stretched, wrap: true }))).toBe(false)
  })

  it('leaves justify nothing to share with a lone child that grows, wrapped or not', () => {
    const grower = child({ size: FIXED, grow: 1 })

    expect(boxes(stackOf([grower], { wrap: true, justify: 'end' }))).toEqual(
      boxes(stackOf([grower], { wrap: true })),
    )
    expect(justifyCounts(stackOf([grower], { wrap: true }))).toBe(false)
  })

  it('says what to do about it, row by row', () => {
    for (const row of [
      'direction',
      'stackGap',
      'stackAlign',
      'justify',
      'wrapChildren',
    ] satisfies GuiRow[])
      expect(guiRowWaitsOn(row, stackOf([]), null), row).toEqual({ own: 'gui.needs.emptyStack' })
    expect(guiRowWaitsOn('stackGap', stackOf([kid]), null)).toEqual({ own: 'gui.needs.oneChild' })
    expect(guiRowWaitsOn('wrapChildren', stackOf([kid]), null)).toEqual({
      own: 'gui.needs.oneChild',
    })
    expect(guiRowWaitsOn('direction', stackOf([kid]), null)).toBeUndefined()
    expect(guiRowWaitsOn('stackGap', stackOf([kid, child({}, 'next')]), null)).toBeUndefined()
  })

  it('lays an empty grid out the same whatever it says, and says so', () => {
    const grid = (fields: Partial<UiGrid>) => gridOf([], fields)

    expect(boxes(grid({ columns: 1, gap: 40, align: 'stretch' }))).toEqual(boxes(grid({})))
    for (const row of ['columns', 'gridGap', 'gridAlign'] satisfies GuiRow[]) {
      expect(guiRowWaitsOn(row, grid({}), null), row).toEqual({ own: 'gui.needs.emptyGrid' })
      expect(guiRowWaitsOn(row, gridOf([kid]), null), row).toBeUndefined()
    }
  })
})

describe('an image the size of its own picture', () => {
  const PICTURE = { width: 64, height: 32 }
  const pictured: UiMeasure = element =>
    element.type === 'image' ? PICTURE : { width: 40, height: 20 }
  const image = (place: Partial<UiPlacement> = {}): UiElement => ({
    ...newUiElement('image', () => 'child'),
    image: { assetId: 'a.png', fit: 'contain', tint: '#ffffff' },
    place: at(place),
  })
  const boxOf = (parent: UiElement) =>
    layoutOf(uiScreen([parent]), { width: 1000, height: 500 }, pictured).get('child')

  it('takes exactly the picture’s size, so every fit draws it whole', () => {
    expect(boxOf(panelOf([image()]))).toMatchObject(PICTURE)
    expect(guiRowWaitsOn('fit', image(), panelOf([]))).toEqual({ own: 'gui.needs.fit' })
  })

  it.each([
    ['a size of its own', { size: { width: px(200), height: { mode: 'auto' } } }],
    ['a bound', { min: { width: 100, height: 0 } }],
    ['an aspect', { aspect: 1 }],
  ] satisfies [string, Partial<UiPlacement>][])('takes another once it has %s', (_, place) => {
    expect(boxOf(panelOf([image(place)]))).not.toMatchObject(PICTURE)
    expect(guiRowWaitsOn('fit', image(place), panelOf([]))).toBeUndefined()
  })

  it('takes another once a padding or a border sits around the picture', () => {
    const padded = { ...image(), style: { ...DEFAULT_STYLE, padding: { ...NO_EDGES, left: 9 } } }
    const bordered = {
      ...image(),
      style: { ...DEFAULT_STYLE, border: { ...DEFAULT_STYLE.border, width: 2 } },
    }

    expect(boxOf(panelOf([padded]))).not.toMatchObject(PICTURE)
    expect(guiRowWaitsOn('fit', padded, panelOf([]))).toBeUndefined()
    expect(guiRowWaitsOn('fit', bordered, panelOf([]))).toBeUndefined()
  })

  it('takes another where its parent stretches or grows it', () => {
    const stretching = stackOf([image()], { align: 'stretch' })
    const growing = stackOf([image({ grow: 1 })])

    expect(boxOf(stretching)).not.toMatchObject(PICTURE)
    expect(boxOf(growing)).not.toMatchObject(PICTURE)
    expect(guiRowWaitsOn('fit', image(), stretching)).toBeUndefined()
    expect(guiRowWaitsOn('fit', image({ grow: 1 }), growing)).toBeUndefined()
  })

  it('waits on a picture first, for its fit and its tint', () => {
    const bare = newUiElement('image', () => 'child')

    expect(guiRowWaitsOn('fit', bare, null)).toEqual({ own: 'gui.needs.picture' })
    expect(guiRowWaitsOn('tint', bare, null)).toEqual({ own: 'gui.needs.picture' })
    expect(guiRowWaitsOn('tint', image(), null)).toBeUndefined()
  })
})

describe('what each row waits on', () => {
  const action: UiInteraction = { action: 'go', focusable: false, cursor: 'default' }
  const text = newUiElement('text', () => 'a')
  const tall = child({ size: { width: px(11), height: px(22) } })

  it('names what frees it, the parent it comes from included', () => {
    expect(guiRowWaitsOn('enabled', text, null)).toEqual({ own: 'gui.needs.action' })
    expect(guiRowWaitsOn('cursor', text, null)).toEqual({ own: 'gui.needs.action' })
    expect(guiRowWaitsOn('cursor', { ...text, interaction: action }, null)).toBeUndefined()
    expect(guiRowWaitsOn('width', tall, stackOf([tall], { align: 'stretch' }))).toEqual({
      own: 'gui.needs.stretchedByStack',
    })
    expect(guiRowWaitsOn('width', tall, gridOf([tall], { align: 'stretch' }))).toEqual({
      own: 'gui.needs.stretchedByGrid',
    })
    const row = stackOf([tall], { align: 'stretch', direction: 'row' })
    expect(guiRowWaitsOn('height', tall, row)).toEqual({ own: 'gui.needs.stretchedByStack' })
    expect(guiRowWaitsOn('aspect', tall, row)).toEqual({ own: 'gui.needs.stretchedByStack' })
    expect(guiRowWaitsOn('height', child({ aspect: 2 }), null)).toEqual({ own: 'gui.needs.aspect' })
    expect(
      guiRowWaitsOn(
        'padding',
        { ...newUiElement('progress', () => 'a'), place: at({ size: FIXED }) },
        null,
      ),
    ).toEqual({ own: 'gui.needs.padding' })
    expect(
      guiRowWaitsOn(
        'radius',
        newUiElement('panel', () => 'a'),
        null,
      ),
    ).toEqual({
      own: 'gui.needs.paint',
    })
  })

  it('words a number or a choice through the shared sentences', () => {
    expect(
      guiRowWaitsOn(
        'borderColor',
        newUiElement('panel', () => 'a'),
        null,
      ),
    ).toEqual({
      turn: 'raise',
      names: [{ key: 'gui.fields.borderWidth' }],
      past: 0,
    })
    const covered = {
      ...newUiElement('progress', () => 'a'),
      style: { ...DEFAULT_STYLE, background: { kind: 'color', color: '#112233' } },
    } satisfies UiElement
    expect(guiRowWaitsOn('track', covered, null)).toEqual({
      turn: 'set',
      names: [{ key: 'gui.fields.background' }],
      to: 'gui.fills.none',
    })
  })

  it('waits on nothing where the row acts', () => {
    const free: UiElement = {
      ...newUiElement('button', () => 'a'),
      style: { ...DEFAULT_STYLE, border: { ...DEFAULT_STYLE.border, width: 1 } },
    }
    for (const row of [
      'enabled',
      'cursor',
      'width',
      'height',
      'aspect',
      'padding',
      'borderColor',
      'radius',
    ] satisfies GuiRow[])
      expect(guiRowWaitsOn(row, free, panelOf([])), row).toBeUndefined()
  })

  it('has a sentence for every reason of its own', () => {
    expect(GUI_SAID).toEqual([
      'action',
      'stretchedByStack',
      'stretchedByGrid',
      'aspect',
      'padding',
      'paint',
      'picture',
      'ownPicture',
      'whiteTint',
      'fit',
      'justify',
      'emptyStack',
      'emptyGrid',
      'oneChild',
      'bindEnabled',
    ])
  })
})

/** Two fields of the format nothing reads, so the panel draws neither: said here, and kept true. */
describe('what no running code reads', () => {
  const SOURCES: Record<string, string> = import.meta.glob(
    ['../../runtime/**/*.ts', '!../../runtime/**/*.test.ts'],
    { query: '?raw', import: 'default', eager: true },
  )

  it('leaves focusable out of the runtime', () => {
    expect(Object.keys(SOURCES).filter(path => SOURCES[path]?.includes('focusable'))).toEqual([])
  })

  it('leaves the axis of a scroll out of the runtime', () => {
    expect(
      Object.keys(SOURCES).filter(path => /\bscroll\.axis\b|\.scroll\b/.test(SOURCES[path] ?? '')),
    ).toEqual([])
  })
})
