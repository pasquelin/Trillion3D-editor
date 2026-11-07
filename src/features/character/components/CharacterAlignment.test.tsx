// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { detectedProfile } from '@/runtime/animation/retargetProfile'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import type { RetargetMappingSide } from '../retargetMappingSide'
import { CharacterAlignment } from './CharacterAlignment'

const HERO = 'Models/Hero/native/full/manifest.json'
const BONES = libraryBones()
const still = { x: 0, y: 0, z: 0 }

const side = (restPose?: RetargetMappingSide['profile']['restPose']): RetargetMappingSide => ({
  id: 'target',
  bones: BONES,
  choices: BONES.map(bone => bone.name),
  profile: { ...detectedProfile(BONES), ...(restPose ? { restPose } : {}) },
})

/** The section starts folded: the test opens it as a person would. */
function opened(at: RetargetMappingSide) {
  render(<CharacterAlignment path={HERO} side={at} other={side()} />)
  fireEvent.click(screen.getByRole('button', { name: /Pose de référence personnage/ }))
}

const posed = (rotation = still) => ({ position: still, rotation, scale: { x: 1, y: 1, z: 1 } })

describe('a reference pose', () => {
  it('greys « Rétablir la pose du fichier » while the pose is the file’s', () => {
    opened(side())

    const reset = screen.getByRole('button', { name: 'Rétablir la pose du fichier' })
    expect(reset.getAttribute('aria-disabled')).toBe('true')
    expect(reset.getAttribute('data-tooltip-content')).toMatch(/^Tournez d’abord/)
  })

  it('offers it once a bone is turned', () => {
    opened(side({ Hips: posed() }))

    const reset = screen.getByRole('button', { name: 'Rétablir la pose du fichier' })
    expect(reset.getAttribute('aria-disabled')).toBeNull()
  })

  it('greys « Aligner les membres » while the limbs already point as the other’s do', () => {
    opened(side())

    const align = screen.getByRole('button', { name: 'Aligner les membres' })
    expect(align.getAttribute('aria-disabled')).toBe('true')
    expect(align.getAttribute('data-tooltip-content')).toMatch(/^Tournez d’abord/)
  })

  it('offers it once a limb points elsewhere', () => {
    opened(side({ LeftUpperArm: posed({ x: 1, y: 0, z: 0 }) }))

    const align = screen.getByRole('button', { name: 'Aligner les membres' })
    expect(align.getAttribute('aria-disabled')).toBeNull()
  })
})
