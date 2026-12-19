import { describe, expect, it } from 'vitest'
import { heldHintKey, heldOf } from './editorHeld'

describe('why the editor holds its work back', () => {
  const loading = { on: 'engine' }

  it('holds everything while it loads, a project reopening or none', () => {
    expect(heldOf({ waiting: loading, project: null, known: false })).toBe('starting')
    expect(heldOf({ waiting: loading, project: {}, known: true })).toBe('starting')
  })

  it('holds what needs a project once it has loaded with none', () => {
    expect(heldOf({ waiting: null, project: null, known: true })).toBe('noProject')
  })

  it('holds nothing with a project open', () => {
    expect(heldOf({ waiting: null, project: {}, known: true })).toBeNull()
  })

  it('holds nothing before the reopening has settled, the editor shown at once', () => {
    expect(heldOf({ waiting: null, project: null, known: false })).toBeNull()
  })

  it('says why in a greyed control’s tooltip, and nothing once free', () => {
    expect(heldHintKey('starting')).toBe('editorStart.heldStarting')
    expect(heldHintKey('noProject')).toBe('editorStart.heldNoProject')
    expect(heldHintKey(null)).toBeNull()
  })
})
