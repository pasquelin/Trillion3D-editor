import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INTERACTION,
  DEFAULT_PLACEMENT,
  DEFAULT_STYLE,
  HOLDS_CHILDREN,
  UI_ELEMENT_TYPES,
  type UiElement,
  type UiElementType,
  type UiImage,
  type UiStack,
  type UiText,
} from './ui'

/** Named in order, so a failure says WHICH element rather than which uuid. */
function ids(): () => string {
  let next = 0
  return () => `e${(next += 1)}`
}

const TEXT: UiText = {
  value: '',
  font: { source: 'embedded', family: 'Lato' },
  size: 24,
  weight: 700,
  align: 'center',
  color: '#00ff00',
  wrap: false,
}

const IMAGE: UiImage = { assetId: '', fit: 'cover', tint: '#ff00ff' }

const STACK: UiStack = {
  direction: 'row',
  gap: 16,
  align: 'center',
  justify: 'between',
  wrap: true,
}

/** One element of every type, each carrying something of its own to lose. */
function sample(type: UiElementType, newId: () => string): UiElement {
  const base = baseSample(type, newId)
  if (type === 'screen') return { ...base, type, children: [] }
  if (type === 'stack') return { ...base, type, stack: STACK, children: [] }
  if (type === 'grid') {
    return { ...base, type, grid: { columns: 3, gap: 4, align: 'center' }, children: [] }
  }
  if (type === 'scroll') return { ...base, type, scroll: { axis: 'both' }, children: [] }
  if (type === 'button') return { ...base, type, text: { ...TEXT, value: 'Play' }, children: [] }
  return leafSample(type, base)
}

function baseSample(type: UiElementType, newId: () => string) {
  return {
    id: newId(),
    name: `a ${type}`,
    visible: false,
    enabled: false,
    locked: true,
    place: { ...DEFAULT_PLACEMENT, offset: { x: 12, y: 34 }, grow: 2 },
    style: { ...DEFAULT_STYLE, opacity: 0.5 },
    interaction: { ...DEFAULT_INTERACTION, action: 'poke', focusable: true },
  }
}

function leafSample(type: UiElementType, base: ReturnType<typeof baseSample>): UiElement {
  if (type === 'text') return { ...base, type, text: { ...TEXT, value: 'Score' } }
  if (type === 'image') return { ...base, type, image: { ...IMAGE, assetId: 'asset_1' } }
  if (type === 'progress') {
    return {
      ...base,
      type,
      progress: { value: 0.25, min: 0, max: 1, fill: '#ff0000', track: '#111111' },
    }
  }
  if (type === 'slider') return { ...base, type, slider: { value: 3, min: 0, max: 10, step: 0.5 } }
  if (type === 'input') {
    return {
      ...base,
      type,
      input: { value: 'x', placeholder: 'name', maxLength: 12, secret: true },
    }
  }
  if (type === 'checkbox') return { ...base, type, checkbox: { checked: true } }
  if (type === 'spacer') return { ...base, type }

  return { ...base, type: 'panel', children: [] }
}

describe('the types that hold children', () => {
  /**
   * `HOLDS_CHILDREN` is a `Record`, so the compiler already refuses a type that answers nothing.
   * What it cannot refuse is a WRONG answer, and one costs the children of every such element.
   */
  it('agrees with what each type carries', () => {
    const carrying = UI_ELEMENT_TYPES.filter(type => 'children' in sample(type, ids()))

    expect(carrying.filter(type => !HOLDS_CHILDREN[type])).toEqual([])
    expect(
      UI_ELEMENT_TYPES.filter(type => HOLDS_CHILDREN[type] && !carrying.includes(type)),
    ).toEqual([])
  })
})
