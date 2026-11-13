// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createFileDocuments } from '@/stores/fileDocuments'
import { beginEditGesture, endEditGesture, heldEditGesture, inEditGesture } from './gesture'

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

describe('a move along the history while a box is typed in', () => {
  it('leaves what it types next to land, as a step of its own', () => {
    // `as`: the document holds only the values this test writes itself.
    const documents = createFileDocuments({ parse: value => value as { n: number } })
    documents.hold('a.json', { n: 0 })
    const typed = (n: number) =>
      inEditGesture(heldEditGesture(), () => documents.change('a.json', { n }))
    focusedField()
    beginEditGesture()
    typed(1)
    documents.undo('a.json')
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
    expect(documents.held('a.json').history.past).toHaveLength(1)
  })
})
