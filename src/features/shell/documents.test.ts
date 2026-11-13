// @vitest-environment jsdom
import type { DockviewApi } from 'dockview-react'
import { afterEach, describe, expect, it } from 'vitest'
import { startPlay, stopPlay } from '@/features/play/play'
import { emptyLevel } from '@/model/factory'
import {
  documentsCentre,
  LEVEL_AND_MATERIAL,
  MATERIAL,
  SCENE,
} from '@/testing/documentsCentre-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { closeLevel, openLevel } from '@/stores/level'
import {
  documentId,
  enterSequence,
  fileTitleOf,
  layoutDocuments,
  moveDocumentTab,
  openDocument,
  openDocumentBehind,
  sequencerTrail,
  showDocumentTab,
  useFrontDocument,
  useTabToRename,
} from './documents'
import { followDocuments, panelsStore, usePanelState } from './panels'

const SEQUENCE = documentId('levelSequence', 'Sequences/Intro.seq.json')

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
    const dock = documentsCentre(LEVEL_AND_MATERIAL)

    expect(press(tabHolding('level'))).toBe(true)

    expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
    expect(front()).toBe(documentId('material', MATERIAL))
  })

  it('leaves the browser a plain press, which is what starts a drag', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })

    expect(tabHolding('level').dispatchEvent(event)).toBe(true)
  })

  it('comes forward at the end of its click', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    const tab = tabHolding('level')
    press(tab)

    tab.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(dock.activePanel?.id).toBe('level')
    expect(front()).toBe('level')
  })

  it('stays behind when its cross stopped the click', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    const tab = tabHolding('level')
    tab.addEventListener('click', event => event.stopPropagation())

    tab.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
  })

  it.each([
    ['the right button', { button: 2 }],
    ['shift, which floats the tab', { shiftKey: true }],
  ])('leaves Dockview a press with %s', (_, init) => {
    documentsCentre(LEVEL_AND_MATERIAL)

    expect(press(tabHolding('level'), init)).toBe(false)
  })

  it('leaves Dockview the tabs that hold no document', () => {
    documentsCentre(LEVEL_AND_MATERIAL)

    expect(press(tabHolding(null))).toBe(false)
  })

  describe('and the arrangement around it', () => {
    it('follows at the click itself: no moment with the other document’s panels', () => {
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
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
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
      showDocumentTab('level')
      const overlay = overlayOfLevel(dock)

      layoutDocuments(1800, 900)

      expect(overlay.style.left).toBe('200px')
      expect(overlay.style.top).toBe('50px')
      expect(overlay.style.width).toBe('700px')
      expect(overlay.style.height).toBe('500px')
    })

    it('leaves it where it is behind another tab: nothing is seen of it', () => {
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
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
      documentsCentre(LEVEL_AND_MATERIAL)
      const when = clickTab('level')
      const { under, heard } = underPointer()

      under.dispatchEvent(at(100, 20, when + 150))
      for (const type of ['pointerup', 'click', 'dblclick'])
        under.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 100, clientY: 20 }))

      expect(useTabToRename.getState().id).toBe('level')
      expect(heard).toEqual([])
    })

    it('leaves a third click to the field the double-click opened', () => {
      documentsCentre(LEVEL_AND_MATERIAL)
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
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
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
      documentsCentre(LEVEL_AND_MATERIAL)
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
      const dock = documentsCentre(LEVEL_AND_MATERIAL, host)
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
    const dock = documentsCentre(LEVEL_AND_MATERIAL)

    dock.getPanel('level')?.api.setActive()

    expect(front()).toBe('level')
  })
})

describe('the Sequencer, a panel of the level editor', () => {
  const OTHER = 'Sequences/Outro.seq.json'
  const sequencerOf = (dock: DockviewApi) =>
    dock.panels.filter(panel => panel.id.startsWith('levelSequence:'))
  const shown = (dock: DockviewApi) => dock.getPanel(SEQUENCE)?.group.api.isVisible

  it('opens under the level’s viewport, not under the material in front of it', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)

    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    expect(dock.activePanel?.id).toBe(SEQUENCE)
    expect(shownBeside(dock, 'level')).toBe('level')
    expect(dock.getPanel(SEQUENCE)?.group).not.toBe(dock.getPanel('level')?.group)
  })

  it('brings the level back above it when it is brought forward again', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    openDocument('material', MATERIAL)

    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    expect(dock.activePanel?.id).toBe(SEQUENCE)
    expect(shownBeside(dock, 'level')).toBe('level')
  })

  it('has no tab row of its own, and takes no tab dropped on it', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)

    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    const group = dock.getPanel(SEQUENCE)?.group
    expect(group?.header.hidden).toBe(true)
    expect(group?.locked).toBe('no-drop-target')
  })

  // The author saw it under a picture's and a material's tab, meaning nothing there.
  it('hides while another document is in front of the level, kept, and comes back with it', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    showDocumentTab(documentId('material', MATERIAL))
    expect(shown(dock)).toBe(false)
    expect(dock.getPanel(SEQUENCE)).toBeDefined()

    showDocumentTab('level')
    expect(shown(dock)).toBe(true)
  })

  it('brings the level forward when it is brought forward itself', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    showDocumentTab(documentId('material', MATERIAL))

    showDocumentTab(SEQUENCE)

    expect(shownBeside(dock, 'level')).toBe('level')
    expect(shown(dock)).toBe(true)
    expect(dock.activePanel?.id).toBe(SEQUENCE)
  })

  it('shows one sequence at a time: another takes the place of the one shown', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    const group = dock.getPanel(SEQUENCE)?.group

    openDocument('levelSequence', OTHER)

    expect(sequencerOf(dock).map(panel => panel.id)).toEqual([documentId('levelSequence', OTHER)])
    expect(dock.getPanel(documentId('levelSequence', OTHER))?.group).toBe(group)
    expect(dock.activePanel?.id).toBe(documentId('levelSequence', OTHER))
  })

  // Dockview opens a document in the group in front: the Sequencer's has no tab row to show it.
  // The person renames the shown sequence from the Content Browser, a script in front of the level
  // and a picture beside it holding the focus.
  it('follows its sequence renamed without bringing the level up over the tab in front', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    openDocument('code', 'Scripts/Door.ts')
    dock.addPanel({
      id: documentId('image', 'Images/Wall.png'),
      component: 'image',
      params: { path: 'Images/Wall.png' },
      position: { referencePanel: 'level', direction: 'right' },
    })

    moveDocumentTab(SEQUENCE, 'Sequences/Opening.seq.json')

    expect(shownBeside(dock, 'level')).toBe(documentId('code', 'Scripts/Door.ts'))
    expect(dock.getPanel(documentId('levelSequence', 'Sequences/Opening.seq.json'))).toBeDefined()
  })

  it('lets no other document open in it while it is in front', () => {
    const dock = documentsCentre([['level', SCENE]])
    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    openDocument('material', MATERIAL)
    openDocumentBehind('code', 'Scripts/Door.ts')

    const level = dock.getPanel('level')?.group
    expect(dock.getPanel(documentId('material', MATERIAL))?.group).toBe(level)
    expect(dock.getPanel(documentId('code', 'Scripts/Door.ts'))?.group).toBe(level)
  })

  it('goes with the level’s tab, and opens with none', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')

    dock.getPanel('level')?.api.close()
    expect(sequencerOf(dock)).toEqual([])

    openDocument('levelSequence', 'Sequences/Intro.seq.json')
    expect(sequencerOf(dock)).toEqual([])
  })

  describe('and its trail, the way down through sub-sequences', () => {
    const MID = 'Sequences/Shot.seq.json'
    const id = (path: string) => documentId('levelSequence', path)

    it('grows by a sub-sequence gone down into, shown in the same place', () => {
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
      openDocument('levelSequence', 'Sequences/Intro.seq.json')
      const group = dock.getPanel(SEQUENCE)?.group

      enterSequence(MID)

      expect(sequencerOf(dock).map(panel => panel.id)).toEqual([id(MID)])
      expect(dock.getPanel(id(MID))?.group).toBe(group)
      expect(sequencerTrail().trail).toEqual(['Sequences/Intro.seq.json', MID])
    })

    it('goes back up to a sequence on it, and starts again with any other', () => {
      documentsCentre(LEVEL_AND_MATERIAL)
      openDocument('levelSequence', 'Sequences/Intro.seq.json')
      enterSequence(MID)
      enterSequence(OTHER)

      openDocument('levelSequence', MID)
      expect(sequencerTrail().trail).toEqual(['Sequences/Intro.seq.json', MID])

      openDocument('levelSequence', 'Sequences/Credits.seq.json')
      expect(sequencerTrail().trail).toEqual(['Sequences/Credits.seq.json'])
    })

    // A sub-sequence playing one above it, as a file written by hand can make: never named twice.
    it('cuts back to a sequence gone into that is on it already', () => {
      documentsCentre(LEVEL_AND_MATERIAL)
      openDocument('levelSequence', 'Sequences/Intro.seq.json')
      enterSequence(MID)

      enterSequence('Sequences/Intro.seq.json')

      expect(sequencerTrail().trail).toEqual(['Sequences/Intro.seq.json'])
    })

    it('goes with the Sequencer: reopened, a sequence starts a trail of its own', () => {
      const dock = documentsCentre(LEVEL_AND_MATERIAL)
      openDocument('levelSequence', 'Sequences/Intro.seq.json')
      enterSequence(MID)

      dock.getPanel(id(MID))?.api.close()
      expect(sequencerTrail().trail).toEqual([])

      openDocument('levelSequence', MID)
      expect(sequencerTrail().trail).toEqual([MID])
    })
  })

  // What `reopenDocuments` does with the last visit's: laid behind, then the front brought back.
  it('comes back from the last visit in the Sequencer, under the level, not as a tab', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)

    openDocumentBehind('levelSequence', 'Sequences/Intro.seq.json')

    const group = dock.getPanel(SEQUENCE)?.group
    expect(group).not.toBe(dock.getPanel('level')?.group)
    expect(group?.header.hidden).toBe(true)
    // The material stays in front of the level, and the Sequencer under it waits for the level.
    expect(dock.activePanel?.id).toBe(documentId('material', MATERIAL))
    expect(shown(dock)).toBe(false)

    showDocumentTab(SEQUENCE)
    expect(shown(dock)).toBe(true)
  })

  // The visit comes back while an action shows a sequence: laid behind, never over it unasked.
  it('comes back from the last visit only while it shows no sequence', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Shot.seq.json')

    openDocumentBehind('levelSequence', 'Sequences/Intro.seq.json')

    expect(sequencerTrail().trail).toEqual(['Sequences/Shot.seq.json'])
  })
})

describe('a tab’s id', () => {
  // Every lookup reaches the tab whatever way its file is written.
  it('is the one its tab has, its file loosely written', () => {
    expect(documentId('material', `./${MATERIAL.replace('/', '//')}`)).toBe(
      documentId('material', MATERIAL),
    )
  })

  // Nothing names a file above the project: what reads that path refuses it, with why.
  it('keeps a path climbing above the project as given, throwing nothing', () => {
    expect(documentId('code', '../Outside.ts')).toBe('code:../Outside.ts')
  })
})

describe('Play', () => {
  // The game plays in the level's tab: a material left in front of it would hide it.
  it('brings the level’s tab to the front from a sequence opened over a material', () => {
    const dock = documentsCentre(LEVEL_AND_MATERIAL)
    openDocument('levelSequence', 'Sequences/Intro.seq.json')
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
