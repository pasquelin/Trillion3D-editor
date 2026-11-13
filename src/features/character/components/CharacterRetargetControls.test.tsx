// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { render, screen } from '@/testing/library-fixtures'
import { CharacterRetargetSettings } from './CharacterRetargetControls'

describe('the retarget settings', () => {
  // One choice, one wording: a transfer's root motion and an animation graph state's.
  it('name the root motion in the animation graph’s words', () => {
    render(<CharacterRetargetSettings path="Models/Hero.glb" />)

    const row = screen.getByRole('combobox', { name: i18n.t('inspector.clipRootMotion') })
    const words = [...row.querySelectorAll('option')].map(one => one.textContent)
    expect(words).toEqual([
      i18n.t('inspector.rootMotion_inPlace'),
      i18n.t('inspector.rootMotion_travel'),
    ])
  })
})
