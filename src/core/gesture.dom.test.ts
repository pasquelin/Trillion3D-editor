// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { beginEditGesture, endEditGesture, heldEditGesture } from './gesture'

const focusedField = () => {
  const field = document.createElement('input')
  document.body.append(field)
  field.focus()
  return field
}

afterEach(() => {
  endEditGesture()
  document.body.replaceChildren()
})

describe('the gesture a field holds', () => {
  it('stays while the field is there', () => {
    focusedField()
    beginEditGesture()

    expect(heldEditGesture()).not.toBeNull()
  })

  it('is let go of when the field is removed with the focus, which gets it no blur', () => {
    const field = focusedField()
    beginEditGesture()

    field.remove()

    expect(heldEditGesture()).toBeNull()
  })

  it('is not ended by the removal of a field that holds none', () => {
    const other = focusedField()
    focusedField()
    beginEditGesture()

    other.remove()

    expect(heldEditGesture()).not.toBeNull()
  })
})
