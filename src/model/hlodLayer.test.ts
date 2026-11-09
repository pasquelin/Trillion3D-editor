import { describe, expect, it } from 'vitest'
import { HlodLayerFile, layerFileOf } from './hlodLayer'

describe('an HLOD layer file', () => {
  it('names its parent by the project’s own path, however it was written', () => {
    const layer = layerFileOf({ builder: 'merge', parent: './HLOD//Far.hlod.json' })

    expect(layer.parent).toBe('HLOD/Far.hlod.json')
  })

  it('refuses a parent above the project, as a reason rather than a throw', () => {
    const read = HlodLayerFile.safeParse({
      format: 'trillion3d.hlodLayer',
      version: 1,
      builder: 'merge',
      parent: '../Far.hlod.json',
    })

    expect(read.success).toBe(false)
  })

  it('refuses a parent that names no file once cleaned', () => {
    expect(() => layerFileOf({ builder: 'merge', parent: '.' })).toThrow()
  })
})
