// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { documentId, useFrontDocument, type DocumentKind } from './documents'
import { entryUnavailable, runEntry } from './menuRunner'
import { entryLabelKey, menuRows, MENUS, type MenuRowEntry } from './menus'

/** A switch of the menus is its action: the log hears it, and what the action refuses is greyed. */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

/** The switch whose row reads `label`. */
function toggle(label: string): MenuRowEntry {
  const row = MENUS.flatMap(menuRows).find(
    one => one.type === 'toggle' && entryLabelKey(one) === label,
  )
  if (!row) throw new Error(`No toggle row ${label}`)
  return row
}

const ran: string[] = []

beforeAll(() => {
  registerAllActions()
  onAction(event => ran.push(`${event.name} ${event.source}`))
})

beforeEach(() => {
  ran.length = 0
  useEditorStore.setState({
    gridVisible: true,
    gameView: false,
    projection: 'perspective',
    gizmoSpace: 'world',
    following: false,
  })
})

describe('the menus’ switches', () => {
  it('run the action each one names, and the view follows it', async () => {
    const chosen = [
      'menus.items.grid',
      'commands.sceneGameView.title',
      'commands.sceneProjection.title',
      'menus.items.localSpace',
      'menus.showFlags.fog',
    ]
    for (const label of chosen) runEntry(toggle(label))
    await tick()

    expect(ran).toEqual([
      'viewport.setTool menu',
      'viewport.setGameView menu',
      'viewport.setProjection menu',
      'viewport.setTool menu',
      'viewport.setShowFlags menu',
    ])
    expect(useEditorStore.getState()).toMatchObject({
      gridVisible: false,
      gameView: true,
      projection: 'orthographic',
      gizmoSpace: 'local',
      showFlags: { fog: false },
    })
  })

  it('are greyed while their action cannot run: Follow, with no view to follow in', () => {
    useLevelStore.setState({ selection: [] })
    expect(entryUnavailable(toggle('commands.sceneFrameFollow.title'))).toBeTruthy()
    expect(entryUnavailable(toggle('menus.items.grid'))).toBeNull()
  })
})

describe('File › Save', () => {
  const saveRow = (): MenuRowEntry => {
    const row = MENUS.flatMap(menuRows).find(one => 'front' in one && one.front === 'save')
    if (!row) throw new Error('No File › Save row')
    return row
  }
  const inFront = (kind: DocumentKind, path: string) =>
    useFrontDocument.setState({ id: documentId(kind, path) })

  // One table says how a document is saved: the tab's close question and this row read it alike.
  it.each<[DocumentKind, string]>([
    ['code', 'Scripts/a.ts'],
    ['audio', 'Sounds/a.wav'],
  ])('saves a %s tab holding edits, as closing it would', async (kind, path) => {
    const spec = DOCUMENT_KIND_SPECS[kind]
    const save = vi.spyOn(spec, 'save').mockResolvedValue()
    if (!spec.dirty) throw new Error(`${kind} holds no unsaved work`)
    const isDirty = vi.spyOn(spec.dirty, 'is').mockReturnValue(true)
    inFront(kind, path)

    expect(entryUnavailable(saveRow())).toBeNull()
    runEntry(saveRow())
    await tick()

    expect(save).toHaveBeenCalledWith(path, 'menu')
    save.mockRestore()
    isDirty.mockRestore()
    useFrontDocument.setState({ id: null })
  })

  it('writes nothing for a sound with no edits: a compressed one would be copied', async () => {
    const save = vi.spyOn(DOCUMENT_KIND_SPECS.audio, 'save').mockResolvedValue()
    inFront('audio', 'Sounds/a.mp3')

    runEntry(saveRow())
    await tick()

    expect(save).not.toHaveBeenCalled()
    save.mockRestore()
    useFrontDocument.setState({ id: null })
  })

  it('is the kind’s own action on a tab that has one', async () => {
    inFront('inputMap', 'Controls/a.input.json')

    runEntry(saveRow())
    await tick()

    expect(ran).toContain('inputMap.save menu')
    useFrontDocument.setState({ id: null })
  })

  it('stays greyed on a tab with nothing to save', () => {
    // A picture is painted and saved; a film opened in the same kind of tab is only shown.
    inFront('image', 'Videos/a.mp4')

    expect(entryUnavailable(saveRow())).toBeTruthy()
    useFrontDocument.setState({ id: null })
  })
})
