import type { GameGui, UiActionEvent, UiValue } from '@game'
import type { UiBoxes, UiClick, UiDocument, UiElement, UiScreen, UiSize } from '@shared/domain/ui'
import { uiFromPayload } from '@shared/domain/uiDocument'
import { messageOf } from '@shared/guards'
import { isUnder } from '@shared/domain/folder'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { GUI_EXTENSION } from '@/model/project'
import { clamp } from '@shared/numeric'
import { basename, normalizePath } from '@/vfs/types'
import type { DocumentSource } from '../build'
import { createCanvasUiMeasure } from './canvasUiMeasure'
import { createDomUiRenderer } from './domUiRenderer'
import { loadUiFonts } from './uiFonts'
import { layoutOf } from './uiLayout'
import { createUiPictures } from './uiPictures'
import { NO_UI_VALUES, type UiFrame, type UiHit, type UiValues } from './uiRenderPort'
import { createUiRuler } from './uiRuler'
import { elementById, flattened, mapped, parentOf } from './uiTree'

/**
 * The game's interfaces while it runs, on AI Desktop Studio's ports: the format and its solver
 * (`layoutOf`), the flat DOM renderer, `pickAt` for every gesture, `UiValues` for what a running
 * interface holds of its own, and the `UiOpened` / `UiClosed` / `UiAction` events with the
 * `onUiAction` hook its templates name. ADS declares these and draws them in its editor; this is
 * where they are wired to a running game, in play mode and in an exported one alike.
 *
 * A level shows from the start the interfaces of its game mode (`gameModeOf`: its `settings.gui`,
 * else its project's); scripts open and close any other (`game.ui.open('PauseMenu')`). The last
 * opened is on top. Bindings are read every frame. A button's `onClick` — a scene opened, a
 * sequence played — goes to the running level after its `UiAction`, no script needed, and closes
 * its interface after it where it asks.
 */

/** The properties a binding can drive. ADS's format leaves `property` open; these three answer. */
export const UI_BINDABLE = ['value', 'visible', 'enabled'] satisfies string[]

/** What a running level lends its interfaces: the values bindings read, where gestures go. */
export type GuiBridge = {
  state: Record<string, unknown>
  component(entity: string, component: string, field: string): unknown
  action(event: UiActionEvent): void
  /**
   * What a clicked button does itself (`onClick`), told once its `action` was heard; `from`, the
   * button by its interface and its name, as the log says it.
   */
  click(click: UiClick, from: { gui: string; name: string }): void
  emit(event: 'UiOpened' | 'UiClosed', data: { gui: string }): void
}

export type GuiLayerOptions = {
  /** The overlay the interfaces are drawn into, laid over the canvas. */
  host: HTMLElement
  /** The game's canvas: its parent hears the pointer first, the canvas wears the cursor. */
  canvas: HTMLCanvasElement
  /** Where interfaces come from: the project in the editor, the `game/` folder in an export. */
  source: DocumentSource | null
  /** A URL for a project path, for the pictures an interface shows. */
  url(path: string): Promise<string>
  /** Where the embedded faces are served (`fonts/`), or null to leave the page's own. */
  fonts: string | null
  warn(text: string): void
}

export type GuiLayer = {
  readonly api: GameGui
  /** Reads every interface of the game once, before its first level. */
  load(): Promise<void>
  /** A run of a level begins: these open, gestures and bindings reach `bridge`. */
  begin(opened: readonly string[], bridge: GuiBridge): void
  /** The run ends: everything closes, every live value is forgotten. */
  end(): void
  /** Once a frame: bindings read, layout solved where something changed, frames drawn. */
  update(): void
  dispose(): void
}

/** What a script set on an interface, kept while it is closed: opening it again shows the same. */
type Live = {
  values: Map<string, UiValue>
  shown: Map<string, boolean>
  enabled: Map<string, boolean>
}

type Open = {
  path: string
  order: number
  /** The document with what is live laid over it, and where its elements landed — or stale. */
  document: UiDocument | null
  boxes: UiBoxes | null
  laidAt: UiSize
}

/** A press held on an element: a button fires on release over itself, a slider drags. */
type Press = { gui: string; element: string; pointer: number }

const CONTROLS = new Set<UiElement['type']>(['button', 'slider', 'checkbox', 'input'])

const CURSORS: Record<UiElement['interaction']['cursor'], string> = {
  default: '',
  pointer: 'pointer',
  text: 'text',
  notAllowed: 'not-allowed',
}

/** An element the hand acts on: a control, or anything its author gave an action word. */
export const answers = (element: UiElement): boolean =>
  CONTROLS.has(element.type) || element.interaction.action !== ''

/** A menu: an interface holding something to press, which takes the pointer from the game. */
const isMenu = (document: UiDocument): boolean => flattened(document.root).some(answers)

/** The caret a focused field wears, drawn after what is typed. */
const CARET = '▏'

let minted = 0
const newId = () => `ui-${(minted += 1)}`

function readPath(state: Record<string, unknown>, path: string): unknown {
  let at: unknown = state
  for (const key of path.split('.')) {
    if (typeof at !== 'object' || at === null) return undefined
    at = Reflect.get(at, key)
  }
  return at
}

/** What an element shows by itself, before anything live. */
export function ownValue(element: UiElement): UiValue | null {
  if (element.type === 'text' || element.type === 'button') return element.text.value
  if (element.type === 'progress') return element.progress.value
  if (element.type === 'slider') return element.slider.value
  if (element.type === 'checkbox') return element.checkbox.checked
  if (element.type === 'input') return element.input.value
  return null
}

/** A live value laid into the element, held to what its type shows. */
function withValue(element: UiElement, value: UiValue): UiElement {
  if (element.type === 'text' || element.type === 'button')
    return { ...element, text: { ...element.text, value: String(value) } }
  if (element.type === 'input')
    return { ...element, input: { ...element.input, value: String(value) } }
  const number = Number(value)
  if (element.type === 'progress' && Number.isFinite(number))
    return { ...element, progress: { ...element.progress, value: number } }
  if (element.type === 'slider' && Number.isFinite(number))
    return { ...element, slider: { ...element.slider, value: number } }
  if (element.type === 'checkbox') return { ...element, checkbox: { checked: value === true } }
  return element
}

function liveDocument(base: UiDocument, live: Live): UiDocument {
  let root: UiScreen = base.root
  for (const [id, visible] of live.shown) root = mapped(root, id, one => ({ ...one, visible }))
  for (const [id, enabled] of live.enabled) root = mapped(root, id, one => ({ ...one, enabled }))
  for (const [id, value] of live.values) root = mapped(root, id, one => withValue(one, value))
  return root === base.root ? base : { ...base, root }
}

/** An element and every one above it enabled: a disabled panel disables what it holds. */
function enabledAt(root: UiScreen, id: string): boolean {
  for (let at = elementById(root, id); at; at = parentOf(root, at.id)) if (!at.enabled) return false
  return true
}

/** The element a hit acts on: the hit itself or the nearest one above it that answers. */
function actorAt(root: UiScreen, id: string): UiElement | null {
  for (let at = elementById(root, id); at; at = parentOf(root, at.id)) if (answers(at)) return at
  return null
}

const findIn = (root: UiScreen, ref: string): UiElement | null => {
  const all = flattened(root)
  return all.find(one => one.id === ref) ?? all.find(one => one.name === ref) ?? null
}

export function createGuiLayer(options: GuiLayerOptions): GuiLayer {
  const { host, canvas, warn } = options
  const owner = host.ownerDocument
  const documents = new Map<string, UiDocument>()
  const memory = new Map<string, Live>()
  let opened: Open[] = []
  let order = 0
  let bridge: GuiBridge | null = null
  let press: Press | null = null
  let focus: { gui: string; element: string } | null = null
  let size: UiSize = { width: host.clientWidth, height: host.clientHeight }
  const warned = new Set<string>()

  const once = (key: string, text: string) => {
    if (warned.has(key)) return
    warned.add(key)
    warn(text)
  }

  const stale = (path?: string) => {
    for (const one of opened) if (!path || one.path === path) one.document = null
  }
  const pictures = createUiPictures(owner, options.url, () => stale())
  const measure = createCanvasUiMeasure(createUiRuler(owner), pictures.sizeOf)
  const renderer = createDomUiRenderer({ host, assets: pictures.assets })
  const resize =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          size = { width: host.clientWidth, height: host.clientHeight }
        })
  resize?.observe(host)

  const liveOf = (path: string): Live => {
    let held = memory.get(path)
    if (!held) {
      held = { values: new Map(), shown: new Map(), enabled: new Map() }
      memory.set(path, held)
    }
    return held
  }

  /** A name, a file name or a project path, to the interface it means. */
  const pathOf = (name: string): string | null => {
    const clean = normalizePath(String(name))
    if (documents.has(clean)) return clean
    const stem = clean.toLowerCase().replace(/\.ui\.json$/, '')
    const named = [...documents.keys()].filter(
      path => basename(path).toLowerCase().slice(0, -GUI_EXTENSION.length) === stem,
    )
    return named.find(path => isUnder(path, DEFAULT_ROLE_PATHS.gui)) ?? named[0] ?? null
  }

  const known = (name: string): string | null => {
    const path = pathOf(name)
    if (!path) once(`gui:${name}`, `game.ui: no interface named "${name}" in the game`)
    return path
  }

  const openOf = (path: string) => opened.find(one => one.path === path)

  const open = (name: string, quiet = false) => {
    const path = known(name)
    const document = path ? documents.get(path) : undefined
    if (!path || !document) return
    const held = openOf(path)
    if (held) held.order = order += 1
    else
      opened.push({
        path,
        order: (order += 1),
        document: null,
        boxes: null,
        laidAt: { width: 0, height: 0 },
      })
    // A menu wants the cursor: a first-person game has it locked inside the canvas.
    if (isMenu(document) && owner.pointerLockElement === canvas) owner.exitPointerLock()
    if (!quiet) bridge?.emit('UiOpened', { gui: path })
  }

  const close = (name?: string) => {
    const paths = name === undefined ? opened.map(one => one.path) : [known(name)]
    for (const path of paths) {
      if (!path || !openOf(path)) continue
      opened = opened.filter(one => one.path !== path)
      if (focus?.gui === path) focus = null
      bridge?.emit('UiClosed', { gui: path })
    }
  }

  /** Where a script's element lives: the interface it named, or the topmost open one holding it. */
  const locate = (ref: string, gui?: string): { path: string; element: UiElement } | null => {
    const candidates =
      gui === undefined
        ? [
            ...[...opened].sort((one, other) => other.order - one.order).map(one => one.path),
            ...documents.keys(),
          ]
        : [known(gui)]
    for (const path of candidates) {
      const document = path ? documents.get(path) : undefined
      const element = document ? findIn(document.root, String(ref)) : null
      if (path && element) return { path, element }
    }
    once(`element:${gui ?? ''}:${ref}`, `game.ui: no element "${ref}" in ${gui ?? 'any interface'}`)
    return null
  }

  const write = (path: string, id: string, value: UiValue) => {
    const live = liveOf(path)
    if (live.values.get(id) === value) return
    live.values.set(id, value)
    stale(path)
  }

  const flag = (path: string, id: string, which: 'shown' | 'enabled', value: boolean) => {
    const live = liveOf(path)
    if (live[which].get(id) === value) return
    live[which].set(id, value)
    stale(path)
  }

  const valueOf = (path: string, element: UiElement): UiValue | null =>
    memory.get(path)?.values.get(element.id) ?? ownValue(element)

  const api: GameGui = {
    open: name => open(name),
    close: name => close(name),
    isOpen: name => {
      const path = pathOf(name)
      return path !== null && openOf(path) !== undefined
    },
    set(element, value, gui) {
      const found = locate(element, gui)
      if (found) write(found.path, found.element.id, value)
    },
    get(element, gui) {
      const found = locate(element, gui)
      return found ? valueOf(found.path, found.element) : null
    },
    setVisible(element, visible, gui) {
      const found = locate(element, gui)
      if (found) flag(found.path, found.element.id, 'shown', visible !== false)
    },
    setEnabled(element, enabled, gui) {
      const found = locate(element, gui)
      if (found) flag(found.path, found.element.id, 'enabled', enabled !== false)
    },
  }

  /** Every binding of the open interfaces, read now. */
  const readBindings = () => {
    if (!bridge) return
    for (const one of opened) {
      const document = documents.get(one.path)
      for (const binding of document?.bindings ?? []) {
        const { source } = binding
        const read =
          source.kind === 'game'
            ? readPath(bridge.state, source.path)
            : bridge.component(source.entity, source.component, source.field)
        const value = read ?? binding.fallback
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
          continue
        if (binding.property === 'visible') flag(one.path, binding.element, 'shown', !!value)
        else if (binding.property === 'enabled') flag(one.path, binding.element, 'enabled', !!value)
        else write(one.path, binding.element, value)
      }
    }
  }

  const elementOrRoot = (document: UiDocument, id: string): UiElement =>
    elementById(document.root, id) ?? document.root

  /**
   * The caret of the focused field, drawn as its live words: what is typed stays its value. The
   * same map frame after frame while nothing is typed — the renderer skips what it has already
   * posed by comparing it by identity.
   */
  let caret: { key: string; values: UiValues } = { key: '', values: NO_UI_VALUES }
  const caretOf = (path: string, base: UiDocument): UiValues => {
    if (focus?.gui !== path) return NO_UI_VALUES
    const typed = `${String(valueOf(path, elementOrRoot(base, focus.element)) ?? '')}${CARET}`
    const key = `${path}\u0000${focus.element}\u0000${typed}`
    if (caret.key !== key) caret = { key, values: new Map([[focus.element, typed]]) }
    return caret.values
  }

  const frames = (): UiFrame[] =>
    opened.flatMap(one => {
      const base = documents.get(one.path)
      if (!base) return []
      const resized = one.laidAt.width !== size.width || one.laidAt.height !== size.height
      if (!one.document || !one.boxes || resized) {
        one.document = liveDocument(base, liveOf(one.path))
        one.boxes = layoutOf(one.document.root, size, measure)
        one.laidAt = size
      }
      const values = caretOf(one.path, base)
      return [{ ui: one.path, document: one.document, boxes: one.boxes, values, order: one.order }]
    })

  // ——— The hand: every press reads the boxes through `pick`, never the DOM. ———

  const pointOf = (event: PointerEvent) => {
    const frame = host.getBoundingClientRect()
    return { x: event.clientX - frame.left, y: event.clientY - frame.top }
  }

  const hitOf = (event: PointerEvent): UiHit | null =>
    owner.pointerLockElement ? null : renderer.pick(pointOf(event))

  const liveRootOf = (path: string): UiScreen | null =>
    openOf(path)?.document?.root ?? documents.get(path)?.root ?? null

  const slide = (path: string, element: UiElement, event: PointerEvent) => {
    if (element.type !== 'slider') return
    const box = openOf(path)?.boxes?.get(element.id)
    if (!box || box.width <= 0) return
    const { min, max, step } = element.slider
    const share = clamp((pointOf(event).x - box.x) / box.width, 0, 1)
    const raw = min + share * (max - min)
    const snapped = step > 0 ? min + Math.round((raw - min) / step) * step : raw
    write(
      path,
      element.id,
      Number(clamp(snapped, Math.min(min, max), Math.max(min, max)).toFixed(6)),
    )
  }

  const fire = (path: string, element: UiElement) => {
    const value =
      element.type === 'button' || !CONTROLS.has(element.type) ? null : valueOf(path, element)
    bridge?.action({
      gui: path,
      element: element.id,
      name: element.name,
      action: element.interaction.action,
      value,
    })
    // After the scripts: one saving the game as the player leaves sees it saved in time, as a
    // trigger's door.
    if (element.type !== 'button' || !element.onClick) return
    bridge?.click(element.onClick, { gui: path, name: element.name })
    // Then its interface, where it asks, as a script closes one: a menu leaves the screen to the
    // intro it plays.
    if (element.onClick.closeInterface) close(path)
  }

  const take = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const onPointerDown = (event: PointerEvent) => {
    const hit = hitOf(event)
    if (!hit) {
      focus = null
      return
    }
    const root = liveRootOf(hit.ui)
    const document = documents.get(hit.ui)
    if (!root || !document) return
    const target = actorAt(root, hit.element)
    // A HUD lets the press through to the game; a menu keeps every press that lands on it.
    if (!target && !isMenu(document)) return
    take(event)
    focus = null
    if (!target || !enabledAt(root, target.id) || event.button !== 0) return
    press = { gui: hit.ui, element: target.id, pointer: event.pointerId }
    if (target.type === 'input') focus = { gui: hit.ui, element: target.id }
    if (target.type === 'slider') {
      slide(hit.ui, target, event)
      events.setPointerCapture?.(event.pointerId)
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    const held = press
    if (held && held.pointer === event.pointerId) {
      const element = elementById(documents.get(held.gui)?.root ?? emptyRoot, held.element)
      if (element?.type === 'slider') {
        take(event)
        slide(held.gui, element, event)
      }
      return
    }
    const hit = hitOf(event)
    const root = hit ? liveRootOf(hit.ui) : null
    const target = hit && root ? actorAt(root, hit.element) : null
    canvas.style.cursor = target ? CURSORS[target.interaction.cursor] : ''
  }

  const onPointerUp = (event: PointerEvent) => {
    const held = press
    if (!held || held.pointer !== event.pointerId) return
    press = null
    take(event)
    const element = elementById(documents.get(held.gui)?.root ?? emptyRoot, held.element)
    if (!element) return
    if (element.type === 'slider') return fire(held.gui, element)
    const hit = hitOf(event)
    const root = liveRootOf(held.gui)
    const over = hit?.ui === held.gui && root ? actorAt(root, hit.element)?.id : null
    if (over !== element.id) return
    if (element.type === 'checkbox')
      write(held.gui, element.id, valueOf(held.gui, element) !== true)
    if (element.type !== 'input') fire(held.gui, element)
  }

  /** A focused field takes the keyboard from the game until Escape, Tab or a press elsewhere. */
  const onKeyDown = (event: KeyboardEvent) => {
    const held = focus
    const element = held
      ? elementById(documents.get(held.gui)?.root ?? emptyRoot, held.element)
      : null
    if (!held || element?.type !== 'input') return
    take(event)
    const text = String(valueOf(held.gui, element) ?? '')
    if (event.key === 'Escape' || event.key === 'Tab') focus = null
    else if (event.key === 'Enter') fire(held.gui, element)
    else if (event.key === 'Backspace') write(held.gui, element.id, text.slice(0, -1))
    else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
      const limit = element.input.maxLength
      if (limit <= 0 || text.length < limit) write(held.gui, element.id, text + event.key)
    }
    stale(held.gui)
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (focus) take(event)
  }

  const events = canvas.parentElement ?? canvas
  events.addEventListener('pointerdown', onPointerDown, { capture: true })
  events.addEventListener('pointermove', onPointerMove, { capture: true })
  events.addEventListener('pointerup', onPointerUp, { capture: true })
  owner.addEventListener('keydown', onKeyDown, { capture: true })
  owner.addEventListener('keyup', onKeyUp, { capture: true })

  const emptyRoot: UiScreen = uiFromPayload(null, newId).document.root

  return {
    api,
    async load() {
      const source = options.source
      if (!source) return
      const fonts = options.fonts ? loadUiFonts(owner, options.fonts) : Promise.resolve()
      const paths = await source.list()
      await Promise.all(
        paths.map(async path => {
          try {
            const read = uiFromPayload(await source.read(path), newId)
            if (read.trouble)
              return warn(
                `${path}: this interface ${read.trouble === 'too-new' ? 'was written by a newer editor' : 'could not be read'}`,
              )
            documents.set(path, read.document)
            pictures.want(read.document)
          } catch (error) {
            warn(`${path}: ${messageOf(error)}`)
          }
        }),
      )
      await fonts
    },
    begin(paths, next) {
      bridge = next
      for (const path of paths) open(path, true)
    },
    end() {
      bridge = null
      opened = []
      memory.clear()
      press = null
      focus = null
      canvas.style.cursor = ''
      renderer.draw([])
    },
    update() {
      readBindings()
      renderer.resize(size)
      renderer.draw(frames())
    },
    dispose() {
      resize?.disconnect()
      events.removeEventListener('pointerdown', onPointerDown, { capture: true })
      events.removeEventListener('pointermove', onPointerMove, { capture: true })
      events.removeEventListener('pointerup', onPointerUp, { capture: true })
      owner.removeEventListener('keydown', onKeyDown, { capture: true })
      owner.removeEventListener('keyup', onKeyUp, { capture: true })
      renderer.dispose()
      documents.clear()
      memory.clear()
      opened = []
    },
  }
}
