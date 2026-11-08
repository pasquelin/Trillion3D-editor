// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLevelStore } from '@/stores/level'
import { ModelObjectDetails } from './ModelObjectDetails'
import type { Options } from './hlodModel'
import { ALWAYS } from './loadingDistances'
import type { ModelObject } from './sourceObjects'
import { CompileWindowStart } from './CompileWindowStart'

vi.mock('@/hooks/useFilesSettled', () => ({ useFilesSettled: () => undefined }))

const tip = (element: Element | null) => element?.getAttribute('data-tooltip-content')

/** What greys a field: the state and its sentence, on the control or on what holds it. */
const greyedWith = (control: Element, sentence: string) => {
  const held = control.closest('[aria-disabled="true"]')
  expect(held).not.toBeNull()
  expect(tip(held)).toBe(sentence)
}

describe('the Compilation window', () => {
  beforeEach(() => useLevelStore.setState({ level: null }))
  afterEach(() => vi.restoreAllMocks())

  it('Compiler waits on a model, and says so', () => {
    render(<CompileWindowStart blocked={null} />)
    const button = screen.getByRole('button', { name: 'Compiler' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(tip(button)).toBe('Ajoutez d’abord un modèle au projet.')
  })

  it('Compiler says the banner’s reason when the page cannot compile', () => {
    render(<CompileWindowStart blocked="Ce navigateur ne compile pas." />)
    expect(tip(screen.getByRole('button', { name: 'Compiler' }))).toBe(
      'Ce navigateur ne compile pas.',
    )
  })

  it('« Placer dans la scène » waits on an open scene', () => {
    render(<CompileWindowStart blocked={null} />)
    greyedWith(screen.getByRole('checkbox'), 'Ouvrez d’abord une scène.')
  })
})

describe('an object of a model', () => {
  const node = { mesh: true, name: 'Arbre', namesakes: 1, index: 0 } as ModelObject // what this view reads

  it('its loading waits on the model streaming: `grid.streams` is read first', () => {
    render(<ModelObjectDetails model="m" node={node} effective={{ partitionGrid: false }} />)
    const loading = document.querySelector('[data-sc$="compile.object.loading"]')
    if (!loading) throw new Error('No such field')
    greyedWith(loading, 'Rétablissez d’abord le chargement par zones.')
  })

  it('reads an object kept out of every grid as « Toujours chargé »', () => {
    const effective: Options = {
      objectSettings: { objects: [{ match: 'Arbre', spatiallyLoaded: false }] },
    }
    render(<ModelObjectDetails model="m" node={node} effective={effective} />)
    const [loading] = screen.getAllByRole('combobox')
    expect(loading).toHaveValue(ALWAYS)
  })

  it('« Garder tel quel » waits on « Dans le HLOD »', () => {
    const effective: Options = {
      hlod: { levels: 2 },
      objectSettings: { objects: [{ match: 'Arbre', hlodInclude: false }] },
    }
    render(<ModelObjectDetails model="m" node={node} effective={effective} />)
    const keep = document.querySelector('[data-sc$="compile.object.keepAsInstance"]')
    if (!keep) throw new Error('No such field')
    greyedWith(keep, 'Activez d’abord « Dans le HLOD ».')
  })
})
