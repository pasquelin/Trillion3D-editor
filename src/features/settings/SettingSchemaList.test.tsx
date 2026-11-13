// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render } from '@/testing/library-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { useSettingsDraft } from '@/stores/settingsDraft'
import type { FieldRun } from './search'
import { SettingSchemaList } from './SettingSchemaList'

const FIELDS: Record<string, FieldSchema> = {
  wide: { type: 'integer', minimum: 0, maximum: 100000, default: 2 },
  grid: { type: 'object', properties: { size: { type: 'number' } }, default: { size: 4 } },
  wind: { type: 'array', items: { type: 'number' }, minItems: 3, default: [1, 2, 3] },
  cone: { type: 'number', unit: 'radians', minimum: 0, maximum: Math.PI, default: Math.PI / 6 },
}

const controlOf = (name: string) => {
  const control = document.getElementById(`setting-engine.project.${name}`)
  if (!control) throw new Error(`no control for ${name}`)
  return control
}

const RUN: FieldRun = {
  id: 'world',
  scope: 'world',
  source: 'settings',
  section: 'world',
  fields: FIELDS,
}

const draw = () => render(<SettingSchemaList run={RUN} scope="project" />)

afterEach(() => useSettingsDraft.getState().cancel())

describe('a settings line’s control', () => {
  it('slides a bounded number, however many notches it holds', () => {
    draw()
    expect(controlOf('wide').getAttribute('type')).toBe('range')
  })

  it('writes a field holding fields, and a list of numbers, as JSON', () => {
    draw()
    expect(controlOf('grid')).toHaveProperty('value', '{"size":4}')
    expect(controlOf('wind')).toHaveProperty('value', '[1,2,3]')
  })

  it('shows an angle the engine counts in radians in degrees, its ends too', () => {
    draw()
    const cone = controlOf('cone')
    expect(cone).toHaveProperty('value', '30')
    expect(Number(cone.getAttribute('max'))).toBeCloseTo(180)
  })

  it('stages an angle moved in degrees as the engine counts it, in radians', () => {
    draw()
    fireEvent.change(controlOf('cone'), { target: { value: '90' } })
    const staged = Object.values(useSettingsDraft.getState().staged)
    expect(staged.map(entry => entry.value)).toEqual([expect.closeTo(Math.PI / 2)])
  })
})
