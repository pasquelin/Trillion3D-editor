// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sequenceRows, type BindingRow } from '@/engines/timeline/sequenceBandRows'
import { emptySequence } from '@/model/sequence'
import { ensureTrack } from '@/model/sequenceEdits'
import { useProjectStore } from '@/stores/project'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { SequenceHeadersKey } from './SequenceHeadersKey'

/** What the diamond asks, as it asks it: the action and its input. */
const mocks = vi.hoisted(() => ({ act: vi.fn() }))
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: mocks.act,
}))

const PATH = 'Sequences/Film.seq.json'
const fire = { id: 'fire', name: 'Fire' }

/** The line of an effect's binding holding a Transform and an Active track. */
function effectLine(): BindingRow {
  let serial = 0
  const ids = () => `t${++serial}`
  const moved = ensureTrack(emptySequence('custom', null), fire, { property: 'transform' }, ids)
  const film = ensureTrack(moved.sequence, fire, { property: 'active' }, ids).sequence
  const row = sequenceRows(film, () => 'Fire', new Set()).find(
    (one): one is BindingRow => one.kind === 'binding',
  )
  if (!row) throw new Error('No line for the binding')
  return row
}

afterEach(() => {
  mocks.act.mockReset()
  useProjectStore.setState({ project: null })
})

describe('the diamond of an effect’s line while the particles are off', () => {
  // The Active track stays held, unkeyed: the Transform is keyed as ever, not refused with it.
  it('keys the tracks of the modules on alone, every one back with the particles', () => {
    useProjectStore.setState({ project: projectOfModules({ particles: false }) })
    const { unmount } = render(<SequenceHeadersKey path={PATH} row={effectLine()} name="Fire" />)
    fireEvent.click(screen.getByRole('button', { name: 'Poser une clé sur Fire' }))
    unmount()

    useProjectStore.setState({ project: projectOfModules({}) })
    render(<SequenceHeadersKey path={PATH} row={effectLine()} name="Fire" />)
    fireEvent.click(screen.getByRole('button', { name: 'Poser une clé sur Fire' }))

    expect(mocks.act.mock.calls).toEqual([
      ['levelSequence.addKey', { path: PATH, actorIds: ['fire'], properties: ['transform'] }],
      [
        'levelSequence.addKey',
        { path: PATH, actorIds: ['fire'], properties: ['transform', 'active'] },
      ],
    ])
  })
})
