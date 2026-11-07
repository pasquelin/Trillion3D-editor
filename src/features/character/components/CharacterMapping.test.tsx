// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { detectedProfile } from '@/runtime/animation/retargetProfile'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import type { MappingSide, RetargetMappingSide } from '../retargetMappingSide'
import { CharacterMapping } from './CharacterMapping'

const HERO = 'Models/Hero/native/full/manifest.json'
const BONES = libraryBones()

const side = (id: MappingSide, roles?: RetargetMappingSide['profile']['roles']) => ({
  id,
  bones: BONES,
  choices: BONES.map(bone => bone.name),
  profile: { ...detectedProfile(BONES), ...(roles ? { roles } : {}) },
})

/** The section starts folded: the test opens it as a person would. */
function autoOf(target: RetargetMappingSide) {
  render(<CharacterMapping path={HERO} source={side('source')} target={target} locked={[]} />)
  fireEvent.click(screen.getByRole('button', { name: /Correspondance des os/ }))
  return screen.getByRole('button', { name: 'Auto' })
}

describe('« Auto » in the bone mapping', () => {
  it('is greyed while the names have nothing left to give', () => {
    const auto = autoOf(side('target'))

    expect(auto.getAttribute('aria-disabled')).toBe('true')
    expect(auto.getAttribute('data-tooltip-content')).toMatch(/^Déverrouillez d’abord/)
  })

  it('is offered once a role is free', () => {
    const auto = autoOf(side('target', {}))

    expect(auto.getAttribute('aria-disabled')).toBeNull()
  })
})
