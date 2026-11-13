import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { SEQUENCE_ACTIONS } from './actions'

const AT_FIRST = useSequenceViewOptions.getState()

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

beforeAll(() => registerActions(SEQUENCE_ACTIONS))
beforeEach(() => useSequenceViewOptions.setState(AT_FIRST, true))

describe('how a sequence’s tab looks at the scene', () => {
  it('is its own eye at first: every option off', () => {
    expect(AT_FIRST).toMatchObject({ lockCuts: false, letterbox: false, safeFrames: false })
  })

  it('locks its view to the camera cuts by their action, toggled or said', async () => {
    expect(await ok('levelSequence.lockCameraCuts', {})).toEqual({ locked: true })
    expect(useSequenceViewOptions.getState().lockCuts).toBe(true)
    expect(await ok('levelSequence.lockCameraCuts', { locked: false })).toEqual({ locked: false })
  })

  it('letterboxes its view, a shape given alone turning the bars on', async () => {
    expect(await ok('levelSequence.letterbox', {})).toEqual({ on: true, aspect: AT_FIRST.aspect })
    expect(await ok('levelSequence.letterbox', {})).toEqual({ on: false, aspect: AT_FIRST.aspect })

    expect(await ok('levelSequence.letterbox', { aspect: 1.85 })).toEqual({
      on: true,
      aspect: 1.85,
    })
  })

  it('draws the safe frames over its view by their action', async () => {
    expect(await ok('levelSequence.safeFrames', {})).toEqual({ on: true })
    expect(useSequenceViewOptions.getState().safeFrames).toBe(true)
    expect(await ok('levelSequence.safeFrames', { on: false })).toEqual({ on: false })
  })
})
