// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { closeLevel, openLevel, selectActors } from '@/stores/level'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { act, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { Outliner } from './Outliner'
import { useOutlinerRename } from './outlinerRename'
import { DEFAULT_OUTLINER_VIEW, useOutlinerView } from './outlinerView'

const picked = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  act: picked,
}))

const PATH = 'Sequences/Intro.seq.json'
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
const ghost: Actor = { ...createActor('camera', { name: 'Ghost Cam' }), id: 'ghost' }

/** The rows top to bottom, by what they start with. */
const rows = () =>
  screen
    .getAllByRole('treeitem')
    .map(row =>
      ['Scène', 'Crate', 'Séquence', 'Ghost Cam'].find(name => row.textContent?.startsWith(name)),
    )

beforeEach(() => {
  useOutlinerView.setState(DEFAULT_OUTLINER_VIEW)
  const level = { ...emptyLevel('Main'), actors: [crate] }
  openLevel('Scenes/Main.scene.json', level)
  const sequence = emptySequence('custom', level.id)
  sequenceDocuments.hold(PATH, {
    ...sequence,
    bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
  })
})

afterEach(() => {
  sequenceDocuments.forget(PATH)
  patchSequenceEditorView(PATH, { spawnPicked: null })
  useFrontDocument.setState({ id: null })
  useOutlinerRename.setState({ renaming: null })
  picked.mockClear()
})

describe('the Outliner beside a sequence', () => {
  it('lists, in the sequence’s tab, its stand-ins under « Séquence » after the scene’s actors', () => {
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })

    render(<Outliner />)

    expect(rows()).toEqual(['Scène', 'Crate', 'Séquence', 'Ghost Cam'])
    // Listed, not picked: they are the sequence's, in no scene file.
    const standIn = screen.getByText('Ghost Cam').closest('[role="treeitem"]')
    expect(standIn?.getAttribute('aria-selected')).not.toBe('true')
  })

  // Its tab on its own stage: the world it shows holds what it carries alone, no scene needed.
  it('lists, in a tab showing the sequence’s own stage, what it carries alone', () => {
    sequenceDocuments.change(PATH, { ...sequenceDocuments.held(PATH).value, levelId: null })
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })

    const { unmount } = render(<Outliner />)
    expect(rows()).toEqual(['Séquence', 'Ghost Cam'])
    unmount()

    closeLevel()
    render(<Outliner />)
    expect(rows()).toEqual(['Séquence', 'Ghost Cam'])
  })

  // As the scene's actors are, one at a time: Details then edits its template.
  it('picks the sequence’s own stand-in, and shows it picked', async () => {
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
    render(<Outliner />)
    const row = () => screen.getByText('Ghost Cam').closest('[role="treeitem"]')

    await userEvent.click(screen.getByText('Ghost Cam'))
    expect(picked).toHaveBeenCalledWith('levelSequence.selectSpawn', {
      path: PATH,
      actorId: 'ghost',
    })

    act(() => patchSequenceEditorView(PATH, { spawnPicked: 'ghost' }))
    expect(row()?.getAttribute('aria-selected')).toBe('true')
  })

  // ⌘-click lets a row picked go everywhere else: the stand-in stayed picked.
  it('lets the sequence’s own stand-in go on ⌘-click, as a row of the scene', async () => {
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
    patchSequenceEditorView(PATH, { spawnPicked: 'ghost' })
    render(<Outliner />)

    await userEvent.keyboard('{Meta>}')
    await userEvent.click(screen.getByText('Ghost Cam'))
    await userEvent.keyboard('{/Meta}')

    expect(picked).toHaveBeenLastCalledWith('levelSequence.selectSpawn', {
      path: PATH,
      actorId: null,
    })
  })

  // Enter frames the row's actor, as F does: the sequence's own, its stand-in.
  it('frames the sequence’s own stand-in on Enter', async () => {
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
    render(<Outliner />)

    await userEvent.click(screen.getByText('Ghost Cam'))
    await userEvent.keyboard('{Enter}')

    expect(picked).toHaveBeenCalledWith('viewport.frame', { spawns: ['ghost'] }, 'ui')
  })

  // A stage lists no actor of the scene: F2 opens no rename of one it hides.
  it('renames nothing of the scene it hides with F2, on the sequence’s own stage', async () => {
    sequenceDocuments.change(PATH, { ...sequenceDocuments.held(PATH).value, levelId: null })
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })
    selectActors([crate.id])
    render(<Outliner />)

    await userEvent.click(screen.getByText('Ghost Cam'))
    await userEvent.keyboard('{F2}')

    expect(useOutlinerRename.getState().renaming).toBeNull()
  })

  // A rig the sequence carries holds its camera: the camera was listed beside it, as if loose.
  it('lists one it carries under the one it hangs on, as its view hangs it', async () => {
    const dolly: Actor = { ...createActor('cameraRail'), id: 'dolly', name: 'Dolly' }
    const lens: Actor = {
      ...createActor('camera', { name: 'Lens' }),
      id: 'lens',
      parentId: 'dolly',
    }
    const carried = [dolly, lens].map(one => ({
      id: `b-${one.id}`,
      actorId: one.id,
      name: one.name,
      tracks: [],
      spawn: one,
    }))
    sequenceDocuments.change(PATH, { ...emptySequence('custom', null), bindings: carried })
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })

    render(<Outliner />)

    const level = (name: string) =>
      screen.getByText(name).closest('[role="treeitem"]')?.getAttribute('aria-level')
    expect(screen.queryByText('Lens')).toBeNull()
    await userEvent.click(screen.getByText('Dolly'))
    await userEvent.keyboard('{ArrowRight}')
    expect(Number(level('Lens'))).toBe(Number(level('Dolly')) + 1)
  })

  it('never shows them in the scene’s own tab', () => {
    useFrontDocument.setState({ id: 'level' })

    render(<Outliner />)

    expect(rows()).toEqual(['Scène', 'Crate'])
  })
})
