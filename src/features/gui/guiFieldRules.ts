import { holdsChildren, type UiElement } from '@shared/domain/ui'
import type { Need } from '@/features/details/fieldNeeds'
import { answers, ownValue, UI_BINDABLE } from '@/runtime/ui/guiLayer'
import { shareOf } from '@/runtime/ui/uiLayout'
import { childrenOf } from '@/runtime/ui/uiTree'

/**
 * Which options of an interface element act on it as it stands, and what to do when one does not.
 * A row that waits on something the person can set is greyed and says what (`guiRowWaitsOn`). What
 * an element's kind, or its parent's, never reads is left out: no row turns one kind into another.
 * Each rule names what reads the option, and `guiFieldRules.test.ts` runs that code to hold it.
 *
 * Nothing here depends on `visible` or `enabled`, on the element or above it: a script or a binding
 * turns those back on while the game runs (`guiLayer.ts`, `setVisible`, `setEnabled`, `flag`), so an
 * option under them still has its effect to come.
 */

type Parent = UiElement | null

type Stack = Extract<UiElement, { type: 'stack' }>

/** The rows that can wait on something. Each one's condition lives in `guiRowWaitsOn`. */
export type GuiRow =
  | 'enabled'
  | 'cursor'
  | 'width'
  | 'height'
  | 'limitWidth'
  | 'limitHeight'
  | 'aspect'
  | 'padding'
  | 'opacity'
  | 'borderColor'
  | 'radius'
  | 'backgroundColor'
  | 'backgroundFit'
  | 'fit'
  | 'tint'
  | 'value'
  | 'step'
  | 'fill'
  | 'track'
  | 'direction'
  | 'stackGap'
  | 'stackAlign'
  | 'justify'
  | 'wrapChildren'
  | 'columns'
  | 'gridGap'
  | 'gridAlign'

/** A reason only this panel has, worded at `gui.needs.<id>`. */
type GuiSaid =
  | 'action'
  | 'stretchedByStack'
  | 'stretchedByGrid'
  | 'aspect'
  | 'padding'
  | 'paint'
  | 'picture'
  | 'ownPicture'
  | 'whiteTint'
  | 'fit'
  | 'justify'
  | 'emptyStack'
  | 'emptyGrid'
  | 'oneChild'
  | 'bindEnabled'

export const GUI_SAID: readonly GuiSaid[] = [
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
]

/** What a row waits on: a sentence of the shared table, or one of this panel's own. */
export type GuiWait = Need

const saying = (said: GuiSaid): GuiWait => ({ own: `gui.needs.${said}` })

/** Anchor, pivot and offset: `freely` alone reads them, and a stack or grid never calls it. */
export const hangsFreely = (parent: Parent): boolean =>
  parent?.type !== 'stack' && parent?.type !== 'grid'

/** `shareOf` is only asked along a stack. */
export const takesStackShare = (parent: Parent): boolean => parent?.type === 'stack'

/**
 * One line takes the whole room across a stack, and `laid` hands it to a child that stretches.
 * Wrapped lines take what each child holds, so a stack that wraps several children still reads
 * their size. One child is one line, wrapping or not (`wrapped`).
 */
const stretchesAcross = (parent: Parent, direction: Stack['stack']['direction']): boolean =>
  parent?.type === 'stack' &&
  parent.stack.direction === direction &&
  parent.stack.align === 'stretch' &&
  (!parent.stack.wrap || parent.children.length < 2)

/**
 * A column or a grid that stretches sets the width itself (`laid`, `alignedIn`), unless an aspect
 * makes this width the source of the height (`heldTo`).
 */
export function widthCounts(element: UiElement, parent: Parent): boolean {
  if (element.place.aspect > 0) return true
  const stretchedGrid = parent?.type === 'grid' && parent.grid.align === 'stretch'
  return !stretchedGrid && !stretchesAcross(parent, 'column')
}

/**
 * A row that stretches sets the height itself (`laid`), and an aspect derives it from the width
 * (`heldTo`). One height does still count under an aspect: `stretch` along a column claims a share
 * of the room, which takes it from the siblings and from `justify`.
 */
export function heightCounts(element: UiElement, parent: Parent): boolean {
  if (stretchesAcross(parent, 'row')) return false
  if (element.place.aspect === 0) return true
  return (
    parent?.type === 'stack' &&
    parent.stack.direction === 'column' &&
    element.place.size.height.mode === 'stretch'
  )
}

/** The height it would set is the one a row that stretches overwrites (`laid`). */
export const aspectCounts = (parent: Parent): boolean => !stretchesAcross(parent, 'row')

/** The types whose drawing the padding never moves: no inner part, or one posed absolutely. */
const PADS_NOTHING = new Set<UiElement['type']>([
  'spacer',
  'image',
  'progress',
  'slider',
  'checkbox',
])

/** A container that holds nothing has nothing to move either (`place` stops at no children). */
const emptyFrame = (element: UiElement): boolean =>
  element.type !== 'button' && holdsChildren(element.type) && childrenOf(element).length === 0

/** On those, only `autoSize` reads it, and only for an axis sized by its content. */
export function paddingCounts(element: UiElement): boolean {
  if (!PADS_NOTHING.has(element.type) && !emptyFrame(element)) return true
  const { width, height } = element.place.size
  return width.mode === 'auto' || height.mode === 'auto'
}

/**
 * Opacity is written on what is drawn. A text, a field, a box or a bar always has something to draw
 * or gets it while the game runs; a spacer, a bare image and an empty frame have only their paint.
 */
export function opacityCounts(element: UiElement): boolean {
  if (element.type !== 'spacer' && element.type !== 'image' && !emptyFrame(element)) return true
  return radiusCounts(element)
}

/** `shareOf` answers empty for ends that do not make a range, and no script moves those ends. */
const rangeWaitsOn = (bounds: { min: number; max: number }): GuiWait | undefined =>
  bounds.max > bounds.min
    ? undefined
    : { turn: 'raise', names: [{ key: 'gui.fields.max' }], past: bounds.min }

/** `enabledAt` is asked of what answers a gesture, walking up: it has to answer or to hold. */
export const enabledCounts = (element: UiElement): boolean =>
  holdsChildren(element.type) || answers(element)

/** `onPointerMove` wears the cursor of the actor under the pointer, and of nothing else. */
export const cursorCounts = (element: UiElement): boolean => answers(element)

/** `styleCss` writes no colour for a border of no width. */
export const borderColorCounts = (element: UiElement): boolean => element.style.border.width > 0

/** `cssOf` paints the track only under a style that paints no background of its own. */
export const trackCounts = (element: UiElement): boolean => element.style.background.kind === 'none'

/** `pictureCss` answers nothing for an empty id, so its fit and its tint go unread. */
export const pictureChosen = (assetId: string): boolean => assetId !== ''

/** A `border-radius` rounds what the box paints of its own, and nothing else: nothing clips. */
export function radiusCounts(element: UiElement): boolean {
  const { background, border } = element.style
  if (border.width > 0 || background.kind === 'color') return true
  if (background.kind === 'image' && pictureChosen(background.assetId)) return true
  if (element.type === 'image') return pictureChosen(element.image.assetId)
  // A bar's track and a slider's hairline, drawn when the style paints nothing.
  return element.type === 'progress' || element.type === 'slider'
}

/**
 * `grownAlong` leaves `justify` no slack once a child of the line claims a share. Several lines
 * each have their own, and only one of them need be free for `justify` to act; a lone child is
 * one line, wrapping or not.
 */
export function justifyCounts(element: Stack): boolean {
  if (element.stack.wrap && element.children.length > 1) return true
  const across = element.stack.direction === 'row'
  return !element.children.some(child => shareOf(child, across) > 0)
}

/**
 * An image sized by its content takes its picture's pixels (`canvasUiMeasure`), so every fit draws
 * the picture whole. Anything that moves the box off those pixels gives the fit something to do: a
 * bound, an aspect, a padding or a border, a share of a stack, a stack or grid that stretches it.
 */
function boxIsThePicture(element: UiElement, parent: Parent): boolean {
  const { size, min, max, aspect, grow } = element.place
  const { padding, border } = element.style
  const sized = size.width.mode === 'auto' && size.height.mode === 'auto'
  const bounded = min.width > 0 || min.height > 0 || max.width > 0 || max.height > 0
  const framed =
    border.width > 0 ||
    padding.top !== 0 ||
    padding.right !== 0 ||
    padding.bottom !== 0 ||
    padding.left !== 0
  const pushed =
    (parent?.type === 'stack' && (grow > 0 || parent.stack.align === 'stretch')) ||
    (parent?.type === 'grid' && parent.grid.align === 'stretch')
  return sized && !bounded && aspect === 0 && !framed && !pushed
}

const ACTION: GuiWait = saying('action')

const PICTURE: GuiWait = saying('picture')

/** Who sets this size in the element's place: a row reached by selecting that parent. */
const stretchedBy = (parent: Parent): GuiWait =>
  parent?.type === 'grid' ? saying('stretchedByGrid') : saying('stretchedByStack')

/** How a stack arranges nothing (`place` stops at no children) or a lone child (`wrapped`). */
function stackRowWaitsOn(row: GuiRow, element: UiElement): GuiWait | undefined {
  if (element.type !== 'stack') return undefined
  if (element.children.length === 0) return saying('emptyStack')
  if ((row === 'stackGap' || row === 'wrapChildren') && element.children.length === 1)
    return saying('oneChild')
  return row === 'justify' && !justifyCounts(element) ? saying('justify') : undefined
}

function imageRowWaitsOn(row: GuiRow, element: UiElement, parent: Parent): GuiWait | undefined {
  if (element.type !== 'image') return undefined
  if (!pictureChosen(element.image.assetId)) return PICTURE
  return row === 'fit' && boxIsThePicture(element, parent) ? saying('fit') : undefined
}

/** `pictureCss` writes an image's own picture and tint after the style's, which they overwrite. */
function backgroundRowWaitsOn(row: GuiRow, element: UiElement): GuiWait | undefined {
  const { background } = element.style
  const own =
    element.type === 'image' && pictureChosen(element.image.assetId) ? element.image : null
  if (row === 'backgroundColor')
    return own && own.tint.toLowerCase() !== '#ffffff' ? saying('whiteTint') : undefined
  if (background.kind === 'image' && !pictureChosen(background.assetId)) return PICTURE
  return own ? saying('ownPicture') : undefined
}

function valueRowWaitsOn(row: GuiRow, element: UiElement): GuiWait | undefined {
  if (element.type === 'progress') return rangeWaitsOn(element.progress)
  return element.type === 'slider' && row !== 'fill' ? rangeWaitsOn(element.slider) : undefined
}

/**
 * What a row waits on that the person can do, where it does: greyed until then. Nothing for a row
 * that acts. Every reason here has a way out in this panel, or in the one its parent opens; the
 * toolbar's Add for the children a container lacks.
 */
export function guiRowWaitsOn(
  row: GuiRow,
  element: UiElement,
  parent: Parent,
): GuiWait | undefined {
  switch (row) {
    case 'enabled':
      return enabledCounts(element) ? undefined : ACTION
    case 'cursor':
      return cursorCounts(element) ? undefined : ACTION
    case 'width':
    case 'limitWidth':
      return widthCounts(element, parent) ? undefined : stretchedBy(parent)
    case 'height':
      if (stretchesAcross(parent, 'row')) return stretchedBy(parent)
      return heightCounts(element, parent) ? undefined : saying('aspect')
    case 'limitHeight':
    case 'aspect':
      return aspectCounts(parent) ? undefined : stretchedBy(parent)
    case 'padding':
      return paddingCounts(element) ? undefined : saying('padding')
    case 'opacity':
      return opacityCounts(element) ? undefined : saying('paint')
    case 'borderColor':
      return borderColorCounts(element)
        ? undefined
        : { turn: 'raise', names: [{ key: 'gui.fields.borderWidth' }], past: 0 }
    case 'radius':
      return radiusCounts(element) ? undefined : saying('paint')
    case 'backgroundColor':
    case 'backgroundFit':
      return backgroundRowWaitsOn(row, element)
    case 'fit':
    case 'tint':
      return imageRowWaitsOn(row, element, parent)
    case 'value':
    case 'step':
    case 'fill':
      return valueRowWaitsOn(row, element)
    case 'track':
      // `to`: the key of the word, which the sentence translates.
      return trackCounts(element)
        ? undefined
        : { turn: 'set', names: [{ key: 'gui.fields.background' }], to: 'gui.fills.none' }
    case 'direction':
    case 'stackGap':
    case 'stackAlign':
    case 'justify':
    case 'wrapChildren':
      return stackRowWaitsOn(row, element)
    case 'columns':
    case 'gridGap':
    case 'gridAlign':
      return element.type === 'grid' && element.children.length === 0
        ? saying('emptyGrid')
        : undefined
  }
}

/** What a value's kind shows decides `value` (`withValue`, `ownValue`); no row changes a kind. */
export const bindableOf = (element: UiElement): readonly string[] =>
  UI_BINDABLE.filter(property => property !== 'value' || ownValue(element) !== null)

/** `enabled` is read only where `enabledCounts` says, and an action word frees it. */
export const bindingWaitsOn = (property: string, element: UiElement): GuiWait | undefined =>
  property === 'enabled' && !enabledCounts(element) ? saying('bindEnabled') : undefined
