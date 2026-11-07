// @vitest-environment jsdom
import { createDockview, type DockviewApi } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startPlay, stopPlay } from '@/features/play/play'
import { emptyLevel } from '@/model/factory'
import { act, renderHook } from '@/testing/library-fixtures'
import { closeLevel, openLevel } from '@/stores/level'
import { documentId, openDocument, setDocumentsApi, useFrontDocument } from './documents'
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
    const view = () => panelsStore.getState().view
    let stop = () => {}

    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      stop()
      vi.useRealTimers()
    })

    it('waits for a second click: moved at once, it would land beside the tab', () => {
      const dock = centre()
      stop = followDocuments()
      const material = view()

      tabHolding('level').dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(dock.activePanel?.id).toBe('level')
      expect(view()).toBe(material)

      vi.advanceTimersByTime(300)

      expect(view()).not.toBe(material)
    })

    it('keeps the panels offered with it: moved apart, the tab would move at the click', () => {
      centre()
      const { result, unmount } = renderHook(() => usePanelState())
      expect(result.current.documentKind).toBe('material')

      act(() => {
        tabHolding('level').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(result.current.documentKind).toBe('material')

      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(result.current.documentKind).toBe('level')
      unmount()
    })

    it('follows at once a tab brought forward by other means', () => {
      const dock = centre()
      stop = followDocuments()
      const material = view()

      dock.getPanel('level')?.api.setActive()

      expect(view()).not.toBe(material)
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
