import { DEFAULT_FONT, type FontRef } from '@shared/domain/font'
import {
  DEFAULT_IMAGE,
  DEFAULT_INPUT,
  DEFAULT_INTERACTION,
  DEFAULT_PLACEMENT,
  DEFAULT_SLIDER,
  DEFAULT_STACK,
  DEFAULT_STYLE,
  DEFAULT_TEXT,
  type UiAlign,
  type UiAnchor,
  type UiBinding,
  type UiEdges,
  type UiElement,
  type UiInteraction,
  type UiJustify,
  type UiPlacement,
  type UiSizing,
  type UiStackDirection,
  type UiStyle,
  type UiText,
  type UiTextAlign,
} from '@shared/domain/ui'
import { newUiElement } from '@shared/domain/uiDocument'

/**
 * What the library's templates are written with: elements of the format and nothing else, each one
 * through `newUiElement` so a field the format gains arrives here too.
 *
 * 🛑 Three rules of the solver a template must keep, or a panel balloons or spills:
 * - a row whose children are aligned on anything but `start` needs a fixed height, a column a fixed
 *   width: an auto one is measured against the whole room it is offered;
 * - a bar's fill is not clipped by a radius, so a bar keeps square corners;
 * - nothing clips and nothing scrolls yet, so a list holds what its panel can show.
 */

export const INK = '#f4f6f8'
export const MUTED = '#a3adb8'
export const SURFACE = '#151a21'
export const RAISED = '#232a33'
export const LINE = '#3d4753'
const TRACK = '#20262e'
export const BLACK = '#000000'
export const ACCENT = '#4aa3ff'
export const GOLD = '#f2c14e'
export const HEALTH = '#e5484d'
export const MANA = '#3f8cff'
export const STAMINA = '#4cc38a'
export const SHIELD = '#38bdf8'

export const MARGIN = 32

export const FILL: UiSizing = { mode: 'stretch' }

export const percent = (value: number): UiSizing => ({
  mode: 'fixed',
  length: { unit: 'percent', value },
})

/** Pixels, a share of the parent or `FILL`; left out, what the content asks for. */
type Extent = number | UiSizing

export type Box = {
  name?: string
  /** The point of the parent it hangs from, and of itself unless `pivot` says otherwise. */
  at?: UiAnchor
  pivot?: UiAnchor
  x?: number
  y?: number
  w?: Extent
  h?: Extent
  grow?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  radius?: number
  opacity?: number
  /** All sides, or `[vertical, horizontal]`. */
  pad?: number | readonly [number, number]
  /** Its presses do nothing until a script turns it on (`game.ui.setEnabled`). */
  disabled?: boolean
}

type Face = 'sans' | 'serif' | 'mono'

export type Words = Box & {
  size?: number
  weight?: number
  color?: string
  align?: UiTextAlign
  face?: Face
  /** Words wrap in a width they are given. Without one they hold a line, as wide as they are. */
  wrap?: boolean
  /** The `game.state` key that drives what this element shows. */
  bind?: string
}

/** The button that says yes: the accent filled, its words black. */
export const PRIMARY: Words = { fill: ACCENT, stroke: ACCENT, color: BLACK }

type Flow = Box & { gap?: number; align?: UiAlign; justify?: UiJustify; wrap?: boolean }

const FACES: Record<Face, FontRef> = {
  sans: DEFAULT_FONT,
  serif: { source: 'embedded', family: 'IBM Plex Serif' },
  mono: { source: 'embedded', family: 'IBM Plex Mono' },
}

function sizing(extent: Extent | undefined): UiSizing {
  if (extent === undefined) return { mode: 'auto' }
  return typeof extent === 'number'
    ? { mode: 'fixed', length: { unit: 'px', value: extent } }
    : extent
}

function edges(pad: Box['pad']): UiEdges {
  if (pad === undefined) return DEFAULT_STYLE.padding
  const [vertical, horizontal] = typeof pad === 'number' ? [pad, pad] : pad
  return { top: vertical, right: horizontal, bottom: vertical, left: horizontal }
}

const placeOf = (box: Box): UiPlacement => ({
  ...DEFAULT_PLACEMENT,
  anchor: box.at ?? DEFAULT_PLACEMENT.anchor,
  pivot: box.pivot ?? box.at ?? DEFAULT_PLACEMENT.pivot,
  offset: { x: box.x ?? 0, y: box.y ?? 0 },
  size: { width: sizing(box.w), height: sizing(box.h) },
  grow: box.grow ?? 0,
})

const styleOf = (box: Box): UiStyle => ({
  ...DEFAULT_STYLE,
  background: box.fill ? { kind: 'color', color: box.fill } : { kind: 'none' },
  border: {
    width: box.stroke ? (box.strokeWidth ?? 1) : 0,
    color: box.stroke ?? DEFAULT_STYLE.border.color,
    radius: box.radius ?? 0,
  },
  opacity: box.opacity ?? 1,
  padding: edges(box.pad),
})

const textOf = (value: string, words: Words): UiText => ({
  ...DEFAULT_TEXT,
  value,
  font: FACES[words.face ?? 'sans'],
  size: words.size ?? DEFAULT_TEXT.size,
  weight: words.weight ?? DEFAULT_TEXT.weight,
  align: words.align ?? DEFAULT_TEXT.align,
  color: words.color ?? INK,
  wrap: words.wrap ?? words.w !== undefined,
})

const pressedAs = (action: string): UiInteraction => ({
  ...DEFAULT_INTERACTION,
  action,
  cursor: 'pointer',
})

/** The look of a control's frame, under what a template says of it. */
const FIELD: Box = { fill: TRACK, stroke: LINE, radius: 4 }

/**
 * One document's elements. The ids come from `newId`, and the bindings of the elements made here
 * are kept to go in the document: a value named by `bind` shows its placeholder until the game
 * writes that key (a binding whose source holds nothing leaves the element as it is).
 */
export function createKit(newId: () => string, controls: string) {
  const bindings: UiBinding[] = []

  const common = (box: Box, name: string) => ({
    name: box.name ?? name,
    enabled: !box.disabled,
    place: placeOf(box),
    style: styleOf(box),
  })

  const bound = <E extends UiElement>(element: E, key: string | undefined): E => {
    if (key)
      bindings.push({
        element: element.id,
        property: 'value',
        source: { kind: 'game', path: key },
        fallback: null,
      })
    return element
  }

  const stacked = (
    direction: UiStackDirection,
    { gap, align, justify, wrap, ...box }: Flow,
    children: readonly UiElement[],
  ): UiElement => ({
    ...newUiElement('stack', newId),
    ...common(box, ''),
    stack: {
      ...DEFAULT_STACK,
      direction,
      gap: gap ?? 0,
      align: align ?? DEFAULT_STACK.align,
      justify: justify ?? DEFAULT_STACK.justify,
      wrap: wrap ?? false,
    },
    children,
  })

  return {
    /** The word the editor's language gives a Controls button, as the essentials spell it. */
    controls,
    bindings: (): readonly UiBinding[] => bindings,

    panel: (box: Box, children: readonly UiElement[] = []): UiElement => ({
      ...newUiElement('panel', newId),
      ...common(box, ''),
      children,
    }),
    row: (flow: Flow, children: readonly UiElement[]) => stacked('row', flow, children),
    column: (flow: Flow, children: readonly UiElement[]) => stacked('column', flow, children),
    grid: (
      { columns, gap, ...box }: Box & { columns: number; gap?: number },
      children: readonly UiElement[],
    ): UiElement => ({
      ...newUiElement('grid', newId),
      ...common(box, ''),
      grid: { columns, gap: gap ?? 0, align: 'start' },
      children,
    }),
    spacer: (grow = 1): UiElement => ({
      ...newUiElement('spacer', newId),
      ...common({ grow }, 'Spacer'),
    }),
    /** Words; named after them unless `name` says otherwise. */
    text: (value: string, words: Words = {}): UiElement =>
      bound(
        { ...newUiElement('text', newId), ...common(words, value), text: textOf(value, words) },
        words.bind,
      ),
    /** A bar from 0 to `max`, its colour `color`, what is left of it `track`. */
    bar: (
      value: number,
      options: Box & { color?: string; track?: string; max?: number; bind?: string },
    ): UiElement =>
      bound(
        {
          ...newUiElement('progress', newId),
          ...common(options, 'Bar'),
          progress: {
            value,
            min: 0,
            max: options.max ?? 100,
            fill: options.color ?? ACCENT,
            track: options.track ?? TRACK,
          },
        },
        options.bind,
      ),
    /** A picture still to choose: its frame shows on the page, its texture is the author's. */
    image: (box: Box): UiElement => ({
      ...newUiElement('image', newId),
      ...common(box, 'Picture'),
      image: { ...DEFAULT_IMAGE, fit: 'cover' },
    }),
    /** What `action` a script receives in `onUiAction`; named after its words. */
    button: (
      value: string,
      action: string,
      words: Words = {},
      children: readonly UiElement[] = [],
    ): UiElement => {
      const look: Words = {
        fill: RAISED,
        stroke: LINE,
        radius: 4,
        pad: [10, 24],
        size: 20,
        align: 'center',
        wrap: false,
        ...words,
      }
      return {
        ...newUiElement('button', newId),
        ...common(look, value),
        interaction: pressedAs(action),
        text: textOf(value, look),
        children,
      }
    },
    /** Sends `action` on release, its value in the event. */
    slider: (action: string, value: number, box: Box & { name: string }): UiElement => ({
      ...newUiElement('slider', newId),
      ...common({ w: 320, h: 20, ...box }, box.name),
      interaction: pressedAs(action),
      slider: { ...DEFAULT_SLIDER, value },
    }),
    /** Sends `action` when flipped, its value in the event. */
    check: (action: string, checked: boolean, box: Box & { name: string }): UiElement => ({
      ...newUiElement('checkbox', newId),
      ...common({ ...FIELD, w: 24, h: 24, ...box }, box.name),
      interaction: pressedAs(action),
      checkbox: { checked },
    }),
    /** Sends `action` on Enter, what was typed in the event. */
    input: (
      words: string,
      action: string,
      box: Box & { name: string; maxLength?: number },
    ): UiElement => ({
      ...newUiElement('input', newId),
      ...common({ ...FIELD, w: FILL, h: 48, pad: [0, 16], ...box }, box.name),
      interaction: { ...DEFAULT_INTERACTION, action, cursor: 'text' },
      input: { ...DEFAULT_INPUT, placeholder: words, maxLength: box.maxLength ?? 0 },
    }),
  }
}

export type Kit = ReturnType<typeof createKit>

/** One template: what it lays on the screen. */
export type Build = (ui: Kit) => readonly UiElement[]

export const FULL: Box = { w: FILL, h: FILL }

/** What dims the game behind a menu, as the essentials' pause does. */
export const veil = (ui: Kit, opacity = 0.6): UiElement =>
  ui.panel({ ...FULL, name: 'Veil', fill: BLACK, opacity })

/** An opaque backdrop: a screen that hides the game, and not a menu over it. */
export const backdrop = (ui: Kit, fill = BLACK): UiElement =>
  ui.panel({ ...FULL, name: 'Backdrop', fill })

/** A see-through plate behind `children`: the fade stays on the plate, the words stay sharp. */
export const plate = (
  ui: Kit,
  box: Box,
  children: readonly UiElement[],
  opacity = 0.7,
): UiElement =>
  ui.panel(box, [
    ui.panel({
      ...FULL,
      name: `${box.name ?? ''} plate`,
      fill: SURFACE,
      radius: box.radius,
      opacity,
    }),
    ...children,
  ])

/** The raised card every dialog and list is drawn on. */
export const card = (ui: Kit, box: Box, children: readonly UiElement[]): UiElement =>
  ui.panel({ fill: SURFACE, stroke: LINE, radius: 8, ...box }, children)

/** A name over a bar. The bar takes the plain name, which is how a script reaches it. */
export const gauge = (
  ui: Kit,
  words: string,
  key: string,
  color: string,
  value = 75,
  h = 14,
): UiElement =>
  ui.column({ name: `${words} gauge`, w: FILL, gap: 4 }, [
    ui.text(words, { name: `${words} label`, size: 14, weight: 700, color: MUTED }),
    ui.bar(value, { name: words, w: FILL, h, color, bind: key }),
  ])

/** A name over a figure, in a face whose digits do not jump as the figure changes. */
export const stat = (
  ui: Kit,
  words: string,
  value: string,
  key: string,
  flow: Flow = {},
  size = 32,
): UiElement =>
  ui.column({ name: `${words} stat`, ...flow }, [
    ui.text(words, { name: `${words} label`, size: 14, weight: 700, color: MUTED }),
    ui.text(value, { name: words, size, weight: 700, face: 'mono', wrap: false, bind: key }),
  ])

/** A key drawn as it looks on the keyboard. */
export const keycap = (ui: Kit, key: string): UiElement =>
  ui.text(key, {
    name: `Key ${key}`,
    w: Math.max(40, key.length * 16 + 16),
    h: 40,
    size: 20,
    weight: 700,
    align: 'center',
    color: BLACK,
    fill: INK,
    radius: 6,
  })

/** A square for one item: its picture, and a word in its corner. */
export const slot = (
  ui: Kit,
  name: string,
  corner: string,
  size = 72,
  selected = false,
): UiElement =>
  ui.panel(
    {
      name,
      w: size,
      h: size,
      fill: SURFACE,
      stroke: selected ? GOLD : LINE,
      strokeWidth: selected ? 2 : 1,
      radius: 6,
    },
    [
      ui.image({ ...FULL, name: `${name} icon` }),
      ui.text(corner, {
        name: `${name} corner`,
        at: 'topLeft',
        x: 6,
        y: 4,
        size: 13,
        color: MUTED,
      }),
    ],
  )

/** A row of numbered slots, the first one selected. */
export const hotbar = (ui: Kit, count: number, box: Box, size = 72): UiElement =>
  ui.row(
    { name: 'Hotbar', h: size, gap: 6, ...box },
    Array.from({ length: count }, (_, index) =>
      slot(ui, `Slot ${index + 1}`, `${(index + 1) % 10}`, size, index === 0),
    ),
  )

/** Four ticks and a dot, the centre left open so it hides nothing of what is aimed at. */
export const crosshair = (ui: Kit, color = INK): UiElement =>
  ui.panel({ name: 'Crosshair', at: 'center', w: 40, h: 40 }, [
    ui.panel({ name: 'Tick top', at: 'top', w: 2, h: 12, fill: color }),
    ui.panel({ name: 'Tick bottom', at: 'bottom', w: 2, h: 12, fill: color }),
    ui.panel({ name: 'Tick left', at: 'left', w: 12, h: 2, fill: color }),
    ui.panel({ name: 'Tick right', at: 'right', w: 12, h: 2, fill: color }),
    ui.panel({ name: 'Dot', at: 'center', w: 2, h: 2, fill: color }),
  ])

/** A title over a thin line. */
export const heading = (ui: Kit, words: string): readonly UiElement[] => [
  ui.text(words, { name: 'Title', size: 40, weight: 700 }),
  ui.panel({ name: 'Title rule', w: FILL, h: 1, fill: LINE }),
]

/** One line of a table: words on the left, what `right` holds pushed to the right. */
export const line = (
  ui: Kit,
  name: string,
  left: readonly UiElement[],
  right: readonly UiElement[],
  h = 52,
): UiElement =>
  ui.row({ name, w: FILL, h, gap: 12, align: 'center' }, [...left, ui.spacer(), ...right])

/** A row of buttons laid to the right, as a dialog ends. */
export const footer = (ui: Kit, buttons: readonly UiElement[]): UiElement =>
  ui.row({ name: 'Footer', w: FILL, h: 52, gap: 12, align: 'center', justify: 'end' }, buttons)

/** One choice of a list, set against its left edge, and as wide as the list. */
export const entry = (ui: Kit, words: string, action: string, options: Words = {}): UiElement =>
  ui.button(words, action, { w: FILL, h: 56, size: 22, align: 'left', pad: [0, 24], ...options })
