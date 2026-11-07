// @vitest-environment jsdom
import { createDockview, type DockviewApi } from 'dockview-react'
import { afterEach, describe, expect, it } from 'vitest'
import { startPlay, stopPlay } from '@/features/play/play'
import { emptyLevel } from '@/model/factory'
import { closeLevel, openLevel } from '@/stores/level'
import { documentId, openDocument, setDocumentsApi, useFrontDocument } from './documents'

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

describe('a press on a tab', () => {
  /** A tab under the pointer, as Dockview draws it: the press starts there and bubbles up. */
  function pressTab(): void {
    const tab = document.createElement('div')
    tab.className = 'dv-tab'
    document.body.append(tab)
    tab.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    tab.remove()
  }
  const front = () => useFrontDocument.getState().id

  it.each(['pointerup', 'dragend', 'drop'])(
    'keeps the panels as they are until %s: the tab must not move from under the pointer',
    release => {
      const dock = centre()
      expect(front()).toBe(documentId('material', MATERIAL))

      pressTab()
      dock.getPanel('level')?.api.setActive()

      expect(dock.activePanel?.id).toBe('level')
      expect(front()).toBe(documentId('material', MATERIAL))

      window.dispatchEvent(new Event(release))

      expect(front()).toBe('level')
    },
  )

  it('tells at once what no press on a tab brought forward', () => {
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
