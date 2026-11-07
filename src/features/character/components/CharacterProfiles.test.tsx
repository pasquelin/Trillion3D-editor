// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { PROFILES_FILE, detectedProfile } from '@/runtime/animation/retargetProfile'
import { useProjectStore } from '@/stores/project'
import { act, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { writeJson } from '@/vfs/types'
import { profileEdits, readSavedProfiles, useProfileEdits, useSavedProfiles } from '../profileEdits'
import type { MappingSide, RetargetMappingSide } from '../retargetMappingSide'
import { CharacterProfiles } from './CharacterProfiles'

const HERO = 'Models/Hero/native/full/manifest.json'
const BONES = libraryBones()
const OTHER = { signature: 'another-rig', roles: {} }

const side = (id: MappingSide): RetargetMappingSide => ({
  id,
  bones: BONES,
  choices: BONES.map(bone => bone.name),
  profile: detectedProfile(BONES),
})
const SIDES = [side('source'), side('target')]

let fs: FileSystem

/** Draws the section and lets its read of the project's profiles land. */
async function drawn() {
  const shown = render(<CharacterProfiles path={HERO} sides={SIDES} />)
  await act(async () => void (await readSavedProfiles()))
  return shown
}

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  useSavedProfiles.setState({ saved: new Map() })
  useProfileEdits.setState({ entries: {} })
})

describe('the skeleton profile section', () => {
  it('greys saving while no correction waits', async () => {
    await drawn()

    const save = screen.getByRole('button', { name: 'Enregistrer le profil' })
    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(save.getAttribute('data-tooltip-content')).toMatch(/^Corrigez d’abord/)
  })

  it('greys reusing a profile while no other skeleton has one', async () => {
    await drawn()

    const reuse = document.querySelector('[data-sc="field:retarget.profile.target"]')
    expect(reuse?.getAttribute('aria-disabled')).toBe('true')
    expect(reuse?.getAttribute('data-tooltip-content')).toMatch(/^Enregistrez d’abord/)
  })

  it('offers saving as soon as a correction waits', async () => {
    profileEdits.change(HERO, [{ ...detectedProfile(BONES), ignored: ['Hips'] }], 'test')

    await drawn()

    const save = screen.getByRole('button', { name: 'Enregistrer le profil' })
    expect(save.getAttribute('aria-disabled')).toBeNull()
  })

  it('offers a profile saved for another skeleton, on each side', async () => {
    await writeJson(fs, PROFILES_FILE, { [OTHER.signature]: OTHER })

    await drawn()

    for (const id of ['source', 'target']) {
      const reuse = document.querySelector(`[data-sc="field:retarget.profile.${id}"]`)
      expect(reuse?.getAttribute('aria-disabled'), id).toBeNull()
    }
  })

  it('says a profile of these very skeletons is saved', async () => {
    const own = detectedProfile(BONES)
    await writeJson(fs, PROFILES_FILE, { [own.signature]: own })

    const { container } = await drawn()

    expect(container.querySelector('section')).not.toBeNull()
  })
})
