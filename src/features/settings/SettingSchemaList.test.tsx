// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { fieldWords } from './fieldWords'
import { SettingSchemaList } from './SettingSchemaList'

const FIELDS: Record<string, FieldSchema> = {
  wide: { type: 'integer', minimum: 0, maximum: 100000, default: 2 },
  grid: { type: 'object', properties: { size: { type: 'number' } }, default: { size: 4 } },
  wind: { type: 'array', items: { type: 'number' }, minItems: 3, default: [1, 2, 3] },
}

const controlOf = (name: string) => {
  const control = document.getElementById(`setting-engine.project.${name}`)
  if (!control) throw new Error(`no control for ${name}`)
  return control
}

const draw = () =>
  render(
    <SettingSchemaList
      fields={FIELDS}
      source="settings"
      scope="project"
      section="world"
      words={fieldWords('world')}
    />,
  )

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
})
