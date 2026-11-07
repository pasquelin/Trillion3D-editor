import { describe, expect, it } from 'vitest'
import type { UiDocument, UiElement, UiSize } from '@shared/domain/ui'
import { uiFromPayload } from '@shared/domain/uiDocument'
import { UI_TEMPLATE_IDS, uiFromTemplate } from '@shared/domain/uiTemplates'
import { createCanvasUiMeasure, type UiTextRuler } from '@/runtime/ui/canvasUiMeasure'
import { layoutOf } from '@/runtime/ui/uiLayout'
import { childrenOf, flattened } from '@/runtime/ui/uiTree'
import { GUI_FAMILIES, GUI_TEMPLATE_IDS, GuiTemplate, guiFromLibrary } from './guiLibrary'

let counter = 0
const newId = (): string => `made-${(counter += 1)}`

const documentOf = (id: GuiTemplate): UiDocument => guiFromLibrary(id, newId, 'Controls')

/** A ruler a little wider than the faces it stands for: a caption that fits here fits on screen. */
const ruler: UiTextRuler = {
  font: '',
  measureText(text: string) {
    const size = Number(/(\d+)px/.exec(ruler.font)?.[1] ?? 16)
    // `as`: `TextMetrics` declares a dozen baselines this measure never reads.
    return { width: text.length * size * 0.6 } as TextMetrics
  },
}
const measure = createCanvasUiMeasure(ruler, () => null)

/** Half a pixel for what a share of a page rounds to. */
const SLACK = 0.5

const familyOf = (id: string): readonly GuiTemplate[] =>
  GUI_FAMILIES.find(family => family.id === id)?.templates ?? []

const NOT_OVER_GAME: readonly string[] = ['hudGenres', 'hudElements']

/** An element the hand acts on, as the running interface decides it (`guiLayer`). */
const answers = (element: UiElement): boolean =>
  ['button', 'slider', 'checkbox', 'input'].includes(element.type) ||
  element.interaction.action !== ''

/** Every element that crosses the edge of the page or of its parent, at a window's size. */
function spillsAt(made: UiDocument, page: UiSize): readonly string[] {
  const boxes = layoutOf(made.root, page, measure)
  const spills: string[] = []

  const walk = (element: UiElement, parent: UiElement | null): void => {
    const box = boxes.get(element.id)
    const holder = parent ? boxes.get(parent.id) : { x: 0, y: 0, ...page }
    if (box && holder) {
      const out =
        box.x < holder.x - SLACK ||
        box.y < holder.y - SLACK ||
        box.x + box.width > holder.x + holder.width + SLACK ||
        box.y + box.height > holder.y + holder.height + SLACK
      if (out) spills.push(`${element.name || element.type} ${JSON.stringify(box)}`)
    }
    for (const child of childrenOf(element)) walk(child, element)
  }
  walk(made.root, null)

  return spills
}

describe('the interface library', () => {
  it('starts on the six that exist, in their order', () => {
    expect(GUI_FAMILIES[0]?.id).toBe('essentials')
    expect(GUI_FAMILIES[0]?.templates).toEqual(UI_TEMPLATE_IDS)
    expect(GUI_TEMPLATE_IDS.slice(0, 6)).toEqual(UI_TEMPLATE_IDS)
  })

  it('files every id in exactly one family', () => {
    const filed = GUI_FAMILIES.flatMap(family => family.templates)

    expect([...filed].sort()).toEqual([...GUI_TEMPLATE_IDS].sort())
    expect(new Set(filed).size).toBe(filed.length)
    expect(new Set(GUI_FAMILIES.map(family => family.id)).size).toBe(GUI_FAMILIES.length)
  })

  it('accepts its ids and turns away the rest', () => {
    expect(GuiTemplate.safeParse('hudShooter').success).toBe(true)
    expect(GuiTemplate.safeParse('nothing').success).toBe(false)
  })

  it('leaves the six to the module that writes them', () => {
    let fromLibrary = 0
    let fromTemplates = 0
    const library = guiFromLibrary('hud', () => `same-${(fromLibrary += 1)}`, 'Controls')
    const templates = uiFromTemplate('hud', () => `same-${(fromTemplates += 1)}`, 'Controls')

    expect(library).toEqual(templates)
  })

  /** 🛑 A template writing a file the editor then refuses is a document nobody can save. */
  it.each(GUI_TEMPLATE_IDS)('makes a document that reads back whole: %s', id => {
    const made = documentOf(id)
    const read = uiFromPayload(JSON.parse(JSON.stringify(made)), newId)

    expect(read.trouble).toBeNull()
    expect(read.document).toEqual(made)
  })

  it.each(GUI_TEMPLATE_IDS)('gives every element an id of its own: %s', id => {
    const ids = flattened(documentOf(id).root).map(one => one.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('lays something down for every template but the empty one', () => {
    for (const id of GUI_TEMPLATE_IDS.filter(one => one !== 'empty')) {
      expect(documentOf(id).root.children.length, id).toBeGreaterThan(0)
    }
  })

  const library = GUI_TEMPLATE_IDS.filter(id => !familyOf('essentials').includes(id))

  /** A script reaches an element by its name, and the Outliner lists them by it. */
  it.each(library)('names every element, and what a script reads only once: %s', id => {
    const elements = flattened(documentOf(id).root).slice(1)
    const unnamed = elements.filter(one => !one.name).map(one => one.type)
    const values = elements
      .filter(one => !['panel', 'stack', 'grid', 'spacer'].includes(one.type))
      .map(one => one.name)
    const twice = values.filter((name, at) => values.indexOf(name) !== at)

    expect(unnamed).toEqual([])
    expect(twice).toEqual([])
  })

  /** A button a script cannot answer is a button nobody can wire. */
  it.each(library)('names an action on every control: %s', id => {
    const silent = flattened(documentOf(id).root)
      .filter(one => ['button', 'slider', 'checkbox', 'input'].includes(one.type))
      .filter(one => one.interaction.action === '')
      .map(one => one.name)

    expect(silent).toEqual([])
  })

  it.each(library)('sends each action from one control only: %s', id => {
    const actions = flattened(documentOf(id).root)
      .map(one => one.interaction.action)
      .filter(action => action !== '')

    expect(actions.filter((action, at) => actions.indexOf(action) !== at)).toEqual([])
  })

  /** An interface holding a control takes every press from the game: a HUD must hold none. */
  it('holds nothing to press in what lies over a game being played', () => {
    for (const family of NOT_OVER_GAME)
      for (const id of familyOf(family)) {
        expect(flattened(documentOf(id).root).filter(answers), id).toEqual([])
      }
  })

  it('keeps the bindings on elements it holds, each one on a value of its own', () => {
    for (const id of GUI_TEMPLATE_IDS) {
      const document = documentOf(id)
      const held = new Set(flattened(document.root).map(one => one.id))
      const keys = document.bindings.map(binding =>
        binding.source.kind === 'game' ? binding.source.path : '',
      )

      for (const binding of document.bindings) {
        expect(held.has(binding.element), id).toBe(true)
      }
      expect(
        keys.filter((key, at) => keys.indexOf(key) !== at),
        id,
      ).toEqual([])
    }
  })

  /** The words a template shows are the author's to replace: they must be there to be seen. */
  it('shows words in every template that writes any', () => {
    for (const id of library) {
      const blank = flattened(documentOf(id).root).filter(
        one => one.type === 'text' && one.text.value.trim() === '',
      )

      expect(blank, id).toEqual([])
    }
  })

  /** A template laying an element off the page shows the person nothing of it. */
  it.each(GUI_TEMPLATE_IDS)('lays every element on its page and inside its parent: %s', id => {
    const made = documentOf(id)

    expect(spillsAt(made, made.design)).toEqual([])
  })

  /** Nothing scales a page: a game played in a smaller window lays the same pixels out. */
  it.each(library.filter(id => documentOf(id).design.width === 1920))(
    'still holds together in a window of 1280 by 720: %s',
    id => {
      expect(spillsAt(documentOf(id), { width: 1280, height: 720 })).toEqual([])
    },
  )

  /** Words wider or taller than their own box cross its edges: nothing crops them. */
  it.each(library)('gives every caption the room it asks for: %s', id => {
    const made = documentOf(id)
    const boxes = layoutOf(made.root, made.design, measure)
    const spills: string[] = []

    for (const element of flattened(made.root)) {
      if (element.type !== 'text' && element.type !== 'button') continue
      if (childrenOf(element).length > 0) continue
      const box = boxes.get(element.id)
      if (!box) continue
      const { top, right, bottom, left } = element.style.padding
      const room = { width: box.width - left - right, height: box.height - top - bottom }
      const asked = measure(element, room)
      if (asked.width > room.width + SLACK || asked.height > room.height + SLACK)
        spills.push(`${element.name}: ${JSON.stringify(asked)} in ${JSON.stringify(room)}`)
    }

    expect(spills).toEqual([])
  })
})
