import { describe, expect, it } from 'vitest'
import { newMaterial, type MaterialFile } from '@/model/materialAsset'
import { blendsOwnWay } from '@/runtime/blendReading'
import { surfaceFields } from './materialSurfaceFields'

const file = (change: Partial<MaterialFile> = {}): MaterialFile => ({
  ...newMaterial(),
  ...change,
})
const properties = (blendMode: MaterialFile['properties']['blendMode']) => ({
  ...newMaterial().properties,
  blendMode,
})

describe('a material file’s base attributes', () => {
  it('grey the opacity where the blend mode does not read it, and say which to choose', () => {
    const opacity = (one: MaterialFile) =>
      surfaceFields(one).find(field => field.name === 'opacity')

    expect(opacity(file({ properties: properties('opaque') }))?.blocked).toBe(
      'details.needs.say.blendMode',
    )
    for (const mode of ['masked', 'translucent', 'additive', 'modulate'] as const)
      expect(opacity(file({ properties: properties(mode) }))?.blocked, mode).toBeUndefined()
  })

  it('show a light function its white until it names a colour, as the engine draws it', () => {
    const fields = surfaceFields(file({ domain: 'lightFunction' }))
    const emissive = fields.find(field => field.name === 'emissive')

    expect(emissive?.value).toBe('#ffffff')
    expect(emissive?.fallback).toBe('#ffffff')
    expect(fields.map(field => field.name)).toContain('emissiveIntensity')
  })

  it('keep a volume’s black, the engine’s default there', () => {
    const fields = surfaceFields(file({ domain: 'volume' }))

    expect(fields.find(field => field.name === 'emissive')?.value).toBe('#000000')
    expect(fields.find(field => field.name === 'emissiveIntensity')?.blocked).toBe(
      'details.needs.say.emissiveColor',
    )
  })

  it('leave a post-process material to its graph', () => {
    expect(surfaceFields(file({ domain: 'postProcess' }))).toEqual([])
  })
})

describe('a material file’s blend mode', () => {
  it('counts on every surface but a shadow catcher, always blended by the engine', () => {
    expect(blendsOwnWay(file())).toBe(true)
    expect(blendsOwnWay(file({ surface: { ...file().surface, kind: 'shadow' } }))).toBe(false)
  })
})
