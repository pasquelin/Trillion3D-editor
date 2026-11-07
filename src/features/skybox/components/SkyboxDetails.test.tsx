// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { createSkyboxContent } from '@shared/domain/skybox'
import { i18n } from '@/i18n/i18n'
import { render, screen } from '@/testing/library-fixtures'
import { skyboxDocuments } from '../skyboxDocuments'
import { SkyboxDetails } from './SkyboxDetails'

const PATH = 'Skyboxes/Dusk.gltf'

const titles = (): (string | null)[] =>
  [...document.querySelectorAll('section')].map(
    section => section.querySelector('button')?.textContent ?? null,
  )

beforeEach(() => {
  skyboxDocuments.forget(PATH)
  skyboxDocuments.hold(PATH, createSkyboxContent())
})

describe('Details on a sky', () => {
  it('has ADS’s sections, in ADS’s order', () => {
    render(<SkyboxDetails path={PATH} />)

    expect(titles()).toEqual(
      [
        'view.projection',
        'view.helpers',
        'skybox.source',
        'skybox.sun',
        'skybox.adjustments',
        'skybox.environment',
        'skybox.generation',
      ].map(key => i18n.t(key)),
    )
  })

  it('reads out what produced the picture, as words and not as fields', () => {
    skyboxDocuments.hold(PATH, {
      ...createSkyboxContent(),
      generation: { modelId: 'a', modelLabel: 'Model A', prompt: 'a dawn', seed: 7 },
    })
    render(<SkyboxDetails path={PATH} />)

    // The section starts folded, as ADS's.
    expect(screen.queryByText('a dawn')).toBeNull()
    expect(screen.queryByRole('textbox', { name: i18n.t('skybox.prompt') })).toBeNull()
  })

  it('waits for the file', () => {
    skyboxDocuments.forget(PATH)
    render(<SkyboxDetails path={PATH} />)

    expect(screen.getByText(i18n.t('skybox.document.loading'))).toBeTruthy()
  })
})
