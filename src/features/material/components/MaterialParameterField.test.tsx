// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { ParameterValue } from '@/model/materialAsset'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { MaterialParameterField } from './MaterialParameterField'

/** The fields as buttons that hand their onChange a value: what the row writes is what is read. */
vi.mock('@/components/ColorField', () => ({
  ColorField: (props: { scId: string; onChange(value: string): void }) => (
    <button data-testid={props.scId} onClick={() => props.onChange('#ffffff')} />
  ),
}))
vi.mock('@/components/NumberField', () => ({
  NumberField: (props: { scId: string; onChange(value: number): void }) => (
    <button data-testid={props.scId} onClick={() => props.onChange(0.5)} />
  ),
}))

/** The row of a vector parameter holding `value`, and what each click on it writes. */
function written(value: number[], click: string): ParameterValue[] {
  const writes: ParameterValue[] = []
  render(
    <MaterialParameterField
      parameter={{ name: 'Tint', type: 'vector', value }}
      label="Tint"
      hint="A tint"
      onChange={next => writes.push(next)}
    />,
  )
  fireEvent.click(screen.getByTestId(click))
  return writes
}

describe('a vector parameter’s row writes the parameter’s own length', () => {
  it('writes four numbers for a colour and its alpha', () => {
    expect(written([0, 0, 0, 0.25], 'material.parameter.Tint')).toEqual([[1, 1, 1, 0.25]])
  })

  it('writes the alpha beside the three colour numbers', () => {
    expect(written([0.1, 0.2, 0.3, 1], 'material.parameter.Tint.a')).toEqual([[0.1, 0.2, 0.3, 0.5]])
  })

  it('writes three numbers for a colour with no alpha, and shows no alpha field', () => {
    expect(written([0, 0, 0], 'material.parameter.Tint')).toEqual([[1, 1, 1]])
    expect(screen.queryByTestId('material.parameter.Tint.a')).toBeNull()
  })

  it('writes two numbers for a pair, the second component changed', () => {
    expect(written([0.2, 0.4], 'material.parameter.Tint.y')).toEqual([[0.2, 0.5]])
  })

  it('writes two numbers for a pair, the first component changed', () => {
    expect(written([0.2, 0.4], 'material.parameter.Tint.x')).toEqual([[0.5, 0.4]])
  })
})
