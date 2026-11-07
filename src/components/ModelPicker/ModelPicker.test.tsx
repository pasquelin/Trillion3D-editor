// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { ModelSummary } from '@shared/domain/model'
import { ModelPicker } from './ModelPicker'

/**
 * Ported from AI Desktop Studio's `ModelPicker.test.tsx`. What stayed behind: the local and
 * installed facets and the host's promotion word — every model of the editor runs in a cloud, and
 * the pixel-art promotion is not part of it.
 */
const model = (over: Partial<ModelSummary> & { id: string }): ModelSummary => ({
  name: over.id,
  family: 'image',
  runsOn: 'scenario',
  capabilities: ['txt2img'],
  tags: [],
  ...over,
})

const MODELS: readonly ModelSummary[] = [
  model({ id: 'flux', name: 'Flux' }),
  model({ id: 'sana', name: 'Sana 600M', requiredPlanLevel: 50 }),
  model({ id: 'sdxl', name: 'SDXL' }),
]

function open(over: Partial<Parameters<typeof ModelPicker>[0]> = {}) {
  const onChange = vi.fn()
  render(
    <ModelPicker
      models={MODELS}
      value="flux"
      onChange={onChange}
      emptyLabel="Choisir un modèle"
      {...over}
    />,
  )

  return { onChange }
}

describe('the model in use', () => {
  it('is what the closed control names', () => {
    open()

    expect(screen.getByRole('button', { name: /Flux/ })).toBeInTheDocument()
  })

  // The panel says what stands in the way rather than letting a click end in a 403.
  it('says so when nothing serves the employment yet', () => {
    open({ value: null })

    expect(screen.getByRole('button', { name: 'Choisir un modèle' })).toBeInTheDocument()
  })

  // The picker holds the head of the catalogue only: a model past it still has a name.
  it('is named by the host when it is not in the page the picker holds', () => {
    open({ value: 'elsewhere', valueLabel: 'Flux Pro' })

    expect(screen.getByRole('button', { name: /Flux Pro/ })).toBeInTheDocument()
  })
})

// A `<button>` is labelable: the word above it has to open the list, or the name is decoration.
it('lets a label above it bind to the control', () => {
  render(
    <>
      <label htmlFor="picker">Modèle</label>
      <ModelPicker
        id="picker"
        models={MODELS}
        value="flux"
        onChange={vi.fn()}
        emptyLabel="Choisir un modèle"
      />
    </>,
  )

  expect(screen.getByLabelText('Modèle')).toBe(screen.getByRole('button', { name: /Flux/ }))
})

describe('the pictures it will need', () => {
  // 🛑 Measured on screen: the round trip is ~830ms, and asking on OPEN drew 54 empty plates of
  // 61 for the whole of it. Asked for while the flyout is still closed, or a person never sees one.
  it('are asked for before the flyout is ever opened', () => {
    const onVisible = vi.fn()
    open({ onVisible })

    expect(onVisible.mock.calls.at(-1)?.[0].map((one: ModelSummary) => one.id)).toEqual([
      'flux',
      'sana',
      'sdxl',
    ])
  })
})

describe('choosing another one', () => {
  /**
   * It opens a flyout rather than replacing what is around it. Choosing a model is a step of a
   * generation, not a destination — the prompt above it has to stay on screen.
   */
  it('opens a menu without taking the panel away', async () => {
    open()

    await userEvent.click(screen.getByRole('button', { name: /Flux/ }))

    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem')).toHaveLength(MODELS.length)
  })

  it('answers with the model that was picked', async () => {
    const { onChange } = open()

    await userEvent.click(screen.getByRole('button', { name: /Flux/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /SDXL/ }))

    expect(onChange).toHaveBeenCalledWith('sdxl')
  })

  it('closes once one is picked', async () => {
    open()

    await userEvent.click(screen.getByRole('button', { name: /Flux/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /SDXL/ }))

    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('narrowing the list', () => {
  it('keeps only what the search names', async () => {
    open()

    await userEvent.click(screen.getByRole('button', { name: /Flux/ }))
    await userEvent.type(screen.getByRole('searchbox'), 'sana')

    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  })

  it('says so when the narrowing matches nothing', async () => {
    open()

    await userEvent.click(screen.getByRole('button', { name: /Flux/ }))
    await userEvent.type(screen.getByRole('searchbox'), 'nothing of the sort')

    expect(screen.queryAllByRole('menuitem')).toEqual([])
    expect(screen.getByText('Aucun résultat pour ce filtre.')).toBeInTheDocument()
  })
})

// Where a model runs is said on its row, in the cloud's own name.
it('says on each row the cloud that serves it', async () => {
  open()

  await userEvent.click(screen.getByRole('button', { name: /Flux/ }))

  expect(screen.getByRole('menuitem', { name: /SDXL/ })).toHaveTextContent('Scenario')
})

// One row at a time: a subscription that does not reach a model has to be readable before the
// click rather than after it.
it('says on the row what stands between a model and a generation', async () => {
  open({
    refusalOf: candidate =>
      candidate.requiredPlanLevel === 50
        ? { word: 'Hors abonnement', hint: 'Ce modèle n’est pas inclus dans l’abonnement.' }
        : undefined,
  })

  await userEvent.click(screen.getByRole('button', { name: /Flux/ }))

  expect(screen.getByRole('menuitem', { name: /Sana 600M/ })).toHaveTextContent('Hors abonnement')
  expect(screen.getByRole('menuitem', { name: /SDXL/ })).not.toHaveTextContent('Hors abonnement')
})
