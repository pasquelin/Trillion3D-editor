// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { act, cleanup, fireEvent, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { NewDocumentForm } from './NewDocumentForm'

const mocks = vi.hoisted(() => ({ runAction: vi.fn() }))
// A sequence is made by its action: the call is what is checked here.
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runAction: mocks.runAction,
}))

const radio = (value: 'open' | 'none') =>
  document.querySelector<HTMLInputElement>(`[data-sc$="newSequence.scene.${value}"]`)

/** The form of a new Level Sequence, once its folder is read and its name proposed. */
async function sequenceForm() {
  render(
    <NewDocumentForm
      kind="levelSequence"
      picked={null}
      projectName="Lot"
      onCancel={vi.fn()}
      onMade={vi.fn()}
    />,
  )
  return screen.findByRole('button', { name: 'Créer' })
}

beforeEach(() => {
  mocks.runAction.mockReset()
  mocks.runAction.mockResolvedValue({ ok: true, data: { path: 'Sequences/Séquence.seq.json' } })
  useProjectStore.setState({ fs: memoryFileSystem() })
})

afterEach(() => {
  cleanup()
  closeLevel()
})

describe('a new sequence’s working scene', () => {
  it('is the open scene unless told none, which the action is then told', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const create = await sequenceForm()
    expect(radio('open')?.checked).toBe(true)
    expect(screen.getByText('Liée à Main')).toBeTruthy()

    fireEvent.click(create)
    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledOnce())
    expect(mocks.runAction.mock.calls[0]?.[1]).not.toHaveProperty('scene')

    const none = radio('none')
    if (none) fireEvent.click(none)
    fireEvent.click(create)
    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledTimes(2))
    expect(mocks.runAction).toHaveBeenLastCalledWith(
      'levelSequence.create',
      expect.objectContaining({ scene: null }),
    )
  })

  // The window stays up while a scene opens: that scene, unless none was picked.
  it('follows the scene opened while the window is up, until none is picked', async () => {
    const create = await sequenceForm()
    expect(radio('none')?.checked).toBe(true)

    act(() => openLevel('Scenes/Main.scene.json', emptyLevel('Main')))
    expect(radio('open')?.checked).toBe(true)
    fireEvent.click(create)
    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledOnce())
    expect(mocks.runAction.mock.calls[0]?.[1]).not.toHaveProperty('scene')

    const none = radio('none')
    if (none) fireEvent.click(none)
    act(() => openLevel('Scenes/Other.scene.json', emptyLevel('Other')))
    expect(radio('none')?.checked).toBe(true)
  })

  // A scene open with no file of its own yet is no working scene: what the field shows, none, is
  // what the action is told, never left to link the open scene.
  it('tells the action none while the scene open has no file, as the field says', async () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    act(() => useLevelStore.setState({ path: null }))
    const create = await sequenceForm()
    expect(radio('none')?.checked).toBe(true)

    fireEvent.click(create)

    await vi.waitFor(() => expect(mocks.runAction).toHaveBeenCalledOnce())
    expect(mocks.runAction.mock.calls[0]?.[1]).toHaveProperty('scene', null)
  })

  // Rule 9: what waits on a scene is greyed, its tooltip saying to open one.
  it('is none with no scene open, the open scene’s answer greyed with why', async () => {
    await sequenceForm()

    expect(radio('none')?.checked).toBe(true)
    expect(radio('open')).toHaveAttribute('aria-disabled', 'true')
    expect(radio('open')?.closest('label')?.getAttribute('data-tooltip-content')).toBe(
      'Ouvrez d’abord une scène.',
    )
  })
})
