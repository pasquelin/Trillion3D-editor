// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_PLACEMENT,
  DEFAULT_STACK,
  DEFAULT_STYLE,
  UiChildType,
  type UiClick,
  type UiElement,
  type UiFill,
  type UiPlacement,
  type UiSizing,
  type UiStack,
  type UiStyle,
} from '@shared/domain/ui'
import { newUiDocument, newUiElement } from '@shared/domain/uiDocument'
import { registerActions, runAction } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { EMBEDDED_FONTS } from '@shared/domain/font'
import { uiScreen } from '@/runtime/ui/ui-fixtures'
import { elementById } from '@/runtime/ui/uiTree'
import { emptyLevel } from '@/model/factory'
import { guiOf, holdGui, useGuis } from '@/stores/gui'
import { closeLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { GUI_ACTIONS } from './actions'
import { GuiDetails } from './GuiDetails'

/**
 * What the Details panel draws for an interface element, as the editor draws it: an option that
 * waits on another one is greyed and says what to set first, one this element's kind never reads
 * is absent, and everything that is drawn explains itself. Whether a rule tells the truth about the
 * runtime is `guiFieldRules.test.ts`'s; this is that the panel obeys it.
 */

const PATH = 'GUI/Test.ui.json'
const ID = 'picked'

const px = (value: number): UiSizing => ({ mode: 'fixed', length: { unit: 'px', value } })

const place = (fields: Partial<UiPlacement>): UiPlacement => ({ ...DEFAULT_PLACEMENT, ...fields })

const style = (fields: Partial<UiStyle>): UiStyle => ({ ...DEFAULT_STYLE, ...fields })

const WIDE = { width: px(80), height: px(30) }

const inStack = (kid: UiElement, fields: Partial<UiStack> = {}): UiElement => ({
  ...newUiElement('stack', () => 'parent'),
  stack: { ...DEFAULT_STACK, ...fields },
  children: [kid],
})

function show(element: UiElement, wrap: (kid: UiElement) => UiElement = kid => kid) {
  holdGui(
    PATH,
    {
      document: { ...newUiDocument(() => 'root'), root: uiScreen([wrap(element)]) },
      selectedIds: [element.id],
    },
    null,
    {},
  )
  return render(<GuiDetails documentId={PATH} />)
}

const typed = (type: UiElement['type']) => newUiElement(type, () => ID)

const field = (handle: string) => document.querySelector(`[data-sc="field:${handle}"]`)

const has = (handle: string) => field(handle) !== null

/** Drawn, refusing a change. A slider wears it on what holds its handle (`SliderField`). */
const greyed = (handle: string) => Boolean(field(handle)?.closest('[aria-disabled="true"]'))

/** Drawn and taking a change. */
const open = (handle: string) => has(handle) && !greyed(handle)

/** The sentence the control itself wears. */
const tipOf = (handle: string) => field(handle)?.getAttribute('data-tooltip-content') ?? ''

/** The sentence the name of the control's row wears. */
function rowTipOf(handle: string): string {
  const name = ':scope > [class*="self-stretch"]'
  let at = field(handle)?.parentElement
  while (at && !at.querySelector(name)) at = at.parentElement
  return at?.querySelector(name)?.getAttribute('data-tooltip-content') ?? ''
}

const section = (handle: string) => document.querySelector(`[data-sc="section:${handle}"]`)

/** Unfolds every folded section, so its rows are drawn. */
function unfoldAll() {
  for (const fold of screen
    .queryAllByRole('button')
    .filter(one => one.getAttribute('aria-expanded') === 'false'))
    fireEvent.click(fold)
}

const held = (): UiElement | null => elementById(guiOf(useGuis.getState(), PATH).document.root, ID)

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

beforeAll(() => registerActions(GUI_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useGuis.setState({ entries: {} })
})

describe('where an element is placed', () => {
  it('offers anchor, pivot and offset under a parent that places freely, no share', () => {
    show(typed('text'))

    expect(has('gui.anchor')).toBe(true)
    expect(has('gui.pivot')).toBe(true)
    expect(has('gui.offset.x')).toBe(true)
    expect(has('gui.grow')).toBe(false)
  })

  it('offers a share instead under a stack, and says why the others went', () => {
    const { container } = show(typed('text'), inStack)

    expect(has('gui.anchor')).toBe(false)
    expect(has('gui.pivot')).toBe(false)
    expect(has('gui.offset.x')).toBe(false)
    expect(has('gui.grow')).toBe(true)
    expect(container.textContent).toContain('La pile parente place cet élément')
  })

  it('offers neither under a grid, and says why', () => {
    const { container } = show(typed('text'), kid => ({
      ...newUiElement('grid', () => 'parent'),
      children: [kid],
    }))

    expect(has('gui.anchor')).toBe(false)
    expect(has('gui.grow')).toBe(false)
    expect(container.textContent).toContain('La grille parente place cet élément')
  })

  it('says nothing of the sort under a parent that places freely', () => {
    const { container } = show(typed('text'))

    expect(container.textContent).not.toContain('place cet élément')
  })
})

describe('how large an element is', () => {
  const sized = (fields: Partial<UiPlacement> = {}) => ({
    ...typed('spacer'),
    place: place({ size: WIDE, ...fields }),
  })

  it('offers both axes by default', () => {
    show(sized())

    expect(open('gui.width')).toBe(true)
    expect(open('gui.height')).toBe(true)
  })

  it('greys the width a stretching column sets, length included, and points at the column', () => {
    show(sized(), kid => inStack(kid, { align: 'stretch' }))

    expect(greyed('gui.width')).toBe(true)
    expect(greyed('gui.width.value')).toBe(true)
    expect(tipOf('gui.width')).toContain('La pile parente l’étire')
    expect(open('gui.height')).toBe(true)
  })

  it('greys the width a stretching grid sets', () => {
    show(sized(), kid => ({
      ...newUiElement('grid', () => 'parent'),
      grid: { columns: 2, gap: 0, align: 'stretch' },
      children: [kid],
    }))

    expect(greyed('gui.width')).toBe(true)
    expect(tipOf('gui.width')).toContain('La grille parente')
  })

  it('greys the height a stretching row sets, and the aspect with it', () => {
    show(sized(), kid => inStack(kid, { align: 'stretch', direction: 'row' }))
    unfoldAll()

    expect(open('gui.width')).toBe(true)
    expect(greyed('gui.height')).toBe(true)
    expect(greyed('gui.aspect')).toBe(true)
    expect(tipOf('gui.aspect')).toContain('La pile parente l’étire')
  })

  it('greys the height an aspect derives, and says where the aspect is', () => {
    show(sized({ aspect: 2 }))

    expect(open('gui.width')).toBe(true)
    expect(greyed('gui.height')).toBe(true)
    expect(tipOf('gui.height')).toContain('« Proportions » à 0')
  })

  it('refuses a change to a greyed sizing', async () => {
    show(sized({ aspect: 2 }))

    fireEvent.change(field('gui.height') ?? document.body, { target: { value: 'auto' } })
    await settle()

    expect(held()?.place.size.height).toEqual(px(30))
  })

  it('draws the length of a fixed size under the name of its axis and unit', () => {
    show(sized())
    const label = field('gui.width.value')?.closest('label, div')?.parentElement?.textContent

    expect(label).toContain('Largeur (px)')
  })

  it('switches a sizing and writes the file’s own shape', async () => {
    show(typed('text'))

    fireEvent.change(field('gui.width') ?? document.body, { target: { value: 'percent' } })
    await settle()

    expect(held()?.place.size.width).toEqual({
      mode: 'fixed',
      length: { unit: 'percent', value: 100 },
    })
  })
})

describe('the limits of a size', () => {
  it('grey the axis a stretching parent sets, and leave the other', () => {
    show(typed('spacer'), kid => inStack(kid, { align: 'stretch' }))
    unfoldAll()

    expect(greyed('gui.min.width')).toBe(true)
    expect(greyed('gui.max.width')).toBe(true)
    expect(tipOf('gui.min.width')).toContain('La pile parente l’étire')
    expect(open('gui.min.height')).toBe(true)
    expect(open('gui.max.height')).toBe(true)
  })

  it('fold away, and open on request', () => {
    show(typed('text'))

    expect(has('gui.min.width')).toBe(false)
    expect(has('gui.max.width')).toBe(false)
    expect(has('gui.aspect')).toBe(false)

    unfoldAll()

    expect(has('gui.min.width')).toBe(true)
    expect(has('gui.max.width')).toBe(true)
    expect(has('gui.aspect')).toBe(true)
  })
})

describe('the padding', () => {
  it('greys on a fixed bar, saying how its size can follow its content', () => {
    show({ ...typed('progress'), place: place({ size: WIDE }) })

    expect(greyed('gui.padding.top')).toBe(true)
    expect(tipOf('gui.padding.top')).toContain('Selon son contenu')
  })

  it('takes a change on a bar sized by its content, a text and a panel', () => {
    for (const type of ['progress', 'text', 'panel'] satisfies UiElement['type'][]) {
      const { unmount } = show(typed(type))
      expect(open('gui.padding.top'), type).toBe(true)
      unmount()
    }
  })
})

describe('the look of an element', () => {
  it('greys the border’s colour until the border has a width', () => {
    const { unmount } = show(typed('panel'))
    expect(greyed('gui.borderColor')).toBe(true)
    expect(tipOf('gui.borderColor')).toContain('« Bordure (px) » au-dessus de 0')
    unmount()

    show({
      ...typed('panel'),
      style: style({ border: { ...DEFAULT_STYLE.border, width: 1 } }),
    })
    expect(open('gui.borderColor')).toBe(true)
  })

  it('greys the radius until something is painted to round', () => {
    const { unmount } = show(typed('panel'))
    expect(greyed('gui.radius')).toBe(true)
    expect(tipOf('gui.radius')).toContain('« Fond »')
    unmount()

    show({ ...typed('panel'), style: style({ background: { kind: 'color', color: '#112233' } }) })
    expect(open('gui.radius')).toBe(true)
  })

  it('greys the fit of a background until it has a picture', () => {
    const fill = (assetId: string): UiStyle['background'] => ({
      kind: 'image',
      assetId,
      fit: 'cover',
    })
    const { unmount } = show({ ...typed('panel'), style: style({ background: fill('') }) })
    expect(has('gui.backgroundImage')).toBe(true)
    expect(greyed('gui.backgroundFit')).toBe(true)
    expect(tipOf('gui.backgroundFit')).toContain('Choisissez d’abord une image')
    unmount()

    show({ ...typed('panel'), style: style({ background: fill('Images/a.png') }) })
    expect(open('gui.backgroundFit')).toBe(true)
  })

  it('leaves out what belongs to another kind of background', () => {
    show(typed('panel'))

    expect(has('gui.backgroundColor')).toBe(false)
    expect(has('gui.backgroundFit')).toBe(false)
  })

  it('greys a bar’s empty part while a background covers it', () => {
    const { unmount } = show(typed('progress'))
    expect(open('gui.track')).toBe(true)
    unmount()

    show({
      ...typed('progress'),
      style: style({ background: { kind: 'color', color: '#112233' } }),
    })
    expect(greyed('gui.track')).toBe(true)
    expect(tipOf('gui.track')).toContain('« Fond » sur « Aucun »')
  })

  it('greys an image’s fit and tint until it has a picture', () => {
    const image = typed('image')
    const { unmount } = show(image)
    expect(greyed('gui.fit')).toBe(true)
    expect(greyed('gui.tint')).toBe(true)
    unmount()

    if (image.type !== 'image') throw new Error('an image was asked for')
    show({
      ...image,
      image: { ...image.image, assetId: 'Images/a.png' },
      place: place({ size: WIDE }),
    })
    expect(open('gui.fit')).toBe(true)
    expect(open('gui.tint')).toBe(true)
  })

  it('greys what an image’s own picture and tint cover on its background', () => {
    const image = newUiElement('image', () => ID)
    const fill = { kind: 'image', assetId: 'Images/b.png', fit: 'cover' } satisfies UiFill
    const { unmount } = show({
      ...image,
      image: { ...image.image, assetId: 'Images/a.png' },
      style: style({ background: fill }),
    })
    expect(greyed('gui.backgroundFit')).toBe(true)
    expect(tipOf('gui.backgroundFit')).toContain('section Image')
    unmount()

    show({
      ...image,
      image: { ...image.image, assetId: 'Images/a.png', tint: '#112233' },
      style: style({ background: { kind: 'color', color: '#445566' } }),
    })
    expect(greyed('gui.backgroundColor')).toBe(true)
    expect(tipOf('gui.backgroundColor')).toContain('« Teinte »')
  })

  it('greys the opacity of what draws nothing, until it has some paint', () => {
    const { unmount } = show(typed('spacer'))
    expect(greyed('gui.opacity')).toBe(true)
    unmount()

    show({ ...typed('spacer'), style: style({ background: { kind: 'color', color: '#112233' } }) })
    expect(open('gui.opacity')).toBe(true)
  })

  it('greys an image’s fit while its box is the picture’s own size', () => {
    const image = typed('image')
    if (image.type !== 'image') throw new Error('an image was asked for')
    show({ ...image, image: { ...image.image, assetId: 'Images/a.png' } })

    expect(greyed('gui.fit')).toBe(true)
    expect(tipOf('gui.fit')).toContain('La boîte a la taille de l’image')
    expect(open('gui.tint')).toBe(true)
  })
})

describe('what answers the player', () => {
  const acting = {
    action: 'go',
    focusable: false,
    cursor: 'pointer',
  } satisfies UiElement['interaction']

  it('greys enabled and the cursor on a text that does nothing, pointing at its action', () => {
    show(typed('text'))

    expect(greyed('gui.enabled')).toBe(true)
    expect(greyed('gui.cursor')).toBe(true)
    expect(tipOf('gui.cursor')).toContain('« Action »')
  })

  it('frees both once that text has an action word', () => {
    show({ ...typed('text'), interaction: acting })

    expect(open('gui.enabled')).toBe(true)
    expect(open('gui.cursor')).toBe(true)
  })

  it('frees both on a control', () => {
    show(typed('button'))

    expect(open('gui.enabled')).toBe(true)
    expect(open('gui.cursor')).toBe(true)
  })

  it('frees enabled on a container, for what it holds, and greys its cursor', () => {
    show(typed('panel'))

    expect(open('gui.enabled')).toBe(true)
    expect(greyed('gui.cursor')).toBe(true)
  })

  it('refuses a click on a greyed switch', async () => {
    show(typed('text'))

    fireEvent.click(field('gui.enabled') ?? document.body)
    await settle()

    expect(held()?.enabled).toBe(true)
  })

  it('never offers what nothing reads: focusable, a scroll’s axis', () => {
    for (const type of UiChildType.options) {
      const { unmount } = show(typed(type))
      expect(has('gui.focusable'), type).toBe(false)
      expect(has('gui.axis'), type).toBe(false)
      unmount()
    }
  })

  it('draws no empty section for a scroll', () => {
    show(typed('scroll'))

    expect(section('gui.type.scroll')).toBeNull()
  })
})

describe('a stack', () => {
  const stack = (fields: Partial<UiStack>, ...kids: UiElement[]): UiElement => ({
    ...newUiElement('stack', () => ID),
    stack: { ...DEFAULT_STACK, ...fields },
    children: kids,
  })
  const plain = newUiElement('spacer', () => 'kid')
  const other = newUiElement('spacer', () => 'other')
  const ARRANGING = ['gui.direction', 'gui.gap', 'gui.align', 'gui.justify', 'gui.stackWrap']

  it('greys how it arranges while it holds nothing, saying how to fill it', () => {
    show(stack({}))

    for (const handle of ARRANGING) expect(greyed(handle), handle).toBe(true)
    expect(tipOf('gui.direction')).toContain('La pile est vide')
  })

  it('greys the gap and the wrap while it holds one child', () => {
    show(stack({}, plain))

    expect(greyed('gui.gap')).toBe(true)
    expect(greyed('gui.stackWrap')).toBe(true)
    expect(tipOf('gui.gap')).toContain('un deuxième')
    expect(open('gui.direction')).toBe(true)
    expect(open('gui.align')).toBe(true)
  })

  it('frees everything with two children', () => {
    show(stack({}, plain, other))

    for (const handle of ARRANGING) expect(open(handle), handle).toBe(true)
  })

  it('greys justify once a child claims the room', () => {
    show(stack({}, { ...plain, place: place({ grow: 1 }) }, other))

    expect(greyed('gui.justify')).toBe(true)
    expect(tipOf('gui.justify')).toContain('« Part de l’espace »')
  })

  it('frees justify while it wraps several children', () => {
    show(stack({ wrap: true }, { ...plain, place: place({ grow: 1 }) }, other))

    expect(open('gui.justify')).toBe(true)
  })
})

describe('a grid', () => {
  it('greys how it arranges while it holds nothing', () => {
    show(typed('grid'))

    for (const handle of ['gui.columns', 'gui.gap', 'gui.align'])
      expect(greyed(handle), handle).toBe(true)
    expect(tipOf('gui.columns')).toContain('La grille est vide')
  })

  it('frees it once it holds something', () => {
    show({ ...newUiElement('grid', () => ID), children: [newUiElement('spacer', () => 'kid')] })

    for (const handle of ['gui.columns', 'gui.gap', 'gui.align'])
      expect(open(handle), handle).toBe(true)
  })
})

describe('a value between two ends', () => {
  const bar = typed('progress')

  it('is a slider while the ends make a range', () => {
    show(bar)

    expect(field('gui.value')?.getAttribute('role')).toBe('slider')
  })

  it('is a number, greyed with the bar’s fill, while they do not', () => {
    if (bar.type !== 'progress') throw new Error('a progress bar was asked for')
    show({ ...bar, progress: { ...bar.progress, min: 5, max: 5 } })

    expect(field('gui.value')?.getAttribute('role')).not.toBe('slider')
    expect(greyed('gui.value')).toBe(true)
    expect(tipOf('gui.value')).toContain('« Maximum » au-dessus de 5')
    expect(greyed('gui.fill')).toBe(true)
    expect(open('gui.rangeMax')).toBe(true)
    expect(open('gui.track')).toBe(true)
  })

  it('greys a slider’s value and step the same way', () => {
    const slider = newUiElement('slider', () => ID)
    show({ ...slider, slider: { ...slider.slider, min: 3, max: 1 } })

    expect(greyed('gui.value')).toBe(true)
    expect(greyed('gui.step')).toBe(true)
    expect(open('gui.rangeMin')).toBe(true)
  })

  it('is a slider for a weight, held to what a face can be', async () => {
    show(typed('text'))

    const weight = field('gui.weight')
    expect(weight?.getAttribute('role')).toBe('slider')
    expect(weight?.getAttribute('aria-valuemin')).toBe('100')
    expect(weight?.getAttribute('aria-valuemax')).toBe('900')
    // One notch a key: a face's weight goes by hundreds.
    const before = Number(weight?.getAttribute('aria-valuenow'))
    if (!weight) throw new Error('no weight')
    fireEvent.keyDown(weight, { key: 'ArrowRight' })
    fireEvent.keyUp(weight, { key: 'ArrowRight' })
    await settle()
    expect(Number(field('gui.weight')?.getAttribute('aria-valuenow'))).toBe(before + 100)
  })
})

describe('a binding', () => {
  const options = () => [...(field('gui.bindProperty')?.querySelectorAll('option') ?? [])]
  const offered = () => options().map(one => one.value)
  const waiting = () =>
    options()
      .filter(one => one.disabled)
      .map(one => one.value)

  it('offers a container what it answers, and starts on one of those', () => {
    show(typed('panel'))
    unfoldAll()

    expect(offered()).toEqual(['visible', 'enabled'])
    expect(waiting()).toEqual([])
    expect(field('gui.bindProperty')).toHaveProperty('value', 'visible')
  })

  it('offers a control all three', () => {
    show(typed('slider'))
    unfoldAll()

    expect(offered()).toEqual(['value', 'visible', 'enabled'])
    expect(waiting()).toEqual([])
  })

  it('greys enabled for what has no action yet, and says so on the row', () => {
    show(typed('image'))
    unfoldAll()

    expect(offered()).toEqual(['visible', 'enabled'])
    expect(waiting()).toEqual(['enabled'])
    expect(rowTipOf('gui.bindProperty')).toContain('« Action »')
  })
})

describe('what a button does on click', () => {
  const button = (onClick?: UiClick): UiElement => ({
    ...typed('button'),
    ...(onClick && { onClick }),
  })
  const clickOf = () => {
    const now = held()
    return now?.type === 'button' ? now.onClick : undefined
  }
  const choose = async (handle: string, value: string) => {
    fireEvent.change(field(handle) ?? document.body, { target: { value } })
    await settle()
  }

  it('offers nothing more than its action until a choice is made, and only on a button', () => {
    show(typed('text'))
    expect(has('gui.onClick')).toBe(false)

    show(button())
    expect(field('gui.onClick')).toHaveValue('nothing')
    expect(has('gui.onClick.scene')).toBe(false)
    expect(has('gui.onClick.sequence')).toBe(false)
  })

  // A game the animation is switched off for plays no sequence: the choice goes, the click stays.
  it('offers no sequence to play while the animation is off, the one held kept', () => {
    const intro: UiClick = { kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json' }
    useProjectStore.setState({ project: projectOfModules({ animation: false }) })
    try {
      show(button(intro))
      const choice = field('gui.onClick')
      const offered = choice instanceof HTMLSelectElement ? [...choice.options] : []

      expect(offered.map(option => option.value)).not.toContain('playSequence')
      expect(choice).toHaveValue('nothing')
      expect(has('gui.onClick.sequence')).toBe(false)
      expect(clickOf()).toEqual(intro)
    } finally {
      useProjectStore.setState({ project: null })
    }
  })

  it('plays a sequence, its settings waiting on one until it is chosen', async () => {
    show(button())
    await choose('gui.onClick', 'playSequence')

    expect(clickOf()).toEqual({ kind: 'playSequence' })
    expect(field('gui.onClick.sequence')).toHaveTextContent('Aucune')
    expect(greyed('gui.onClick.playback.loop')).toBe(true)
    expect(tipOf('gui.onClick.playback.loop')).toContain('Choisissez d’abord une séquence')
  })

  it('writes each setting into the click, keeping the sequence, and what follows its end', async () => {
    show(button({ kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json' }))
    unfoldAll()
    fireEvent.click(field('gui.onClick.playback.loop') ?? document.body)
    await settle()
    expect(clickOf()).toEqual({
      kind: 'playSequence',
      sequence: 'Cinematics/Intro.seq.json',
      loop: true,
    })

    await choose('gui.onClick.then', 'openScene')
    expect(clickOf()).toMatchObject({ loop: true, atEnd: 'openScene' })
    expect(has('gui.onClick.endScene')).toBe(true)
  })

  // The key wrote back the click as it stood when the capture was armed: Loop went off again.
  it('keeps a setting changed while its skip key is being captured', async () => {
    show(button({ kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json' }))
    unfoldAll()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('game.inputMap.capture') }))
    fireEvent.click(field('gui.onClick.playback.loop') ?? document.body)
    await settle()
    fireEvent.keyDown(window, { code: 'Space' })
    await settle()

    expect(clickOf()).toEqual({
      kind: 'playSequence',
      sequence: 'Cinematics/Intro.seq.json',
      loop: true,
      skipKey: 'Space',
    })
  })

  // Each step of the drag was its own write of the interface.
  it('writes the play rate dragged once, as the drag ends: one undo step', async () => {
    show(button({ kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json' }))
    unfoldAll()
    const rate = field('gui.onClick.playback.playRate') ?? document.body
    const steps = () => useGuis.getState().entries[PATH]?.history.past.length ?? 0
    const before = steps()
    let writes = 0
    const stop = useGuis.subscribe((now, then) => {
      if (now.entries[PATH]?.state !== then.entries[PATH]?.state) writes++
    })
    fireEvent.pointerDown(rate, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 110 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 140 })
    await settle()
    expect(writes).toBe(0)
    fireEvent.pointerUp(rate, { pointerId: 1, button: 0, clientX: 140 })
    await settle()
    stop()

    expect(writes).toBe(1)
    expect(clickOf()).toMatchObject({ playRate: expect.any(Number) })
    expect(steps()).toBe(before + 1)
  })

  it('keeps both of two settings changed before the panel draws again', async () => {
    show(button({ kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json' }))
    unfoldAll()
    fireEvent.click(field('gui.onClick.playback.loop') ?? document.body)
    fireEvent.click(field('gui.onClick.playback.pauseAtEnd') ?? document.body)
    await settle()

    expect(clickOf()).toMatchObject({ loop: true, pauseAtEnd: true })
  })

  it('opens a scene in place of a sequence, its settings gone, and does nothing again', async () => {
    show(button({ kind: 'playSequence', sequence: 'Cinematics/Intro.seq.json', loop: true }))
    await choose('gui.onClick', 'openScene')

    expect(clickOf()).toEqual({ kind: 'openScene' })
    expect(field('gui.onClick.scene')).toHaveTextContent('Aucune')
    expect(has('gui.onClick.sequence')).toBe(false)

    await choose('gui.onClick', 'nothing')
    expect(clickOf()).toBeUndefined()
  })

  it('closes its interface once its click has run where asked, kept as the click changes', async () => {
    show(button())
    expect(has('gui.onClick.closeInterface')).toBe(false)

    show(button({ kind: 'openScene' }))
    fireEvent.click(field('gui.onClick.closeInterface') ?? document.body)
    await settle()
    expect(clickOf()).toEqual({ kind: 'openScene', closeInterface: true })

    await choose('gui.onClick', 'playSequence')
    expect(clickOf()).toEqual({ kind: 'playSequence', closeInterface: true })
    fireEvent.click(field('gui.onClick.closeInterface') ?? document.body)
    await settle()
    expect(clickOf()).toEqual({ kind: 'playSequence' })
  })

  it('is one an agent writes whole through gui.updateElement, refused misspelt or off a button', async () => {
    show(button())
    const update = (patch: Record<string, unknown>, id = ID) =>
      runAction('gui.updateElement', { path: PATH, id, patch }, 'mcp')

    const travel = { scene: 'Scenes/House.scene.json', start: 'Door' }
    expect((await update({ onClick: { kind: 'openScene', travel } })).ok).toBe(true)
    expect(clickOf()).toEqual({ kind: 'openScene', travel })

    const misspelt = await update({ onClick: { kind: 'playSequence', sequnce: 'Intro' } })
    expect(misspelt.ok).toBe(false)
    expect(!misspelt.ok && misspelt.error).toContain('sequnce')
    expect(clickOf()).toEqual({ kind: 'openScene', travel })

    show(typed('text'))
    const text = await update({ onClick: { kind: 'openScene' } })
    expect(!text.ok && text.error).toContain('only a button')
  })
})

describe('every row', () => {
  const FONTS = new Set(EMBEDDED_FONTS.map(font => font.family))

  /** Every option of every type, so a row a type draws on its own cannot slip through. */
  function eachType(check: (type: UiElement['type']) => void) {
    for (const type of UiChildType.options) {
      const { unmount } = show({
        ...typed(type),
        interaction: { action: 'go', focusable: false, cursor: 'pointer' },
        style: style({
          background: { kind: 'color', color: '#112233' },
          border: { ...DEFAULT_STYLE.border, width: 1 },
        }),
      })
      unfoldAll()
      check(type)
      unmount()
    }
  }

  it('offers translated words, whatever the type', () => {
    eachType(type => {
      for (const option of document.querySelectorAll('option')) {
        if (FONTS.has(option.value) || option.value === '') continue
        expect(option.textContent, `${type}: ${option.value}`).not.toBe(option.value)
      }
    })
  })

  it('explains itself on its name, whatever the type', () => {
    eachType(type => {
      const nameless = [...document.querySelectorAll('[class*="self-stretch"]')]
        .filter(name => !name.hasAttribute('data-tooltip-content'))
        .map(name => name.textContent)
      expect(nameless, type).toEqual([])
    })
  })

  it('leaves out what a scene decides while none is open: no row opens one', async () => {
    closeLevel()
    holdGui(PATH, { document: newUiDocument(() => 'root'), selectedIds: [] }, null, {})
    const { unmount } = render(<GuiDetails documentId={PATH} />)
    await settle()
    expect(has('gui.shownInLevel')).toBe(false)
    unmount()

    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    render(<GuiDetails documentId={PATH} />)
    await settle()
    expect(has('gui.shownInLevel')).toBe(true)
    closeLevel()
  })

  it('explains the document’s own rows too', async () => {
    holdGui(PATH, { document: newUiDocument(() => 'root'), selectedIds: [] }, null, {})
    render(<GuiDetails documentId={PATH} />)
    await settle()

    const nameless = [...document.querySelectorAll('[class*="self-stretch"]')]
      .filter(name => !name.hasAttribute('data-tooltip-content'))
      .map(name => name.textContent)
    expect(nameless).toEqual([])
    expect(has('gui.resolution')).toBe(true)
    expect(has('gui.design.width')).toBe(true)
  })

  it('tells what the choice in hand does', () => {
    show({
      ...typed('text'),
      place: place({ size: { width: { mode: 'stretch' }, height: px(9) } }),
    })
    expect(rowTipOf('gui.width')).toContain('Remplir le parent')
  })
})
