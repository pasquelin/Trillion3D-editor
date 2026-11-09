import { describe, expect, it } from 'vitest'
import { field } from '@/helpers/dynamicForm-fixtures'
import { availableInputsOf, sourcesFor, type GenerationInput } from './generationInputs'

const offered = (role: GenerationInput['role'], path: string): GenerationInput => ({
  role,
  kind: 'image',
  path,
  label: path,
  origin: 'picture',
})

const PICTURE = offered('source', '.ai/Wall regenerate.png')
const MASK = offered('mask', '.ai/Wall regenerate mask.png')

describe('what the panel pours into a model’s fields', () => {
  // As an inpainting model publishes them: a reference first, the picture, then the mask of it.
  const reference = field({ key: 'reference', kind: 'image' })
  const image = field({ key: 'image', kind: 'image' })
  const mask = field({ key: 'mask', kind: 'image', maskFrom: 'image' })

  it('hands a model edit’s picture to the field its mask masks, and the mask to the mask', () => {
    expect(sourcesFor([reference, image, mask], [PICTURE, MASK])).toEqual({
      image: 'project:.ai/Wall regenerate.png',
      mask: 'project:.ai/Wall regenerate mask.png',
    })
  })

  it('never fills a mask with a picked picture, and a picked picture follows the edit’s', () => {
    const picked: GenerationInput = { ...PICTURE, path: 'Images/ref.png', origin: 'explorer' }
    expect(sourcesFor([reference, image, mask], [picked])).toEqual({
      image: 'project:Images/ref.png',
    })
    expect(sourcesFor([reference, image, mask], [PICTURE, MASK, picked])).toEqual({
      image: 'project:.ai/Wall regenerate.png',
      mask: 'project:.ai/Wall regenerate mask.png',
      reference: 'project:Images/ref.png',
    })
  })

  it('leaves a mask nobody declares a field for out, and a repeated field takes a list', () => {
    const references = field({ key: 'references', kind: 'image', repeated: true })
    expect(sourcesFor([references], [PICTURE, MASK])).toEqual({
      references: ['project:.ai/Wall regenerate.png'],
    })
  })
})

describe('what is at hand', () => {
  it('puts what the picture in front hands over first, each file once', () => {
    const inputs = availableInputsOf({
      offered: [PICTURE, MASK],
      selectedFiles: [{ path: PICTURE.path, name: 'twice', kind: 'texture' }],
      results: [{ path: 'Images/last.png', name: 'last.png', kind: 'texture' }],
    })
    expect(inputs.map(input => [input.path, input.origin])).toEqual([
      [PICTURE.path, 'picture'],
      [MASK.path, 'picture'],
      ['Images/last.png', 'result'],
    ])
  })
})
