// @vitest-environment jsdom
import { createDockview, type DockviewApi } from 'dockview-react'
import { afterEach, describe, expect, it } from 'vitest'
import { startPlay, stopPlay } from '@/features/play/play'
import { emptyLevel } from '@/model/factory'
import { act, renderHook } from '@/testing/library-fixtures'
import { documentIsMarkedModified } from '@/stores/documentModified'
import { closeLevel, openLevel } from '@/stores/level'
import {
  documentId,
  fileTitleOf,
  layoutDocuments,
  markDocumentModified,
  modelTabBecomesCharacter,
  openDocument,
  openDocumentIds,
  setDocumentsApi,
  showDocumentTab,
  useFrontDocument,
  useTabToRename,
} from './documents'
import { followDocuments, panelsStore, usePanelState } from './panels'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const SCENE = 'Scenes/Main.scene.json'
const MATERIAL = 'Materials/Plain.mtlx'
const SEQUENCE = documentId('levelSequence', 'Sequences/Intro.otio')

/** A live centre, its tabs bare elements: the level's tab with a material opened in front of it. */
function centre(): DockviewApi {
  const dock = createDockview(document.createElement('div'), {
    createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
  })
  setDocumentsApi(dock)
  openDocument('level', SCENE)
  openDocument('material', MATERIAL)
  return dock
}

/** The tab its group shows: what is seen of that group, whichever group is active. */
const shownBeside = (dock: DockviewApi, id: string) => dock.getPanel(id)?.group.activePanel?.id

afterEach(() => {
  stopPlay()
  closeLevel()
})

describe('a tab of the centre', () => {
  /** A tab under the pointer, as Dockview draws it, holding the document's own. */
  function tabHolding(id: string | null): HTMLElement {
    const tab = document.createElement('div')
    tab.className = 'dv-tab'
    if (id) {
      const held = document.createElement('span')
      held.dataset.documentTab = id
      tab.append(held)
    }
    document.body.append(tab)
    return tab
  }
  function press(tab: HTMLElement, init: MouseEventInit = {}): boolean {
    const event = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      // Away from where these suites click: at the same spot, it would be a second click.
      clientX: 900,
      ...init,
    })
    tab.dispatchEvent(event)
    return event.defaultPrevented
  }
  const front = () => useFrontDocument.getState().id

  afterEach(() => {
    document.body.replaceChildren()
  })

  it('changes nothing on the press, Dockview reading it as cancelled', () => {
    const dock = centre()

    expect(press(tabHolding('level'))).toBe(true)

    expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
    expect(front()).toBe(documentId('material', MATERIAL))
  })

  it('leaves the browser a plain press, which is what starts a drag', () => {
    centre()
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })

    expect(tabHolding('level').dispatchEvent(event)).toBe(true)
  })

  it('comes forward at the end of its click', () => {
    const dock = centre()
    const tab = tabHolding('level')
    press(tab)

    tab.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(dock.activePanel?.id).toBe('level')
    expect(front()).toBe('level')
  })

  it('stays behind when its cross stopped the click', () => {
    const dock = centre()
    const tab = tabHolding('level')
    tab.addEventListener('click', event => event.stopPropagation())

    tab.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
  })

  it.each([
    ['the right button', { button: 2 }],
    ['shift, which floats the tab', { shiftKey: true }],
  ])('leaves Dockview a press with %s', (_, init) => {
    centre()

    expect(press(tabHolding('level'), init)).toBe(false)
  })

  it('leaves Dockview the tabs that hold no document', () => {
    centre()

    expect(press(tabHolding(null))).toBe(false)
  })

  describe('and the arrangement around it', () => {
    it('follows at the click itself: no moment with the other document’s panels', () => {
      const dock = centre()
      const stop = followDocuments()
      const { result, unmount } = renderHook(() => usePanelState())
      const material = panelsStore.getState().view

      act(() => {
        tabHolding('level').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })

      expect(dock.activePanel?.id).toBe('level')
      expect(panelsStore.getState().view).not.toBe(material)
      expect(result.current.documentKind).toBe('level')
      unmount()
      stop()
    })
  })

  describe('a model waiting for its compile, once compiled', () => {
    const SOURCE = 'Models/Chest.glb'
    const MANIFEST = 'Models/Chest/native/full/manifest.json'
    const character = documentId('character', MANIFEST)

    it('gives way to its character tab, where it stood and in front as it was', () => {
      const dock = centre()
      openDocument('model', SOURCE)
      openDocument('code', 'Scripts/Last.ts')
      showDocumentTab(documentId('model', SOURCE))

      modelTabBecomesCharacter(SOURCE, MANIFEST)

      expect(openDocumentIds()).toEqual([
        'level',
        documentId('material', MATERIAL),
        character,
        documentId('code', 'Scripts/Last.ts'),
      ])
      expect(dock.activePanel?.id).toBe(character)
      expect(dock.getPanel(character)?.title).toBe('Chest')
    })

    it('stays behind if another tab came forward meanwhile', () => {
      const dock = centre()
      openDocument('model', SOURCE)
      showDocumentTab('level')

      modelTabBecomesCharacter(SOURCE, MANIFEST)

      expect(dock.activePanel?.id).toBe('level')
      expect(openDocumentIds()).toContain(character)
    })

    it('leaves the unsaved mark of a character tab already open', () => {
      centre()
      openDocument('character', MANIFEST, 'Chest')
      markDocumentModified('character', MANIFEST, true)
      openDocument('model', SOURCE)

      modelTabBecomesCharacter(SOURCE, MANIFEST)

      expect(documentIsMarkedModified(character)).toBe(true)
    })

    it('brings its character tab forward when it is already open: one file, one tab', () => {
      const dock = centre()
      openDocument('character', MANIFEST, 'Chest')
      openDocument('model', SOURCE)

      modelTabBecomesCharacter(SOURCE, MANIFEST)

      expect(openDocumentIds().filter(id => id === character)).toHaveLength(1)
      expect(openDocumentIds()).not.toContain(documentId('model', SOURCE))
      expect(dock.activePanel?.id).toBe(character)
    })
  })

  describe('drawn on an overlay, the centre laid out at a new size', () => {
    /** The level's overlay, with its group's content at (300, 90), 700 by 500, its shell at (100, 40). */
    function overlayOfLevel(dock: DockviewApi): HTMLElement {
      const level = dock.getPanel('level')
      const overlay = level?.view.content.element.parentElement
      const content = level?.group.element.querySelector('.dv-content-container')
      if (!overlay?.parentElement || !content) throw new Error('no overlay')
      content.getBoundingClientRect = () => new DOMRect(300, 90, 700, 500)
      overlay.parentElement.getBoundingClientRect = () => new DOMRect(100, 40, 1800, 900)
      overlay.style.width = 'before'
      return overlay
    }

    it('has it over its group at once, no frame later', () => {
      const dock = centre()
      showDocumentTab('level')
      const overlay = overlayOfLevel(dock)

      layoutDocuments(1800, 900)

      expect(overlay.style.left).toBe('200px')
      expect(overlay.style.top).toBe('50px')
      expect(overlay.style.width).toBe('700px')
      expect(overlay.style.height).toBe('500px')
    })

    it('leaves it where it is behind another tab: nothing is seen of it', () => {
      const dock = centre()
      const overlay = overlayOfLevel(dock)

      layoutDocuments(1800, 900)

      expect(overlay.style.left).not.toBe('200px')
    })
  })

  describe('clicked twice, the panels having moved it away', () => {
    /** What took the tab's place under the pointer, and whether it hears anything. */
    function underPointer() {
      const under = document.createElement('div')
      const heard: string[] = []
      for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick'])
        under.addEventListener(type, () => heard.push(type))
      document.body.append(under)
      return { under, heard }
    }
    const at = (x: number, y: number, timeStamp: number) => {
      const event = new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: x,
        clientY: y,
      })
      Object.defineProperty(event, 'timeStamp', { value: timeStamp })
      return event
    }
    function clickTab(id: string): number {
      const click = new MouseEvent('click', { bubbles: true, clientX: 100, clientY: 20 })
      tabHolding(id).dispatchEvent(click)
      return click.timeStamp
    }

    afterEach(() => {
      useTabToRename.setState({ id: null })
    })

    it('renames it, and touches nothing of what took its place', () => {
      centre()
      const when = clickTab('level')
      const { under, heard } = underPointer()

      under.dispatchEvent(at(100, 20, when + 150))
      for (const type of ['pointerup', 'click', 'dblclick'])
        under.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 100, clientY: 20 }))

      expect(useTabToRename.getState().id).toBe('level')
      expect(heard).toEqual([])
    })

    it('leaves a third click to the field the double-click opened', () => {
      centre()
      clickTab('level')
      const second = new MouseEvent('click', {
        bubbles: true,
        clientX: 100,
        clientY: 20,
        detail: 2,
      })
      tabHolding('level').dispatchEvent(second)
      const { under, heard } = underPointer()

      under.dispatchEvent(at(100, 20, second.timeStamp + 100))

      expect(useTabToRename.getState().id).toBeNull()
      expect(heard).toEqual(['pointerdown'])
    })

    it('asks nothing of a tab gone in between, and leaves the click alone', () => {
      const dock = centre()
      const when = clickTab('level')
      dock.getPanel('level')?.api.close()
      const { under, heard } = underPointer()

      under.dispatchEvent(at(100, 20, when + 150))

      expect(useTabToRename.getState().id).toBeNull()
      expect(heard).toEqual(['pointerdown'])
    })

    it.each([
      ['too late', 100, 20, 1000],
      ['somewhere else', 300, 20, 150],
    ])('leaves alone a click that comes %s', (_case, x, y, after) => {
      centre()
      const when = clickTab('level')
      const { under, heard } = underPointer()

      under.dispatchEvent(at(x, y, when + after))
      under.dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(useTabToRename.getState().id).toBeNull()
      expect(heard).toEqual(['pointerdown', 'click'])
    })
  })

  describe('on Dockview’s own tabs', () => {
    /** Presses the level's tab on a centre in the page, where the window hears it too. */
    async function pressLevelTab(holdsDocument: boolean): Promise<DockviewApi> {
      const host = document.createElement('div')
      document.body.append(host)
      const dock = createDockview(host, {
        createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
      })
      setDocumentsApi(dock)
      openDocument('level', SCENE)
      openDocument('material', MATERIAL)
      const tab = host.querySelector('.dv-tab')
      if (holdsDocument) {
        const held = document.createElement('span')
        held.dataset.documentTab = 'level'
        tab?.append(held)
      }
      tab?.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
      )
      // Dockview brings a tab forward a frame after the press when it can be dragged.
      for (let frame = 0; frame < 2; frame += 1) {
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      return dock
    }

    it('keeps a document’s tab behind on the press', async () => {
      const dock = await pressLevelTab(true)

      expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
    })

    it('still answers any other tab on the press, as Dockview does', async () => {
      const dock = await pressLevelTab(false)

      expect(dock.activePanel?.id).toBe('level')
    })
  })

  it('tells at once what brings a tab forward by other means', () => {
    const dock = centre()

    dock.getPanel('level')?.api.setActive()

    expect(front()).toBe('level')
  })
})

describe('a sequence under the level', () => {
  it('opens under the level’s viewport, not under the material in front of it', () => {
    const dock = centre()

    openDocument('levelSequence', 'Sequences/Intro.otio')

    expect(dock.activePanel?.id).toBe(SEQUENCE)
    expect(shownBeside(dock, 'level')).toBe('level')
    expect(dock.getPanel(SEQUENCE)?.group).not.toBe(dock.getPanel('level')?.group)
  })

  it('brings the level back above it when it is brought forward again', () => {
    const dock = centre()
    openDocument('levelSequence', 'Sequences/Intro.otio')
    openDocument('material', MATERIAL)

    openDocument('levelSequence', 'Sequences/Intro.otio')

    expect(dock.activePanel?.id).toBe(SEQUENCE)
    expect(shownBeside(dock, 'level')).toBe('level')
  })
})

describe('a tab’s id', () => {
  // The mark and every lookup reach the tab whatever way its file is written.
  it('is the one its tab has, its file loosely written', () => {
    centre()
    markDocumentModified('material', `./${MATERIAL.replace('/', '//')}`, true)

    expect(documentIsMarkedModified(documentId('material', MATERIAL))).toBe(true)
  })

  // Nothing names a file above the project: what reads that path refuses it, with why.
  it('keeps a path climbing above the project as given, throwing nothing', () => {
    expect(documentId('code', '../Outside.ts')).toBe('code:../Outside.ts')
  })
})

describe('Play', () => {
  // The game plays in the level's tab: a material left in front of it would hide it.
  it('brings the level’s tab to the front from a sequence opened over a material', () => {
    const dock = centre()
    openDocument('levelSequence', 'Sequences/Intro.otio')
    openLevel(SCENE, emptyLevel('Main'))

    startPlay()

    expect(dock.activePanel?.id).toBe('level')
    expect(shownBeside(dock, 'level')).toBe('level')
  })
})

describe('a file’s name on its tab', () => {
  it('drops every editor document’s extension, the glyph saying its kind', () => {
    expect(fileTitleOf('Pawns/Player_Module.pawn.json')).toBe('Player_Module')
    expect(fileTitleOf('Scenes/1re personne.scene.json')).toBe('1re personne')
    expect(fileTitleOf('Effects/Sparks.particles.json')).toBe('Sparks')
  })

  it('keeps a plain file’s whole name', () => {
    expect(fileTitleOf('Images/brick.png')).toBe('brick.png')
  })
})
