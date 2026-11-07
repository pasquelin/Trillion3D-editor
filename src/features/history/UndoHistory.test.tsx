// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { audioEdits, useAudioEdits } from '@/features/audio/audioEdits'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { emptyParticleSystem } from '@/model/particleSystem'
import { emptyLevel, meshActor } from '@/model/factory'
import { setTransforms } from '@/model/edits'
import type { Actor } from '@/model/level'
import {
  editLevel,
  isLevelDirty,
  jumpLevelHistory,
  markLevelSaved,
  openLevel,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { HISTORY_ACTIONS } from './actions'
import { historySteps } from './historyLabels'
import { UndoHistory } from './UndoHistory'

/** The Undo History over the open scene. The expected texts are French, from the bundle. */

const crate: Actor = { ...meshActor('box', 'Caisse'), id: 'crate' }

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

const width = () => {
  const one = useLevelStore.getState().level?.actors.find(actor => actor.id === 'crate')
  return one?.kind === 'mesh' ? one.size.width : null
}

beforeAll(() => {
  registerActions([...LEVEL_ACTIONS, ...HISTORY_ACTIONS])
  // jsdom lays nothing out, and has no scrolling to bring a row into sight.
  Element.prototype.scrollIntoView = () => undefined
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
})

/** Three steps: the same field twice in a row would merge, as a scrub does. */
async function threeWidths() {
  await runAction('level.updateActor', { id: 'crate', patch: { size: { width: 2 } } })
  await runAction('level.updateActor', { id: 'crate', patch: { name: 'Caisse B' } })
  await runAction('level.updateActor', { id: 'crate', patch: { size: { width: 4 } } })
}

describe('the steps of the history', () => {
  it('are named after the action that pushed them, with the actors it named', async () => {
    await runAction('level.updateActor', { id: 'crate', patch: { size: { width: 2 } } })

    const [step] = historySteps(useLevelStore.getState().history)
    expect(step).toMatchObject({ action: 'level.updateActor', actors: ['crate'], done: true })
    expect(step?.title).toBe('actions.level.updateActor')
  })

  it('go by their command id where no action ran — a drag of the handles', () => {
    const moved = new Map([['crate', { ...crate.transform, position: [1, 0, 0] }]])
    editLevel('move:crate:1', level =>
      setTransforms(
        level,
        new Map([...moved].map(([id, pose]) => [id, { ...pose, position: [1, 0, 0] }])),
      ),
    )

    const [step] = historySteps(useLevelStore.getState().history)
    expect(step).toMatchObject({ action: null, kind: 'move', actors: ['crate'] })
  })
})

describe('a jump in the history', () => {
  it('undoes and redoes every step in between, in one write', async () => {
    await threeWidths()
    const writes: number[] = []
    const stop = useLevelStore.subscribe(() => writes.push(1))

    expect(jumpLevelHistory(1)).toBe(true)
    expect(width()).toBe(2)
    expect(writes).toHaveLength(1)
    stop()

    jumpLevelHistory(3)
    expect(width()).toBe(4)
    expect(jumpLevelHistory(3)).toBe(false)
  })

  it('is an action: history.undoTo answers the steps as history.list reads them', async () => {
    await threeWidths()
    const result = await runAction('history.undoTo', { step: 0 })

    expect(width()).toBe(crate.kind === 'mesh' ? crate.size.width : null)
    expect(result.ok && result.data).toMatchObject({
      applied: 0,
      steps: [{ step: 1, applied: false, actors: ['Caisse'] }, {}, {}],
    })
  })
})

describe('discarding the history', () => {
  it('leaves the scene and whether it is modified as they were', async () => {
    await threeWidths()
    await runAction('history.clear', {})

    expect(width()).toBe(4)
    expect(useLevelStore.getState().history.past).toHaveLength(0)
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('keeps a saved scene clean', async () => {
    await threeWidths()
    markLevelSaved()
    await runAction('history.clear', {})

    expect(isLevelDirty(useLevelStore.getState())).toBe(false)
  })
})

describe('the Undo History panel', () => {
  it('lists the steps, greys the undone ones and jumps where a row is clicked', async () => {
    await threeWidths()
    render(<UndoHistory />)

    const rows = screen.getAllByRole('listitem')
    // The scene as opened, then the three steps.
    expect(rows).toHaveLength(4)
    expect(rows[3]?.getAttribute('aria-current')).toBe('true')
    expect(rows[1]?.textContent).toContain('Modifier un acteur')
    expect(rows[1]?.textContent).toContain('Caisse B')

    fireEvent.click(rows[1] ?? document.body)
    await settle()

    expect(width()).toBe(2)
    expect(screen.getAllByRole('listitem')[1]?.getAttribute('aria-current')).toBe('true')
  })

  it('says there is nothing to undo on a fresh scene', () => {
    const { container } = render(<UndoHistory />)

    expect(container.textContent).toContain('Rien à annuler pour l’instant')
  })
})

describe('the history of the document in front', () => {
  const path = 'Effects/Fire.particles.json'

  beforeEach(() => {
    particleDocuments.hold(path, emptyParticleSystem())
    particleDocuments.change(path, {
      ...emptyParticleSystem(),
      parameters: [{ name: 'Rate', type: 'float', value: 2 }],
    })
    useFrontDocument.setState({ id: documentId('particleSystem', path) })
  })

  afterEach(() => {
    useFrontDocument.setState({ id: null })
    particleDocuments.forget(path)
  })

  it('lists that document’s steps, under its own name, and jumps in it', async () => {
    const before = particleDocuments.held(path).history.past.length
    render(<UndoHistory />)

    const rows = screen.getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain('Ouverture de Fire.particles.json')
    expect(rows).toHaveLength(before + 1)

    fireEvent.click(rows[0] ?? document.body)
    await settle()
    expect(particleDocuments.held(path).history.past).toHaveLength(0)
  })

  it('is reached by its path from an agent, the scene left alone', async () => {
    await threeWidths()
    const result = await runAction('history.clear', { path })

    expect(result.ok && result.data).toMatchObject({ kind: 'particleSystem', applied: 0 })
    expect(useLevelStore.getState().history.past).toHaveLength(3)
  })
})

describe('the history of a sound', () => {
  const path = 'Audio/Wind.wav'

  afterEach(() => {
    useFrontDocument.setState({ id: null })
    audioEdits.forget(path)
  })

  it('lists the take’s steps and jumps in them', async () => {
    audioEdits.hold(path)
    audioEdits.run(path, {
      id: 'gain',
      apply: take => ({ ...take, gain: 2 }),
      revert: take => ({ ...take, gain: 1 }),
    })
    useFrontDocument.setState({ id: documentId('audio', path) })
    render(<UndoHistory />)

    const rows = screen.getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain('Ouverture de Wind.wav')
    fireEvent.click(rows[0] ?? document.body)
    await settle()
    expect(useAudioEdits.getState().entries[path]?.history.past).toHaveLength(0)
  })
})
