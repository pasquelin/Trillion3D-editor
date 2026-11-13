// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFileDocuments } from '@/stores/fileDocuments'
import { GestureCancelled } from './historySteps'
import {
  beginEditGesture,
  endEditGesture,
  heldEditGesture,
  heldGestureEnded,
  inEditGesture,
} from './gesture'

const focusedField = (type = 'text') => {
  const field = document.createElement('input')
  field.type = type
  document.body.append(field)
  field.focus()
  return field
}

afterEach(() => {
  window.dispatchEvent(new MouseEvent('pointerup'))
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

/** A document and the edit a field's hand makes in it, in the gesture the field holds. */
function edited() {
  // `as`: the document holds only the values these tests write themselves.
  const documents = createFileDocuments({ parse: value => value as { n: number } })
  documents.hold('a.json', { n: 0 })
  const typed = (n: number) =>
    inEditGesture(heldEditGesture(), () => documents.change('a.json', { n }))
  return { documents, typed }
}

describe('a move along the history while a box is typed in', () => {
  it('leaves what it types next to land, as a step of its own', () => {
    const { documents, typed } = edited()
    focusedField()
    beginEditGesture()
    typed(1)
    documents.undo('a.json')
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
    expect(documents.held('a.json').history.past).toHaveLength(1)
  })

  it('lets an agent waiting for the box go on at once', async () => {
    const { documents, typed } = edited()
    focusedField()
    beginEditGesture()
    typed(1)
    let over = false
    void heldGestureEnded().then(() => (over = true))
    documents.undo('a.json')

    await vi.waitFor(() => expect(over).toBe(true), { timeout: 500 })
  })

  it('drops the rest of a drag begun while a box has the focus, as any drag’s', () => {
    const { documents, typed } = edited()
    focusedField()
    window.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }))
    beginEditGesture()
    typed(1)
    documents.undo('a.json')

    expect(() => typed(2)).toThrow(GestureCancelled)
    expect(documents.held('a.json').value).toEqual({ n: 0 })
  })
})

describe('a move along the history while a field is held past its press', () => {
  const press = (button = 0) => window.dispatchEvent(new MouseEvent('pointerdown', { button }))
  const settled = () => new Promise(done => setTimeout(done))
  const release = async () => {
    window.dispatchEvent(new MouseEvent('pointerup'))
    await settled()
  }

  it('leaves a colour picked after it to land, as a step of its own', async () => {
    const { documents, typed } = edited()
    focusedField('color')
    press()
    beginEditGesture()
    await release()
    typed(1)
    documents.undo('a.json')
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
  })

  it('lets the field go on in a gesture of its own once a drag it cut is let go of', async () => {
    const { documents, typed } = edited()
    focusedField('color')
    press()
    beginEditGesture()
    typed(1)
    documents.undo('a.json')
    await release()
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
  })

  it('lets an agent waiting for a drag it cut go on at once', async () => {
    const { documents, typed } = edited()
    press()
    beginEditGesture()
    typed(1)
    let over = false
    void heldGestureEnded().then(() => (over = true))
    documents.undo('a.json')

    await vi.waitFor(() => expect(over).toBe(true), { timeout: 500 })
  })

  it('takes no other button for a drag: a right click leaves a box to type on', () => {
    const { documents, typed } = edited()
    focusedField()
    press(2)
    beginEditGesture()
    typed(1)
    documents.undo('a.json')
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
  })

  it('hears a release it was never told of in the next move with no button down', async () => {
    const { documents, typed } = edited()
    focusedField()
    press()
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }))
    await settled()
    beginEditGesture()
    typed(1)
    documents.undo('a.json')
    typed(2)

    expect(documents.held('a.json').value).toEqual({ n: 2 })
  })

  it('keeps a drag down while another pointer hovers with no button', () => {
    const { documents, typed } = edited()
    // `as`: jsdom has no PointerEvent; the id is all the gesture reads of one.
    const pointer = (type: string, init: MouseEventInit, pointerId: number) =>
      Object.assign(new MouseEvent(type, init), { pointerId }) as PointerEvent
    window.dispatchEvent(pointer('pointerdown', { button: 0 }, 1))
    window.dispatchEvent(pointer('pointermove', { buttons: 0 }, 2))
    beginEditGesture()
    typed(1)
    documents.undo('a.json')

    expect(() => typed(2)).toThrow(GestureCancelled)
    window.dispatchEvent(pointer('pointerup', {}, 1))
  })
})
