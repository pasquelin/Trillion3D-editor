// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { ModelDocument } from './ModelDocument'

const { compiledModelOf, modelTabBecomesCharacter } = vi.hoisted(() => ({
  compiledModelOf: vi.fn(),
  modelTabBecomesCharacter: vi.fn(),
}))

vi.mock('@/features/compile/compiledModelOf', () => ({ compiledModelOf }))
vi.mock('@/features/shell/documents', () => ({ modelTabBecomesCharacter }))

beforeEach(() => {
  compiledModelOf.mockReset()
  modelTabBecomesCharacter.mockReset()
})

describe('a model waiting on its tab', () => {
  it('says it is compiling while the engine has nothing to draw yet', () => {
    compiledModelOf.mockReturnValue(new Promise(() => {}))
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(screen.getByText(i18n.t('documents.model.compiling'))).toBeInTheDocument()
    expect(compiledModelOf).toHaveBeenCalledWith('Models/Chest.glb')
  })

  it.each([
    ['it did not compile', () => Promise.resolve(null)],
    ['the compile could not start', () => Promise.reject(new Error('no compiler'))],
  ])('says so when %s, and stays', async (_case, answer) => {
    compiledModelOf.mockImplementation(answer)
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(await screen.findByText(i18n.t('documents.model.notCompiled'))).toBeInTheDocument()
    expect(modelTabBecomesCharacter).not.toHaveBeenCalled()
  })

  it('gives way to its character tab once compiled', async () => {
    compiledModelOf.mockResolvedValue('Models/Chest/native/full/manifest.json')
    render(<ModelDocument path="Models/Chest.glb" />)

    await waitFor(() =>
      expect(modelTabBecomesCharacter).toHaveBeenCalledWith(
        'Models/Chest.glb',
        'Models/Chest/native/full/manifest.json',
      ),
    )
  })
})
