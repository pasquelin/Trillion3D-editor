import { describe, expect, it } from 'vitest'
import { heldHintKey, heldOf } from './editorHeld'

describe('why the editor holds its work back', () => {
  const loading = { on: 'engine' }

  it('holds everything while it loads, a project reopening or none', () => {
    expect(heldOf({ waiting: loading, project: null, known: false, shownEarly: false })).toBe(
      'starting',
    )
    expect(heldOf({ waiting: loading, project: {}, known: true, shownEarly: false })).toBe(
      'starting',
    )
  })

  it('holds what needs a project once it has loaded with none', () => {
    expect(heldOf({ waiting: null, project: null, known: true, shownEarly: false })).toBe(
      'noProject',
    )
  })

  it('holds nothing with a project open', () => {
    expect(heldOf({ waiting: null, project: {}, known: true, shownEarly: false })).toBeNull()
  })

  it('holds nothing before the reopening has settled, the start not followed', () => {
    expect(heldOf({ waiting: null, project: null, known: false, shownEarly: false })).toBeNull()
  })

  // The reopening stuck, the person showed the editor at once: its start page, never an empty centre.
  it('holds what needs a project, shown at once before the reopening has settled', () => {
    expect(heldOf({ waiting: null, project: null, known: false, shownEarly: true })).toBe(
      'noProject',
    )
    expect(heldOf({ waiting: null, project: {}, known: false, shownEarly: true })).toBeNull()
  })

  it('says why in a greyed control’s tooltip, and nothing once free', () => {
    expect(heldHintKey('starting')).toBe('editorStart.heldStarting')
    expect(heldHintKey('noProject')).toBe('editorStart.heldNoProject')
    expect(heldHintKey(null)).toBeNull()
  })
})
