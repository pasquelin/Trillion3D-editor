import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, onAction, registerActions, type ActionSource } from '@/core/actions/registry'
import { profileEdits, useProfileEdits } from '@/features/character/profileEdits'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { emptyLevel } from '@/model/factory'
import { closeLevel, editLevel, openLevel, useLevelStore } from '@/stores/level'
import { guardUnsavedWork, settleLeaving, unsavedDocuments } from './unsavedDocuments'

// What leaving the project does with them is the actions' (`features/project/leaving.test.ts`).

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

registerActions([
  defineAction({
    name: 'character.saveProfile',
    title: 'actions.character.saveProfile',
    description: 'Stands for the filing of the skeleton corrections.',
    input: z.object({ model: z.string() }),
    risk: 'files',
    run: () => undefined,
  }),
])

const MANIFEST = 'Models/Hero/native/full/manifest.json'
const SCENE = 'Scenes/Main.scene.json'

/** Skeleton corrections a character tab holds, not filed yet. */
const correctHero = () =>
  profileEdits.change(MANIFEST, [{ signature: 'rig', roles: { Hips: 'Hips' } }], 'map')

beforeEach(() => {
  vi.clearAllMocks()
  useProfileEdits.setState({ entries: {} })
  closeLevel()
})

describe('the unsaved documents', () => {
  // The export and a close ask about the skeleton corrections a character tab holds.
  it('count a character whose corrections are not saved', () => {
    correctHero()

    expect(unsavedDocuments()).toContainEqual({ kind: 'character', path: MANIFEST })
  })

  // The log and the confirmations read who asked: an agent's saveFirst is not a person's gesture.
  it('file a character’s corrections as the agent that said saveFirst', async () => {
    const sources: ActionSource[] = []
    const stop = onAction(event => {
      if (event.name === 'character.saveProfile') sources.push(event.source)
    })
    correctHero()

    await settleLeaving('mcp', { saveFirst: true, discardUnsaved: false })
    stop()

    expect(sources).toEqual(['mcp'])
  })

  // Don't save answered once, the scene holds its file again: the next reload is not refused.
  it('show the saved scene, clean, once a reload’s question is answered Don’t save', async () => {
    const page = new EventTarget()
    // The guard only listens to the page's events, which an EventTarget dispatches in node.
    const stop = guardUnsavedWork(page as unknown as Window)
    const reload = () => {
      const event = new Event('beforeunload', { cancelable: true })
      page.dispatchEvent(event)
      return event.defaultPrevented
    }
    openLevel(SCENE, emptyLevel('Main'))
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    ask.mockResolvedValueOnce('discard')

    expect(reload()).toBe(true)
    await vi.waitFor(() => expect(unsavedDocuments()).toEqual([]))
    expect(useLevelStore.getState().level?.name).toBe('Main')
    expect(reload()).toBe(false)
    stop()
    expect(ask).toHaveBeenCalledTimes(1)
  })
})
