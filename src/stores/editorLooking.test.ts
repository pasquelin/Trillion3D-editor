import { afterEach, describe, expect, it } from 'vitest'
import { NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { NO_HLOD_VIEW, resetLooking, useEditorStore } from '@/stores/editor'

afterEach(() =>
  useEditorStore.setState({
    isolation: NOTHING_ISOLATED,
    following: false,
    piloting: null,
    projection: 'perspective',
    hlodView: NO_HLOD_VIEW,
  }),
)

const looking = () => {
  useEditorStore.setState({
    isolation: { only: new Set(['gone']), hidden: new Set(['also gone']) },
    following: true,
    piloting: 'gone',
    projection: 'orthographic',
  })
}

describe('resetLooking', () => {
  // A file read again gives its actors new ids: what named the old ones names nothing.
  it('puts back what names actors, the projection staying as the person set it', () => {
    looking()

    resetLooking()

    const state = useEditorStore.getState()
    expect(state.isolation).toBe(NOTHING_ISOLATED)
    expect([state.following, state.piloting]).toEqual([false, null])
    expect(state.projection).toBe('orthographic')
  })

  it('puts back the projection too for a document just opened', () => {
    looking()

    resetLooking(true)

    expect(useEditorStore.getState().projection).toBe('perspective')
  })

  it('writes nothing when nothing was changed', () => {
    const before = useEditorStore.getState()

    resetLooking(true)

    expect(useEditorStore.getState()).toBe(before)
  })
})
