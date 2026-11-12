import { describe, expect, it } from 'vitest'
import type { ParameterValue } from '@/model/materialAsset'
import type { MaterialParameter } from '@/model/materialParameters'
import type { WornMaterial } from './materialFiles'
import { materialHandle } from './materialHandle'

/** A worn material holding a vector parameter and a plain colour, recording what is set. */
function wornWith(parameters: MaterialParameter[]) {
  const set: [string, ParameterValue][] = []
  const worn: WornMaterial = {
    path: 'Materials/Lamp.mtlx',
    parameters: () => parameters,
    set(name, value) {
      if (!parameters.some(one => one.name === name)) throw new Error(`no parameter "${name}"`)
      set.push([name, value])
    },
    reset: () => set.push(['@reset', true]),
  }
  return { worn, set }
}

describe('self.material in a script', () => {
  it('sets a colour as its parameter holds it, and warns of a name the file lacks', () => {
    const { worn, set } = wornWith([
      { name: 'Glow', type: 'vector', value: [0, 0, 0, 0.5] },
      { name: 'color', type: 'color', value: '#ffffff' },
    ])
    const warnings: string[] = []
    const material = materialHandle(worn, text => warnings.push(text))

    material.setColor('Glow', '#ffffff')
    material.setColor('color', '#ff0000')
    material.setScalar('Missing', 1)

    expect(set).toEqual([
      ['Glow', [1, 1, 1, 0.5]],
      ['color', '#ff0000'],
    ])
    expect(warnings).toEqual(['material.setScalar("Missing"): no parameter "Missing"'])
    expect(material.parameters).toEqual(['Glow', 'color'])
    expect(material.get('color')).toBe('#ffffff')
  })

  it('sets a colour at the length of the vector parameter it paints', () => {
    const { worn, set } = wornWith([
      { name: 'Rgb', type: 'vector', value: [0, 0, 0] },
      { name: 'Pair', type: 'vector', value: [0, 0] },
    ])
    const material = materialHandle(worn, () => {})
    material.setColor('Rgb', '#ffffff')
    material.setColor('Pair', '#ffffff')
    expect(set).toEqual([
      ['Rgb', [1, 1, 1]],
      ['Pair', [1, 1]],
    ])
  })
})
