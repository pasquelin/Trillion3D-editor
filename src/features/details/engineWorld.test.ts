import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schema from '../../../public/engine/schema.json'
import { worldFacts } from './engineWorld'

// `as`: the generated file, which `EngineSchema` describes.
const facts = (sky: Parameters<typeof worldFacts>[2]) =>
  worldFacts(schema as unknown as EngineSchema, {}, sky)

describe('what the level’s sky holds', () => {
  it('counts a part left unnamed as on, as the engine reads it', () => {
    const open = facts({ atmosphere: { skyLuminanceFactor: 2 } })

    expect(open.skyHas('atmosphere')).toBe(true)
    expect(open.skyHas('sun')).toBe(true)
    expect(open.skyHas('heightFog')).toBe(true)
  })

  it('counts a part named off as off', () => {
    expect(facts({ sun: false }).skyHas('sun')).toBe(false)
  })

  it('reads a sky said in one word', () => {
    expect(facts(true).skyHas('clouds')).toBe(true)
    expect(facts(false).skyHas('clouds')).toBe(false)
  })

  it('still takes the clouds off without the air', () => {
    expect(facts({ atmosphere: false }).skyHas('clouds')).toBe(false)
  })
})
