// @vitest-environment jsdom
import type { UiActionEvent } from '@game'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_PLACEMENT,
  type UiClick,
  type UiDocument,
  type UiElement,
  type UiPlacement,
  type UiSizing,
} from '@shared/domain/ui'
import { newUiDocument, newUiElement } from '@shared/domain/uiDocument'
import { createGuiLayer, type GuiBridge, type GuiLayer } from './guiLayer'

let made: GuiLayer | null = null
let counter = 0
const newId = () => `e${(counter += 1)}`

const px = (value: number): UiSizing => ({ mode: 'fixed', length: { unit: 'px', value } })

const fixed = (x: number, y: number, width: number, height: number): UiPlacement => ({
  ...DEFAULT_PLACEMENT,
  offset: { x, y },
  size: { width: px(width), height: px(height) },
})

function documentOf(children: UiElement[]): UiDocument {
  const document = newUiDocument(newId)
  return { ...document, root: { ...document.root, children } }
}

const hud = documentOf([
  { ...newUiElement('text', () => 'score'), name: 'Score', place: fixed(0, 0, 200, 40) },
  { ...newUiElement('progress', () => 'health'), name: 'Health', place: fixed(0, 50, 200, 10) },
])

const menu = documentOf([
  {
    ...newUiElement('button', () => 'play'),
    name: 'Play',
    place: fixed(10, 10, 100, 40),
    interaction: { action: 'play', focusable: false, cursor: 'pointer' },
  },
  { ...newUiElement('slider', () => 'volume'), name: 'Volume', place: fixed(0, 100, 200, 20) },
  {
    ...newUiElement('button', () => 'start'),
    name: 'Start',
    place: fixed(10, 200, 100, 40),
    interaction: { action: 'start', focusable: false, cursor: 'pointer' },
    onClick: { kind: 'playSequence', sequence: 'Intro', loop: true },
  },
  {
    ...newUiElement('button', () => 'intro'),
    name: 'Intro',
    place: fixed(10, 300, 100, 40),
    onClick: { kind: 'playSequence', sequence: 'Intro', closeInterface: true },
  },
])

const FILES: Record<string, UiDocument> = {
  'GUI/HUD.ui.json': hud,
  'GUI/Menu.ui.json': menu,
}

type Heard = {
  actions: UiActionEvent[]
  /** What the buttons did themselves, each with its button and the actions heard before it. */
  clicks: { click: UiClick; from: { gui: string; name: string }; after: number }[]
  events: string[]
  state: Record<string, unknown>
}

async function setup(opened: string[] = []): Promise<{ layer: GuiLayer; heard: Heard }> {
  const host = document.createElement('div')
  const holder = document.createElement('div')
  const canvas = document.createElement('canvas')
  holder.append(canvas, host)
  document.body.append(holder)
  const layer = createGuiLayer({
    host,
    canvas,
    source: {
      list: async () => Object.keys(FILES),
      read: async path => JSON.parse(JSON.stringify(FILES[path])),
    },
    url: async path => path,
    fonts: null,
    warn: () => {},
  })
  made = layer
  await layer.load()
  const heard: Heard = { actions: [], clicks: [], events: [], state: {} }
  const bridge: GuiBridge = {
    state: heard.state,
    component: () => undefined,
    action: event => void heard.actions.push(event),
    click: (click, from) => void heard.clicks.push({ click, from, after: heard.actions.length }),
    emit: (event, data) => void heard.events.push(`${event} ${data.gui}`),
  }
  layer.begin(opened, bridge)
  return { layer, heard }
}

const drawn = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-ui-element="${id}"]`)

function press(type: string, x: number, y: number): boolean {
  const canvas = document.querySelector('canvas')
  // `pointerId` is not on jsdom's MouseEvent init: one id for every press is what a mouse sends.
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  canvas?.dispatchEvent(event)
  return event.defaultPrevented
}

afterEach(() => {
  made?.dispose()
  made = null
  document.body.replaceChildren()
})

describe('a game showing its interfaces', () => {
  it('opens what the level lists, and by name what a script asks for', async () => {
    const { layer, heard } = await setup(['GUI/HUD.ui.json'])
    layer.update()
    expect(drawn('score')).not.toBeNull()
    expect(layer.api.isOpen('HUD')).toBe(true)
    expect(layer.api.isOpen('Menu')).toBe(false)

    layer.api.open('Menu')
    layer.update()
    expect(drawn('play')).not.toBeNull()
    expect(heard.events).toEqual(['UiOpened GUI/Menu.ui.json'])

    layer.api.close('HUD')
    layer.update()
    expect(drawn('score')).toBeNull()
    expect(heard.events.at(-1)).toBe('UiClosed GUI/HUD.ui.json')
  })

  it('shows what a script sets, by element name, and reads it back', async () => {
    const { layer } = await setup(['HUD'])
    layer.api.set('Score', 'Score: 12')
    layer.api.set('Health', 0.25)
    layer.update()

    expect(drawn('score')?.textContent).toBe('Score: 12')
    expect(drawn('health')?.firstElementChild?.getAttribute('style')).toContain('width: 25%')
    expect(layer.api.get('Score')).toBe('Score: 12')
    expect(layer.api.get('Health', 'HUD')).toBe(0.25)
  })

  it('reads its bindings from the game state every frame, the fallback while it holds nothing', async () => {
    const bound: UiDocument = {
      ...hud,
      bindings: [
        {
          element: 'score',
          property: 'value',
          source: { kind: 'game', path: 'ui.score' },
          fallback: '-',
        },
        {
          element: 'health',
          property: 'visible',
          source: { kind: 'game', path: 'alive' },
          fallback: true,
        },
      ],
    }
    FILES['GUI/Bound.ui.json'] = bound
    const { layer, heard } = await setup(['Bound'])
    layer.update()
    expect(drawn('score')?.textContent).toBe('-')

    heard.state.ui = { score: 'Score: 3' }
    heard.state.alive = false
    layer.update()
    expect(drawn('score')?.textContent).toBe('Score: 3')
    expect(drawn('health')).toBeNull()
    delete FILES['GUI/Bound.ui.json']
  })

  it('hides and disables an element for the running game only', async () => {
    const { layer, heard } = await setup(['Menu'])
    layer.api.setVisible('Play', false)
    layer.update()
    expect(drawn('play')).toBeNull()

    layer.api.setVisible('Play', true)
    layer.api.setEnabled('Play', false)
    layer.update()
    press('pointerdown', 20, 20)
    press('pointerup', 20, 20)
    expect(heard.actions).toEqual([])
    expect(FILES['GUI/Menu.ui.json']?.root.children[0]?.visible).toBe(true)
  })
})

describe('the hand on an interface', () => {
  it('answers a press and release on a button with its action, and keeps it from the game', async () => {
    const { layer, heard } = await setup(['Menu'])
    layer.update()

    expect(press('pointerdown', 20, 20)).toBe(true)
    press('pointerup', 20, 20)
    expect(heard.actions).toEqual([
      {
        gui: 'GUI/Menu.ui.json',
        element: 'play',
        name: 'Play',
        action: 'play',
        value: null,
      },
    ])
  })

  it('does what a button does itself once its action was heard, and nothing once the game stopped', async () => {
    const { layer, heard } = await setup(['Menu'])
    layer.update()

    press('pointerdown', 20, 210)
    press('pointerup', 20, 210)
    expect(heard.actions.map(event => event.action)).toEqual(['start'])
    expect(heard.clicks).toEqual([
      {
        click: { kind: 'playSequence', sequence: 'Intro', loop: true },
        from: { gui: 'GUI/Menu.ui.json', name: 'Start' },
        after: 1,
      },
    ])

    // A button with no click of its own does nothing more than tell its action.
    press('pointerdown', 20, 20)
    press('pointerup', 20, 20)
    expect(heard.clicks).toHaveLength(1)

    layer.end()
    press('pointerdown', 20, 210)
    press('pointerup', 20, 210)
    expect(heard.clicks).toHaveLength(1)
  })

  // Seen in play: a menu's button played the intro, and the menu stayed over it.
  it('closes the interface a button belongs to once its click has run, when it asks', async () => {
    const { layer, heard } = await setup(['Menu'])
    layer.update()

    press('pointerdown', 20, 210)
    press('pointerup', 20, 210)
    expect(layer.api.isOpen('Menu')).toBe(true)

    press('pointerdown', 20, 310)
    press('pointerup', 20, 310)
    expect(heard.clicks.map(one => one.from.name)).toEqual(['Start', 'Intro'])
    expect(layer.api.isOpen('Menu')).toBe(false)
    expect(heard.events).toEqual(['UiClosed GUI/Menu.ui.json'])
  })

  it('lets a press on a HUD through to the game', async () => {
    const { layer } = await setup(['HUD'])
    layer.update()

    expect(press('pointerdown', 20, 20)).toBe(false)
  })

  it('drags a slider to the share of its width the pointer is at', async () => {
    const { layer, heard } = await setup(['Menu'])
    layer.update()

    press('pointerdown', 50, 110)
    press('pointermove', 150, 110)
    press('pointerup', 150, 110)
    expect(layer.api.get('Volume')).toBe(0.75)
    expect(heard.actions.at(-1)?.value).toBe(0.75)
  })
})
