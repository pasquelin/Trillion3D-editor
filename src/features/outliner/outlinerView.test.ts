import { describe, expect, it } from 'vitest'
import { hideIn, NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { createActor, meshActor } from '@/model/factory'
import type { Actor, ActorKind } from '@/model/level'
import { DEFAULT_OUTLINER_VIEW, keeps, narrows, toggledKind } from './outlinerView'

const crate: Actor = { ...meshActor('box', 'crate'), id: 'crate' }
const lamp: Actor = { ...createActor('light'), id: 'lamp' }
const none = new Set<string>()

describe('the Outliner’s filters', () => {
  it('narrows nothing until a filter is on', () => {
    expect(narrows(DEFAULT_OUTLINER_VIEW)).toBe(false)
    expect(
      narrows({ ...DEFAULT_OUTLINER_VIEW, ...toggledKind(DEFAULT_OUTLINER_VIEW, 'light') }),
    ).toBe(true)
  })

  it('keeps the kinds ticked, any number of them', () => {
    const kinds: ActorKind[] = ['light']
    const view = { ...DEFAULT_OUTLINER_VIEW, kinds }
    expect(keeps(view, lamp, none, NOTHING_ISOLATED)).toBe(true)
    expect(keeps(view, crate, none, NOTHING_ISOLATED)).toBe(false)
  })

  it('keeps only the selection under « Only Selected »', () => {
    const view = { ...DEFAULT_OUTLINER_VIEW, selectedOnly: true }
    expect(keeps(view, crate, new Set(['crate']), NOTHING_ISOLATED)).toBe(true)
    expect(keeps(view, lamp, new Set(['crate']), NOTHING_ISOLATED)).toBe(false)
  })

  it('counts as hidden what the level hides and what the view hides', () => {
    const view = { ...DEFAULT_OUTLINER_VIEW, hiddenOnly: true }
    expect(keeps(view, { ...crate, visible: false }, none, NOTHING_ISOLATED)).toBe(true)
    expect(keeps(view, crate, none, hideIn(NOTHING_ISOLATED, ['crate']))).toBe(true)
    expect(keeps(view, crate, none, NOTHING_ISOLATED)).toBe(false)
  })
})
