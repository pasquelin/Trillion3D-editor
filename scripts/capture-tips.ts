/**
 * Takes the picture of every start-screen tip (`src/features/shell/startTips.ts`) from the editor
 * itself, as `docs/loading-tips.md` says each one ("Shot:"), and writes it to
 * `public/tips/<tip>.webp`, 800 × 450. In English, one set for every language.
 *
 * Runs a headless Chrome of its own, on a profile of its own that it deletes: the projects it makes
 * live and die there. The editor must be served (`pnpm dev`, or `--url` for another server):
 *
 *   node scripts/capture-tips.ts [--url http://127.0.0.1:5199/] [--only tip,tip]
 *
 * Each tip starts from a new project of its template, so no tip inherits another's state.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { START_TIPS, TIP_PICTURE } from '../src/features/shell/startTips.ts'
import { ROOT } from './engine.ts'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** The window the editor is laid out in: its default layout, every panel at a readable size. */
const WINDOW = { width: 1600, height: 900 }

const OUTPUT = join(ROOT, 'public', 'tips')

/** WebP quality: interface text stays sharp, a picture weighs a few tens of kilobytes. */
const QUALITY = 80

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * The longest a question to Chrome may wait for its answer: `project.create` is awaited inside
 * `Runtime.evaluate`, and the editor is given as long to get ready (`Editor.ready`, 600 × 500 ms).
 */
const ANSWER_WAIT = 300_000

/** The longest Chrome's DevTools socket may take to open, Chrome being started already. */
const OPEN_WAIT = 30_000

type Answer = { id?: number; result?: unknown; error?: { message: string } }

/** A page of Chrome, driven over the DevTools protocol. */
class Page {
  private next = 0
  private readonly waiting = new Map<number, (answer: Answer) => void>()
  /** Who waits for the next event of each method (`next`); a failure when Chrome is gone. */
  private readonly listeners = new Map<string, ((failure?: Error) => void)[]>()
  readonly errors: string[] = []
  private readonly socket: WebSocket

  constructor(socket: WebSocket) {
    this.socket = socket
    // Chrome gone, nothing will answer: every question still open fails, rather than waiting.
    socket.addEventListener('close', () => {
      for (const settle of this.waiting.values()) settle({ error: { message: 'Chrome closed' } })
      for (const settle of [...this.listeners.values()].flat()) settle(new Error('Chrome closed'))
    })
    socket.addEventListener('message', event => {
      const message: unknown = JSON.parse(String(event.data))
      if (typeof message !== 'object' || message === null) return
      // `as`: the protocol's answers and events, read field by field below.
      const answer = message as Answer & { method?: string; params?: Record<string, unknown> }
      if (answer.id !== undefined) {
        this.waiting.get(answer.id)?.(answer)
        return
      }
      for (const settle of this.listeners.get(answer.method ?? '') ?? []) settle()
      if (answer.method === 'Runtime.exceptionThrown')
        this.errors.push(JSON.stringify(answer.params).slice(0, 400))
      else if (answer.method === 'Inspector.targetCrashed') this.errors.push('the page crashed')
    })
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = ++this.next
    return new Promise((resolve, reject) => {
      if (this.socket.readyState !== WebSocket.OPEN) return reject(new Error('Chrome closed'))
      // A page that hangs (a frozen GPU) answers nothing: the question fails rather than wait.
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`${method}: no answer in ${ANSWER_WAIT / 1000} s`))
      }, ANSWER_WAIT)
      this.waiting.set(id, answer => {
        clearTimeout(timer)
        this.waiting.delete(id)
        if (answer.error) reject(new Error(`${method}: ${answer.error.message}`))
        else resolve(answer.result)
      })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  /**
   * The next event `method` sends. Asked before the command that causes it, so the event cannot
   * pass unseen; fails if Chrome closes or nothing comes in `ANSWER_WAIT`.
   */
  nextEvent(method: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const settle = (failure?: Error) => {
        clearTimeout(timer)
        const left = (this.listeners.get(method) ?? []).filter(other => other !== settle)
        if (left.length > 0) this.listeners.set(method, left)
        else this.listeners.delete(method)
        if (failure) reject(failure)
        else resolve()
      }
      const timer = setTimeout(
        () => settle(new Error(`${method}: not sent in ${ANSWER_WAIT / 1000} s`)),
        ANSWER_WAIT,
      )
      this.listeners.set(method, [...(this.listeners.get(method) ?? []), settle])
    })
  }

  /** Runs `expression` in the page, awaited, and gives back its value. */
  async evaluate(expression: string): Promise<unknown> {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    // `as`: `Runtime.evaluate`'s answer, its value or the exception it threw.
    const { result: value, exceptionDetails } = result as {
      result: { value?: unknown }
      exceptionDetails?: { exception?: { description?: string } }
    }
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? `${expression} threw`)
    return value.value
  }
}

/** Opens Chrome without a window on a throwaway profile; `close` ends it and deletes the profile. */
async function openChrome(): Promise<{ page: Page; close: () => Promise<void> }> {
  const profile = mkdtempSync(join(tmpdir(), 'trillion3d-tips-'))
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--enable-unsafe-webgpu',
      '--hide-scrollbars',
      '--lang=en-US',
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  // What Chrome says on its way out, if it falls.
  let said = ''
  chrome.stderr?.on('data', (chunk: Buffer) => {
    said = `${said}${chunk.toString()}`.slice(-2000)
  })
  let closing = false
  // A Chrome that cannot start (a wrong `CHROME` path) says so here, not as an uncaught event.
  let failed: Error | undefined
  chrome.on('error', error => {
    failed = error
  })
  chrome.on('exit', (code, signal) => {
    if (!closing) console.error(`Chrome ended by itself (${code ?? signal}): ${said.trim()}`)
  })
  let socket: WebSocket | undefined
  // The profile goes once Chrome has let go of it.
  const close = async () => {
    closing = true
    socket?.close()
    if (chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null) {
      const ended = new Promise(resolve => chrome.once('exit', resolve))
      chrome.kill()
      await ended
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  try {
    const portFile = join(profile, 'DevToolsActivePort')
    for (let tries = 0; !existsSync(portFile); tries++) {
      if (failed) throw failed
      if (tries > 200) throw new Error(`Chrome did not start (${CHROME})`)
      await sleep(100)
    }
    const port = readFileSync(portFile, 'utf8').split('\n')[0]
    const targets: unknown = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const target = Array.isArray(targets) ? targets.find(entry => entry.type === 'page') : undefined
    if (!target) throw new Error('Chrome opened no page')
    const opening = new WebSocket(String(target.webSocketDebuggerUrl))
    socket = opening
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`The DevTools socket did not open in ${OPEN_WAIT / 1000} s`)),
        OPEN_WAIT,
      )
      const settle = (failure?: Error) => {
        clearTimeout(timer)
        if (failure) reject(failure)
        else resolve()
      }
      opening.addEventListener('open', () => settle(), { once: true })
      opening.addEventListener('error', () => settle(new Error('The DevTools socket failed')), {
        once: true,
      })
      opening.addEventListener('close', () => settle(new Error('The DevTools socket closed')), {
        once: true,
      })
    })
    const page = new Page(opening)
    await page.send('Runtime.enable')
    await page.send('Page.enable')
    await page.send('Emulation.setDeviceMetricsOverride', {
      ...WINDOW,
      deviceScaleFactor: 1,
      mobile: false,
    })
    return { page, close }
  } catch (error) {
    // Half started, Chrome and its profile go now: the caller has nothing to close them with.
    await close()
    throw error
  }
}

/** The element `find` names in the page, found as a script finds it, and its centre. */
type Where = string

/** The button, menu entry or tab whose text begins with `text`, the shortest such one. */
const byText = (text: string): Where =>
  `[...document.querySelectorAll('button,[role=menuitem],[role=menuitemcheckbox],[role=tab],[role=option],[role=treeitem],a,label')]
    .filter(element => element.getClientRects().length > 0 && element.textContent.trim().startsWith(${JSON.stringify(text)}))
    .sort((one, other) => one.textContent.length - other.textContent.length)[0]`

/** The editor, as an agent and a person drive it: by its actions, its pointer and its keys. */
class Editor {
  readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  /** Runs an action of the editor (`window.trillion3d.runAction`); one refused stops the run. */
  async run(name: string, input: Record<string, unknown> = {}): Promise<unknown> {
    const answer = await this.page.evaluate(
      `window.trillion3d.runAction(${JSON.stringify(name)}, ${JSON.stringify(input)})`,
    )
    // `as`: every action answers `{ ok, data }` or `{ ok: false, error }`.
    const { ok, data, error } = answer as { ok: boolean; data?: unknown; error?: string }
    if (!ok) throw new Error(`${name} refused: ${error}`)
    return data
  }

  /** The ids of the scene's actors whose name holds `name`. */
  async find(name: string): Promise<string[]> {
    const found = await this.run('level.find', { name })
    // `as`: `level.find` answers a list of actors, each with its id.
    const actors = (
      Array.isArray(found) ? found : ((found as { actors?: unknown[] }).actors ?? [])
    ) as {
      id: string
    }[]
    if (actors.length === 0) throw new Error(`No actor named ${name}`)
    return actors.map(actor => actor.id)
  }

  /** The element's box in the window: left, top, width, height. */
  async box(where: Where): Promise<[number, number, number, number]> {
    const box = await this.page.evaluate(`(() => {
      const element = ${where}
      if (!element) return null
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height]
    })()`)
    if (!Array.isArray(box)) throw new Error(`Not on screen: ${where.replace(/\s+/g, ' ')}`)
    // `as`: the four numbers the script above returns.
    return box as [number, number, number, number]
  }

  async centre(where: Where): Promise<[number, number]> {
    const [x, y, width, height] = await this.box(where)
    return [x + width / 2, y + height / 2]
  }

  private mouse(type: string, [x, y]: [number, number], button = 'left') {
    return this.page.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 })
  }

  async pointAt(at: Where | [number, number]): Promise<void> {
    const point = typeof at === 'string' ? await this.centre(at) : at
    await this.mouse('mouseMoved', point, 'none')
    await sleep(400)
  }

  async click(at: Where | [number, number]): Promise<void> {
    const point = typeof at === 'string' ? await this.centre(at) : at
    await this.mouse('mouseMoved', point, 'none')
    await this.mouse('mousePressed', point)
    await this.mouse('mouseReleased', point)
    await sleep(500)
  }

  /** Opens a menu of the header by its name. */
  async menu(name: string): Promise<void> {
    await this
      .click(`[...document.querySelectorAll('header button, [role=menubar] [role=menuitem]')]
      .filter(element => element.textContent.trim() === ${JSON.stringify(name)})[0]`)
  }

  async key(key: string, code: string, keyCode: number): Promise<void> {
    for (const type of ['keyDown', 'keyUp'])
      await this.page.send('Input.dispatchKeyEvent', {
        type,
        key,
        code,
        windowsVirtualKeyCode: keyCode,
      })
    await sleep(300)
  }

  /** Until the start screen has gone: the editor, its project and its scene are ready. */
  async ready(): Promise<void> {
    for (let tries = 0; tries < 600; tries++) {
      const ready = await this.page.evaluate(
        `!!window.trillion3d && !document.querySelector('[data-tips]')`,
      )
      if (ready === true) return
      await sleep(500)
    }
    throw new Error('The editor did not get ready')
  }

  /** A new project of `template`, opened on its start scene, its view drawn and settled. */
  async project(template: string, name: string): Promise<void> {
    await this.run('project.create', { name, template, discardUnsaved: true })
    await this.ready()
    await sleep(6000)
  }

  /**
   * The picture: the part of the window `clip` names (left, top, width; 16:9), brought to the
   * tips' size.
   */
  async picture(tip: string, [x, y, width]: Clip): Promise<number> {
    const shot = await this.page.send('Page.captureScreenshot', {
      format: 'webp',
      quality: QUALITY,
      clip: { x, y, width, height: (width * 9) / 16, scale: TIP_PICTURE.width / width },
    })
    // `as`: `Page.captureScreenshot` answers the picture in base 64.
    const bytes = Buffer.from((shot as { data: string }).data, 'base64')
    writeFileSync(join(OUTPUT, `${tip}.webp`), bytes)
    return bytes.length
  }
}

/** The part of the window a picture shows: left, top and width, in CSS pixels; 16:9. */
type Clip = [number, number, number]

/**
 * The 16:9 part of the window around an element (a dialog, a menu), `margin` pixels about it, at
 * least `least` wide — a small one is shown in its place, not blown up —, kept inside the window.
 */
async function around(editor: Editor, where: Where, margin = 24, least = 880): Promise<Clip> {
  const [x, y, width, height] = await editor.box(where)
  const wide = Math.min(
    WINDOW.width,
    Math.max(least, width + 2 * margin, ((height + 2 * margin) * 16) / 9),
  )
  const left = Math.min(Math.max(0, x + width / 2 - wide / 2), WINDOW.width - wide)
  const top = Math.min(
    Math.max(0, y + height / 2 - (wide * 9) / 32),
    WINDOW.height - (wide * 9) / 16,
  )
  return [left, top, wide]
}

type Shot = {
  /** The project template the tip starts from. */
  template: string
  /** Puts the editor in the state the tip shows. */
  prepare: (editor: Editor) => Promise<void>
  /** The part of the window shown, or the element it is framed around. */
  clip: Clip | Where
}

/** The view's part of the window in the default layout, its tool column included. */
const VIEW: Clip = [374, 92, 711]
/** The view and the panels on its right, the Outliner and the Details. */
const VIEW_AND_RIGHT: Clip = [374, 50, 1180]
/** The menu bar's left half, a menu open under it, and the view beside it. */
const MENU: Clip = [0, 0, 960]
/** A document's tab, from the left edge: its tools and most of its page, readable. */
const DOCUMENT: Clip = [48, 50, 1180]
/** The open dialog. */
const DIALOG: Where = `document.querySelector('[role=dialog]')`
/** The menu opened last: a submenu, beside the menu it opened from. */
const SUBMENU: Where = `[...document.querySelectorAll('[role=menu]')].at(-1)`

/** A terrain of rolling hills, seen from above its middle, its Landscape mode on `section`. */
async function hills(editor: Editor, section: string, tool: string): Promise<void> {
  await editor.run('terrain.create', {
    noise: { kind: 'fbm', scale: 28 },
    elevation: { min: 0, max: 7 },
  })
  await sleep(3000)
  await editor.run('editor.setMode', { mode: 'landscape', section })
  await editor.run('terrain.setBrush', { tool, radius: 6, active: true })
  await editor.run('viewport.setCamera', { position: [22, 18, 26], target: [0, 2, 0] })
  await sleep(2500)
  // The brush's circle, under the pointer on the terrain.
  await editor.pointAt([760, 420])
}

/** A few shapes of colour round the origin, for the scene tips to show something to work on. */
const PROPS = [
  { name: 'Red cube', shape: 'box', position: [0, 0.5, 0], color: '#d9534f' },
  { name: 'Blue sphere', shape: 'sphere', position: [2.2, 0.5, -1], color: '#4a7bd0' },
  { name: 'Yellow cylinder', shape: 'cylinder', position: [-2.2, 0.5, -1.2], color: '#e0b040' },
  { name: 'Green cone', shape: 'cone', position: [1.2, 0.5, 2], color: '#5cb85c' },
]

/**
 * The basic template's scene, its grey box traded for the shapes above, seen from a little above
 * and in front.
 */
async function furnish(editor: Editor): Promise<void> {
  await editor.run('level.removeActors', { ids: await editor.find('Box') })
  for (const { name, shape, position, color } of PROPS)
    await editor.run('level.addActor', {
      kind: 'mesh',
      shape,
      name,
      position,
      patch: { material: { color } },
    })
  await editor.run('level.deselect', {})
  await editor.run('viewport.setCamera', { position: [5.5, 3.5, 7], target: [0, 0.4, 0] })
  await sleep(2500)
}

/** The row of the open menu that begins with `text`, scrolled into the menu's view: a long menu. */
async function inView(editor: Editor, text: string): Promise<Where> {
  const row: Where = `[...document.querySelectorAll('[role=menuitem]')]
    .find(item => item.textContent.trim().startsWith(${JSON.stringify(text)}))`
  await editor.page.evaluate(`${row}?.scrollIntoView({ block: 'center' })`)
  return row
}

/** Selects the scene's first actor named `name`. */
async function select(editor: Editor, name: string): Promise<string> {
  const [id] = await editor.find(name)
  if (!id) throw new Error(`No actor named ${name}`)
  await editor.run('level.select', { ids: [id] })
  return id
}

const SHOTS: Record<string, Shot> = {
  playInEditor: {
    template: 'thirdPerson',
    clip: [250, 0, 840],
    prepare: async editor => {
      await editor.menu('Tools')
      await editor.pointAt(byText('Play'))
    },
  },
  startFromTemplate: {
    template: 'basic',
    clip: DIALOG,
    prepare: async editor => {
      await editor.menu('File')
      await editor.click(byText('New project…'))
      await sleep(800)
      await editor.click(byText('Car'))
      // The other templates the tip names, in view beside it; the pointer off the tiles.
      await editor.page.evaluate(`[...document.querySelectorAll('[role=dialog] button')]
        .find(button => button.textContent.trim() === 'Architecture')
        ?.scrollIntoView({ inline: 'end', block: 'nearest' })`)
      await editor.pointAt([8, 892])
    },
  },
  moveRotateScale: {
    template: 'basic',
    clip: VIEW,
    prepare: async editor => {
      await furnish(editor)
      await select(editor, 'Red cube')
      await editor.run('viewport.setTool', { mode: 'translate' })
    },
  },
  frameSelection: {
    template: 'basic',
    clip: VIEW_AND_RIGHT,
    prepare: async editor => {
      await furnish(editor)
      await editor.run('viewport.setCamera', { position: [-14, 6, 16], target: [-6, 0, 6] })
      await select(editor, 'Blue sphere')
      await editor.run('viewport.frame', {})
    },
  },
  quadView: {
    template: 'thirdPerson',
    // The whole view, its four panes, and the edges of the panels beside it.
    clip: [217, 50, 1024],
    prepare: async editor => {
      await editor.run('viewport.setLayout', { layout: 'quad' })
      await sleep(3000)
    },
  },
  snapToFloor: {
    template: 'basic',
    clip: VIEW,
    prepare: async editor => {
      await furnish(editor)
      const cube = await select(editor, 'Red cube')
      await editor.run('level.setTransform', { id: cube, position: [null, 2.5, null] })
    },
  },
  isolateSelection: {
    template: 'basic',
    clip: VIEW_AND_RIGHT,
    prepare: async editor => {
      await furnish(editor)
      // The two shapes and the lights that show them: the rest of the scene leaves the view.
      const kept = [
        ...(await editor.find('Red cube')),
        ...(await editor.find('Light')),
        await select(editor, 'Blue sphere'),
      ]
      await editor.run('viewport.isolate', { ids: kept, on: true })
    },
  },
  cameraBookmarks: {
    template: 'thirdPerson',
    clip: SUBMENU,
    prepare: async editor => {
      await editor.menu('Window')
      await editor.pointAt(await inView(editor, 'Jump to bookmark'))
    },
  },
  duplicateAndGroup: {
    template: 'basic',
    clip: [130, 0, 1420],
    prepare: async editor => {
      await furnish(editor)
      const cube = await select(editor, 'Red cube')
      await editor.run('level.duplicate', { offset: [0, 0, 1.6] })
      await editor.run('level.select', { ids: [cube], mode: 'add' })
      await editor.run('level.group', {})
      await editor.menu('Edit')
      await editor.pointAt(byText('Duplicate'))
    },
  },
  sculptTerrain: {
    template: 'empty',
    clip: [48, 50, 1040],
    prepare: editor => hills(editor, 'sculpt', 'raise'),
  },
  paintAndScatter: {
    template: 'empty',
    clip: [48, 50, 1040],
    prepare: editor => hills(editor, 'paint', 'paintGround'),
  },
  addLights: {
    template: 'basic',
    clip: MENU,
    prepare: async editor => {
      await furnish(editor)
      await editor.menu('Actor')
      await editor.pointAt(byText('Point'))
    },
  },
  skyDocument: {
    template: 'basic',
    // The empty sky's page and its Details: the sun's elevation and azimuth.
    clip: [552, 50, 1000],
    prepare: async editor => {
      await editor.run('skybox.create', { name: 'Dusk' })
      await sleep(3000)
    },
  },
  renderQuality: {
    template: 'thirdPerson',
    clip: VIEW_AND_RIGHT,
    prepare: async editor => {
      await editor.run('editor.showPanel', { panel: 'quality' })
      await sleep(1000)
    },
  },
  collisionPreset: {
    template: 'basic',
    clip: VIEW_AND_RIGHT,
    prepare: async editor => {
      await furnish(editor)
      const cube = await select(editor, 'Red cube')
      // A body of physics, whose Collision preset the Details panel then shows, scrolled to it.
      await editor.run('level.updateActor', { id: cube, patch: { physics: 'dynamic' } })
      await sleep(1000)
      const found = await editor.page.evaluate(`(() => {
        const row = [...document.querySelectorAll('*')].find(
          element => element.childElementCount === 0 && element.textContent.trim() === 'Preset',
        )
        row?.scrollIntoView({ block: 'center' })
        return !!row
      })()`)
      if (found !== true) throw new Error('The Details panel shows no collision preset')
    },
  },
  triggerZone: {
    template: 'thirdPerson',
    clip: SUBMENU,
    prepare: async editor => {
      await editor.run('level.addActor', { kind: 'trigger' })
      await sleep(800)
      await editor.menu('Actor')
      await editor.pointAt(await inView(editor, 'Trigger'))
    },
  },
  writeScripts: {
    template: 'thirdPerson',
    clip: DOCUMENT,
    prepare: async editor => {
      await editor.run('script.create', { name: 'Spinner', template: 'rotator' })
      // A line left half written: the Problems panel names it once the scripts are checked.
      await editor.run('script.write', {
        path: 'Scripts/Spinner.ts',
        source: [
          "import { defineScript } from '@game'",
          '',
          '/** Spins the actor around its vertical axis. */',
          'export default defineScript({',
          '  props: { speed: 90 },',
          '  onUpdate(self, game, dt) {',
          '    self.rotate(0, self.props.speed * dt, 0',
          '  },',
          '})',
          '',
        ].join('\n'),
      })
      await editor.run('script.check', {})
      await editor.run('editor.showPanel', { panel: 'problems' })
      await sleep(2000)
    },
  },
  buildInterface: {
    template: 'basic',
    clip: DOCUMENT,
    prepare: async editor => {
      await editor.run('gui.create', { template: 'hudRpg' })
      await sleep(2000)
    },
  },
  animateSequence: {
    template: 'cinematic',
    // The sequence's view and, under it, its tracks in the Sequence editor.
    clip: [48, 150, 1330],
    prepare: async editor => {
      await editor.run('levelSequence.create', { template: 'cinematic', discardUnsaved: true })
      await sleep(3000)
    },
  },
  exportWebPage: {
    template: 'thirdPerson',
    clip: MENU,
    prepare: async editor => {
      await editor.menu('Build')
      await editor.pointAt(byText('Export Game (HTML/JS)'))
    },
  },
  connectAiAgent: {
    template: 'basic',
    clip: DIALOG,
    prepare: async editor => {
      await editor.menu('Tools')
      await editor.click(byText('Connect an AI (MCP)'))
      await sleep(800)
    },
  },
  undoHistory: {
    template: 'basic',
    // The view's lower half, and the Undo History under the panels on the right.
    clip: [374, 236, 1180],
    prepare: async editor => {
      await furnish(editor)
      const cube = await select(editor, 'Red cube')
      await editor.run('level.setTransform', { id: cube, position: [null, 1, null] })
      await editor.run('level.setTransform', { id: cube, rotation: [0, 30, 0] })
      await editor.run('level.duplicate', { offset: [0, 0, 1.6] })
      await editor.run('editor.showPanel', { panel: 'history' })
      await sleep(1000)
    },
  },
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', default: 'http://127.0.0.1:5199/' },
      only: { type: 'string' },
    },
  })
  const wanted = values.only ? values.only.split(',') : START_TIPS
  const unknown = wanted.filter(tip => !(tip in SHOTS))
  if (unknown.length > 0) throw new Error(`No shot for ${unknown.join(', ')}`)
  mkdirSync(OUTPUT, { recursive: true })
  const failed: string[] = []
  for (const tip of wanted) {
    const shot = SHOTS[tip]
    if (!shot) continue
    // A tip whose page fell on the way (the headless GPU sometimes takes it down) is taken again.
    let error = await take(values.url, tip, shot)
    for (let again = 0; error && again < 3; again++) {
      console.error(`${tip}, again: ${error}`)
      error = await take(values.url, tip, shot)
    }
    if (!error) continue
    failed.push(tip)
    console.error(`${tip}: ${error}`)
  }
  if (failed.length > 0) throw new Error(`No picture for ${failed.join(', ')}`)
}

/**
 * One tip's picture, in a Chrome of its own: the editor in English — the pictures serve every
 * language —, a new project of the tip's template, the tip's state, the picture. The reason it
 * failed, if it did.
 */
async function take(url: string, tip: string, shot: Shot): Promise<string | null> {
  // Inside the `try`: a Chrome that fails to start is one more failure the tip is taken again for.
  let chrome: Awaited<ReturnType<typeof openChrome>> | undefined
  try {
    chrome = await openChrome()
    const { page } = chrome
    const editor = new Editor(page)
    await page.send('Page.navigate', { url })
    await editor.ready()
    await page.evaluate(`localStorage.setItem('t3d-editor.language', 'en')`)
    // The old page still holds `window.trillion3d`: `ready` waits for the new one's load.
    await Promise.all([page.nextEvent('Page.loadEventFired'), page.send('Page.reload')])
    await editor.ready()
    await editor.project(shot.template, `Tip ${tip}`)
    await shot.prepare(editor)
    await sleep(1200)
    const clip = typeof shot.clip === 'string' ? await around(editor, shot.clip) : shot.clip
    const bytes = await editor.picture(tip, clip)
    console.log(`${tip}: ${Math.round(bytes / 1024)} KB`)
    for (const error of page.errors) console.error(`${tip}, page: ${error}`)
    return null
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error)
    return [said, ...(chrome?.page.errors ?? [])].join('\n  ')
  } finally {
    await chrome?.close()
  }
}

await main()
