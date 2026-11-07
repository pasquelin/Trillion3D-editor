// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import { patchView, useCharacterViews } from '../characterDocs'
import { CharacterNotifies } from './CharacterNotifies'

const HERO = 'Models/Hero/native/full/manifest.json'

const addButton = () => screen.getByRole('button', { name: /Ajouter un évènement/ })

beforeEach(() => useCharacterViews.setState({ views: {} }))

describe('the events of a motion', () => {
  it('greys adding one while no motion is chosen, saying to choose one', () => {
    render(<CharacterNotifies path={HERO} />)

    expect(addButton().getAttribute('aria-disabled')).toBe('true')
    expect(addButton().getAttribute('data-tooltip-content')).toMatch(/^Choisissez d’abord/)
  })

  it('greys adding one on a motion with no file, saying to save it first', () => {
    patchView(HERO, { source: { kind: 'library', name: 'Walk' } })

    render(<CharacterNotifies path={HERO} />)

    expect(addButton().getAttribute('aria-disabled')).toBe('true')
    expect(addButton().getAttribute('data-tooltip-content')).toMatch(/enregistrez d’abord/)
  })
})
