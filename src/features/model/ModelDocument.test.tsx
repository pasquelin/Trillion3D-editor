// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { ModelDocument } from './ModelDocument'

const { compiledModelOf } = vi.hoisted(() => ({ compiledModelOf: vi.fn() }))

vi.mock('@/features/compile/compiledModelOf', () => ({ compiledModelOf }))

beforeEach(() => {
  compiledModelOf.mockReset()
})

describe('a model on its tab', () => {
  it('says it is compiling while the engine has nothing to draw yet', () => {
    compiledModelOf.mockReturnValue(new Promise(() => {}))
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(screen.getByText(i18n.t('documents.model.compiling'))).toBeInTheDocument()
    expect(compiledModelOf).toHaveBeenCalledWith('Models/Chest.glb')
  })

  it.each([
    ['it did not compile', () => Promise.resolve(null)],
    ['the compile could not start', () => Promise.reject(new Error('no compiler'))],
  ])('says so when %s', async (_case, answer) => {
    compiledModelOf.mockImplementation(answer)
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(await screen.findByText(i18n.t('documents.model.notCompiled'))).toBeInTheDocument()
  })

  it('draws the compiled model, its bar offering to frame it', async () => {
    compiledModelOf.mockResolvedValue('Models/Chest/native/full/manifest.json')
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(
      await screen.findByRole('button', { name: i18n.t('character.document.frame') }),
    ).toBeInTheDocument()
    // jsdom has no WebGPU: the stage says what stands in the way, not that the model failed.
    expect(screen.getByRole('status')).toHaveTextContent(i18n.t('character.document.unsupported'))
  })
})
