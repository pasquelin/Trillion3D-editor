import { describe, expect, it } from 'vitest'
import { mimeTypeOfExtension, uploadMimeTypeOf } from './assetMime'

describe('uploadMimeTypeOf', () => {
  it('takes a picture, a sound, a film and a model, whatever the case of the extension', () => {
    expect(uploadMimeTypeOf('Wall.PNG')).toBe('image/png')
    expect(uploadMimeTypeOf('Step.m4a')).toBe('audio/m4a')
    expect(uploadMimeTypeOf('Intro.mp4')).toBe('video/mp4')
    expect(uploadMimeTypeOf('Car.fbx')).toBe('application/vnd.autodesk.fbx')
  })

  it("refuses the project's own files and what the table lacks, though the project serves them", () => {
    for (const name of ['level.json', 'main.ts', 'game.js', 'pages.bin', 'physics.wasm', 'notes'])
      expect(uploadMimeTypeOf(name)).toBeNull()
    expect(mimeTypeOfExtension('.json')).toBe('application/json')
  })
})
