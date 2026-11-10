// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { useProjectStore } from '@/stores/project'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { writeJson } from '@/vfs/types'
import { CHARACTER_ACTIONS } from '../actions'
import { useDialogStore } from '@/features/shell/dialogStore'
import { Dialogs } from '@/features/shell/Dialogs'
import { lookAt, patchView, registerCharacterPreview, useCharacterViews } from '../characterDocs'
import type { CharacterPreview } from '../characterPreview'
import { CharacterAnimationWindow } from './CharacterAnimationWindow'

const HERO = 'Models/Hero/native/full/manifest.json'
const BONES = libraryBones()
let unregister = () => {}
const SHOWN = { duration: 2, fit: null, clip: null }
const OPEN = [{ name: 'Open', duration: 1 }]

/** The tab's world, as the window reads it, its materials never read: a look waits on nothing. */
function fakePreview(duration: number, ownClips: readonly string[] = [], bones = 47) {
  const home = document.body.appendChild(document.createElement('div'))
  const canvas = home.appendChild(document.createElement('canvas'))
  const parts = {
    manifest: HERO,
    canvas,
    home,
    ready: Promise.resolve(),
    bones: () => Promise.resolve(bones),
    facts: () => new Promise<never>(() => {}),
    skeleton: () => BONES,
    sourceSkeleton: async () => BONES,
    meshNames: async () => [],
    ownClips: () => ownClips.map(name => ({ name, duration: 1 })),
    state: () => ({ playing: false, at: 0, duration }),
    show: vi.fn(async () => SHOWN),
    clear: vi.fn(),
    rehomed: vi.fn(),
  }
  // A test double: the window reaches only these members of the tab's world.
  return parts as typeof parts & CharacterPreview
}

const row = (id: string) => document.querySelector(`[data-sc="field:${id}"]`)
const greyed = (id: string) => row(id)?.closest('[aria-disabled="true"]') != null
const saveButton = () =>
  [...document.querySelectorAll('button')].find(
    one => one.textContent === 'Enregistrer le mouvement',
  )
const settled = () => act(async () => await new Promise(resolve => setTimeout(resolve, 0)))

function standing(preview: ReturnType<typeof fakePreview>) {
  unregister()
  unregister = registerCharacterPreview(preview)
  return preview
}

async function opened() {
  const drawn = render(<CharacterAnimationWindow path={HERO} onClose={() => {}} />)
  await settled()
  return drawn
}

const lookingAtWalk = (scale?: number) =>
  patchView(HERO, {
    rigged: true,
    source: { kind: 'library', name: 'Walk' },
    settings: { rootMotion: 'inPlace', ...(scale === undefined ? {} : { scale }) },
  })

beforeAll(() => {
  registerActions(CHARACTER_ACTIONS)
  // jsdom scrolls nothing, and a row lit is scrolled to.
  Element.prototype.scrollIntoView = () => undefined
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useCharacterViews.setState({ views: {} })
  useDialogStore.setState({ stack: [] })
  standing(fakePreview(0))
})

afterEach(() => {
  unregister()
  unregister = () => {}
})

describe('choosing a motion', () => {
  it('plays with no wait on the model’s materials, which never come while one plays', async () => {
    const preview = standing(fakePreview(2))

    await lookAt(HERO, { kind: 'library', name: 'Walk' })

    expect(preview.show).toHaveBeenCalledOnce()
  })

  it('plays on one click', async () => {
    const preview = standing(fakePreview(2, ['Open']))
    patchView(HERO, { rigged: false, ownClips: OPEN })
    await opened()

    fireEvent.click(await screen.findByText('Open'))

    await waitFor(() => expect(preview.show).toHaveBeenCalledOnce())
  })

  it('keeps lit the motion that plays, whoever chose it, and says while it loads', async () => {
    standing(fakePreview(2, ['Open', 'Shut']))
    patchView(HERO, {
      rigged: false,
      ownClips: [...OPEN, { name: 'Shut', duration: 1 }],
      source: { kind: 'own', name: 'Shut' },
      status: 'loading',
    })
    await opened()

    const shut = (await screen.findByText('Shut')).closest('[role="option"]')
    await waitFor(() => expect(shut?.getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByText('Lecture et adaptation du mouvement…')).toBeTruthy()
  })

  it('is refused for a motion made for a skeleton, on a model with none', async () => {
    standing(fakePreview(0, [], 0))

    await expect(lookAt(HERO, { kind: 'library', name: 'Walk' })).rejects.toThrow(/no skeleton/)
  })
})

describe('opening the window', () => {
  const opening = () => runAction('character.openAnimation', { model: HERO })

  it('is refused for a model with nothing to play', async () => {
    standing(fakePreview(0, [], 0))

    expect((await opening()).ok).toBe(false)
    expect(useDialogStore.getState().stack).toEqual([])
  })

  it('is open to a model with no skeleton that has clips of its own', async () => {
    standing(fakePreview(1, ['Open'], 0))

    expect((await opening()).ok).toBe(true)
    expect(useDialogStore.getState().stack).toMatchObject([
      { kind: 'characterAnimation', path: HERO },
    ])
  })

  it('stays one window when asked again', async () => {
    standing(fakePreview(1, ['Open'], 0))

    await opening()
    await opening()

    expect(useDialogStore.getState().stack).toHaveLength(1)
  })
})

describe('the view', () => {
  it('borrows the tab’s canvas, whole model in view, and gives it back', async () => {
    const preview = standing(fakePreview(2))
    const { unmount } = await opened()

    expect(preview.canvas.closest('[role="dialog"]')).not.toBeNull()
    expect(preview.rehomed).toHaveBeenCalledOnce()

    unmount()

    expect(preview.canvas.parentElement).toBe(preview.home)
    expect(preview.rehomed).toHaveBeenCalledTimes(2)
  })

  it('gives the canvas back to a tab that is only behind another', async () => {
    const preview = standing(fakePreview(2))
    const { unmount } = await opened()

    preview.home.remove()
    unmount()

    expect(preview.canvas.parentElement).toBe(preview.home)
    expect(preview.rehomed).toHaveBeenCalledOnce()
  })

  it('leaves nothing playing behind it once closed', async () => {
    const preview = standing(fakePreview(2))
    lookingAtWalk()
    await runAction('character.openAnimation', { model: HERO })
    render(<Dialogs />)
    await screen.findByRole('dialog')
    await settled()

    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))

    expect(preview.clear).toHaveBeenCalledOnce()
    expect(useDialogStore.getState().stack).toEqual([])
    expect(useCharacterViews.getState().views[HERO]?.source).toBeNull()
  })

  it('closes with its tab, and opens no tab again by reading the motion', async () => {
    const preview = standing(fakePreview(2))
    lookingAtWalk()
    await runAction('character.openAnimation', { model: HERO })
    render(<Dialogs />)
    await screen.findByRole('dialog')
    await settled()

    preview.home.remove()
    unregister()
    unregister = () => {}
    await settled()

    expect(useDialogStore.getState().stack).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(preview.rehomed).toHaveBeenCalledOnce()
  })
})

describe('the fitting of a motion to the skeleton', () => {
  it('greys the hand-set scale while the automatic one is on', async () => {
    lookingAtWalk()
    await opened()

    expect(greyed('character.scale')).toBe(true)
    expect(row('character.scale')?.getAttribute('data-tooltip-content')).toMatch(
      /^Désactivez d’abord « Taille auto »/,
    )
  })

  it('takes the scale once the automatic one is off', async () => {
    lookingAtWalk(1.2)
    await opened()

    expect(greyed('character.scale')).toBe(false)
  })
})

describe('the transport', () => {
  it('greys the save and the position while the motion has no length yet', async () => {
    lookingAtWalk()
    await opened()

    expect(greyed('character.position')).toBe(true)
    const save = saveButton()
    expect(save?.getAttribute('aria-disabled')).toBe('true')
    expect(save?.getAttribute('data-tooltip-content')).toMatch(/^Attendez/)
  })

  it('takes the position back once the motion has a length', async () => {
    standing(fakePreview(2))
    lookingAtWalk()
    await opened()

    expect(greyed('character.position')).toBe(false)
  })
})

describe('a character with no motion chosen, or one of its own', () => {
  const ROWS = ['character.rootMotion', 'character.autoScale', 'character.scale', 'character.name']

  it('has no transport yet, and greys the fitting, saying to choose a motion', async () => {
    patchView(HERO, { rigged: true })
    await opened()

    expect(row('character.position')).toBeNull()
    for (const id of ROWS) expect(greyed(id), id).toBe(true)
    expect(saveButton()?.getAttribute('data-tooltip-content')).toMatch(/^Choisissez d’abord/)
  })

  it('greys the fitting of a clip of its own, which plays as it is', async () => {
    standing(fakePreview(2))
    patchView(HERO, { rigged: true, source: { kind: 'own', name: 'Idle' } })
    await opened()

    expect(greyed('character.position')).toBe(false)
    for (const id of ROWS) expect(greyed(id), id).toBe(true)
    expect(row('character.name')?.getAttribute('data-tooltip-content')).toContain('autre squelette')
  })
})

describe('a model with no skeleton', () => {
  it('offers its own clips, nowhere else to look, and nothing to adapt', async () => {
    standing(fakePreview(2, ['Open']))
    patchView(HERO, { rigged: false, ownClips: OPEN })
    await opened()

    expect(await screen.findByText('Open')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Autre modèle' })).toBeNull()
    expect(row('character.scale')).toBeNull()
  })
})

describe('the clips of another model', () => {
  async function onOtherModel() {
    patchView(HERO, { rigged: true })
    await opened()
    fireEvent.click(screen.getByRole('tab', { name: 'Autre modèle' }))
  }

  it('says so when the project holds no other compiled model, with no menu of one choice', async () => {
    await onOtherModel()

    expect(await screen.findByText('Aucun autre modèle compilé dans ce projet.')).toBeTruthy()
    expect(row('character.otherModel')).toBeNull()
  })

  it('offers the menu once another compiled model is in the project', async () => {
    const fs = memoryFileSystem()
    await writeJson(fs, 'Models/Other/native/full/manifest.json', {})
    useProjectStore.setState({ fs })

    await onOtherModel()

    await waitFor(() => expect(row('character.otherModel')).not.toBeNull())
    expect(screen.queryByText('Aucun autre modèle compilé dans ce projet.')).toBeNull()
    // Its list offers the model, named by its folder as the Content Browser names it.
    const field = row('character.otherModel')
    if (field) fireEvent.click(field)
    expect(await screen.findByRole('menuitemradio', { name: 'Other' })).toBeTruthy()
  })
})
