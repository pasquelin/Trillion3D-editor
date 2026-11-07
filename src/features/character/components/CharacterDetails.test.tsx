// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { useProjectStore } from '@/stores/project'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { writeJson } from '@/vfs/types'
import { patchView, registerCharacterPreview, useCharacterViews } from '../characterDocs'
import type { CharacterPreview } from '../characterPreview'
import { CharacterDetails } from './CharacterDetails'

const HERO = 'Models/Hero/native/full/manifest.json'
const BONES = libraryBones()
let unregister = () => {}

/** The tab's world, as its Details read it: a skeleton, no clip of its own, a still look. */
function fakePreview(duration: number): CharacterPreview {
  const preview = {
    manifest: HERO,
    ready: Promise.resolve(),
    skeleton: () => BONES,
    ownClips: () => [],
    state: () => ({ playing: false, at: 0, duration }),
  }
  // A test double: the Details reach only these members of the tab's world.
  return preview as unknown as CharacterPreview
}

const row = (id: string) => document.querySelector(`[data-sc="field:${id}"]`)
const greyed = (id: string) => row(id)?.closest('[aria-disabled="true"]') != null
const saveButton = () =>
  [...document.querySelectorAll('button')].find(
    one => one.textContent === 'Enregistrer le mouvement',
  )

/** Draws the Details of a library motion looked at, and lets the preview's first read land. */
async function drawn(scale?: number) {
  patchView(HERO, {
    source: { kind: 'library', name: 'Walk' },
    settings: { rootMotion: 'inPlace', ...(scale === undefined ? {} : { scale }) },
  })
  render(<CharacterDetails path={HERO} />)
  await act(async () => await new Promise(resolve => setTimeout(resolve, 0)))
}

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useCharacterViews.setState({ views: {} })
  unregister = registerCharacterPreview(fakePreview(0))
})

afterEach(() => unregister())

describe('the fitting of a motion to the skeleton', () => {
  it('greys the hand-set scale while the automatic one is on', async () => {
    await drawn()

    expect(greyed('character.scale')).toBe(true)
    expect(row('character.scale')?.getAttribute('data-tooltip-content')).toMatch(
      /^Désactivez d’abord « Taille auto »/,
    )
  })

  it('takes the scale once the automatic one is off', async () => {
    await drawn(1.2)

    expect(greyed('character.scale')).toBe(false)
  })
})

describe('the preview of a motion', () => {
  it('greys the save and the position while the motion has no length yet', async () => {
    await drawn()

    expect(greyed('character.position')).toBe(true)
    const save = saveButton()
    expect(save?.getAttribute('aria-disabled')).toBe('true')
    expect(save?.getAttribute('data-tooltip-content')).toMatch(/^Attendez/)
  })

  it('takes the position back once the motion has a length', async () => {
    unregister()
    unregister = registerCharacterPreview(fakePreview(2))

    await drawn()

    expect(greyed('character.position')).toBe(false)
  })
})

describe('a character with no motion chosen, or one of its own', () => {
  const ROWS = ['character.rootMotion', 'character.autoScale', 'character.scale', 'character.name']

  it('greys the transport and the fitting, saying to choose a motion', async () => {
    render(<CharacterDetails path={HERO} />)
    await act(async () => await new Promise(resolve => setTimeout(resolve, 0)))

    expect(greyed('character.position')).toBe(true)
    for (const id of ROWS) expect(greyed(id), id).toBe(true)
    const replay = screen.getByRole('button', { name: /Rejouer depuis le début/ })
    expect(replay.getAttribute('aria-disabled')).toBe('true')
    expect(saveButton()?.getAttribute('data-tooltip-content')).toMatch(/^Choisissez d’abord/)
  })

  it('greys the fitting of a clip of its own, which plays as it is', async () => {
    unregister()
    unregister = registerCharacterPreview(fakePreview(2))
    patchView(HERO, { source: { kind: 'own', name: 'Idle' } })

    render(<CharacterDetails path={HERO} />)
    await act(async () => await new Promise(resolve => setTimeout(resolve, 0)))

    expect(greyed('character.position')).toBe(false)
    for (const id of ROWS) expect(greyed(id), id).toBe(true)
    expect(row('character.name')?.getAttribute('data-tooltip-content')).toContain('autre squelette')
  })
})

describe('the clips of another model', () => {
  it('says so when the project holds no other compiled model, with no menu of one choice', async () => {
    render(<CharacterDetails path={HERO} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Autre modèle' }))

    expect(await screen.findByText('Aucun autre modèle compilé dans ce projet.')).toBeTruthy()
    expect(row('character.otherModel')).toBeNull()
  })

  it('offers the menu once another compiled model is in the project', async () => {
    const fs = memoryFileSystem()
    await writeJson(fs, 'Models/Other/native/full/manifest.json', {})
    useProjectStore.setState({ fs })

    render(<CharacterDetails path={HERO} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Autre modèle' }))

    await waitFor(() => expect(row('character.otherModel')?.textContent).toContain('Other'))
    expect(screen.queryByText('Aucun autre modèle compilé dans ce projet.')).toBeNull()
  })
})
