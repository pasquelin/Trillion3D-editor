import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, onAction, registerActions, type ActionSource } from '@/core/actions/registry'
import { profileEdits, useProfileEdits } from '@/features/character/profileEdits'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { emptyLevel } from '@/model/factory'
import { forgetCanvas } from '@/stores/canvases'
import { closeLevel, editLevel, openLevel, useLevelStore } from '@/stores/level'
import { paintedPicture } from '@/testing/picture-fixtures'
import { sceneSaveEditedMeanwhile } from '@/testing/scene-fixtures'
import { guardUnsavedWork, settleLeaving, unsavedDocuments } from './unsavedDocuments'

// What leaving the project does with them is the actions' (`features/project/leaving.test.ts`).

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

registerActions([
  defineAction({
    name: 'character.save',
    title: 'actions.character.save',
    description: 'Stands for the filing of the skeleton corrections.',
    input: z.object({ model: z.string() }),
    risk: 'files',
    // Filed: what the tab holds is what is saved.
    run: ({ model }) =>
      useProfileEdits.setState(state => {
        const entry = state.entries[model]
        return entry
          ? { entries: { ...state.entries, [model]: { ...entry, savedEdits: entry.edits } } }
          : state
      }),
  }),
  sceneSaveEditedMeanwhile,
  defineAction({
    name: 'image.save',
    title: 'actions.image.save',
    description: 'Stands for a JPEG saved as the PNG beside it, painted again while written.',
    input: z.object({ path: z.string() }),
    risk: 'files',
    run: ({ path }) => {
      forgetCanvas(path)
      paintedPicture(PHOTO_PNG)
      return { path: PHOTO_PNG, png: PHOTO_PNG }
    },
  }),
])

const PHOTO = 'Textures/Photo.jpg'
const PHOTO_PNG = 'Textures/Photo.png'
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
      if (event.name === 'character.save') sources.push(event.source)
    })
    correctHero()

    await settleLeaving('mcp', { saveFirst: true, discardUnsaved: false })
    stop()

    expect(sources).toEqual(['mcp'])
  })

  // One rule with a close and an export: an edit landing during the save is new work, not a
  // failed save; an agent's answer was about the work before it.
  it('refuse an agent new work that landed during its save, saying so', async () => {
    openLevel(SCENE, emptyLevel('Main'))
    editLevel('rename', level => ({ ...level, name: 'Edited' }))

    const leaving = settleLeaving('mcp', { saveFirst: true, discardUnsaved: false })

    await expect(leaving).rejects.toThrow(/new unsaved work came while it was written/)
    await expect(leaving).rejects.not.toThrow(/could not be saved/)
  })

  // Saved as a PNG, the picture is held there: an edit landing on it meanwhile is new work too.
  it('refuse an agent new work on the PNG its picture was saved as', async () => {
    paintedPicture(PHOTO)

    await expect(settleLeaving('mcp', { saveFirst: true, discardUnsaved: false })).rejects.toThrow(
      /Textures\/Photo\.png: saved, then new unsaved work came/,
    )
    forgetCanvas(PHOTO_PNG)
  })

  it('ask a person again about new work that landed during their save', async () => {
    openLevel(SCENE, emptyLevel('Main'))
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    ask.mockResolvedValueOnce('save').mockResolvedValueOnce('discard')

    await expect(settleLeaving('ui')).resolves.toBe(true)

    expect(ask).toHaveBeenCalledTimes(2)
    expect(unsavedDocuments()).toEqual([])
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
