import { describe, expect, it } from 'vitest'
import { fileOfDocument, modelImageOf, modelImagePath, modelImageTitle } from './modelImage'

describe("an image a model carries, as a document's path", () => {
  it('names the model, the index and the kind, and reads back the same', () => {
    const path = modelImagePath('Models/Car.glb', 2, 'image/jpeg')

    expect(path).toBe('Models/Car.glb#images/2.jpg')
    expect(modelImageOf(path)).toEqual({ model: 'Models/Car.glb', index: 2, mime: 'image/jpeg' })
    expect(modelImageOf('Models/Car.glb#images/2.JPEG')?.mime).toBe('image/jpeg')
  })

  it('gives an unknown kind an extension no picture has', () => {
    expect(modelImagePath('Car.gltf', 0, null)).toBe('Car.gltf#images/0.bin')
    expect(modelImageOf('Car.gltf#images/0.bin')?.mime).toBeNull()
  })

  it('is no other path: a picture, a file named with a #, a model with no image', () => {
    expect(modelImageOf('Textures/Wall.png')).toBeNull()
    expect(modelImageOf('Textures/Wall#images/0.png')).toBeNull()
    expect(modelImageOf('Models/Car.glb')).toBeNull()
  })

  it('stands in its model: the file it is held in, its title', () => {
    const path = 'Models/Car.glb#images/2.png'

    expect(fileOfDocument(path)).toBe('Models/Car.glb')
    expect(fileOfDocument('Textures/Wall.png')).toBe('Textures/Wall.png')
    expect(modelImageTitle(path)).toBe('Car.glb › 2')
  })
})
