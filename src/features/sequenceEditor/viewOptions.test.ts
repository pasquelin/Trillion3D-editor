import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptySequence } from '@/model/sequence'
import { useProjectStore } from '@/stores/project'
import { sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from './actions'
import { sequenceDocuments } from './sequenceDocuments'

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

describe('the Curve Editor’s view, by action', () => {
  const PATH = 'Sequences/Curves.seq.json'

  // The reference's three views; one asked alone leaves the editor shown or hidden as it was.
  it('lays the curves out in the view asked, which stays as they hide and show again', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    sequenceDocuments.hold(PATH, emptySequence('cinematic', null))
    expect(sequenceEditorViewOf(PATH)).toMatchObject({ curves: false, curveView: 'absolute' })

    expect(await ok('levelSequence.showCurves', { path: PATH, view: 'stacked' })).toEqual({
      shown: false,
      view: 'stacked',
    })
    expect(await ok('levelSequence.showCurves', { path: PATH })).toEqual({
      shown: true,
      view: 'stacked',
    })
    expect(sequenceEditorViewOf(PATH)).toMatchObject({ curves: true, curveView: 'stacked' })
    const refused = await runAction(
      'levelSequence.showCurves',
      { path: PATH, view: 'lanes' },
      'mcp',
    )
    expect(refused.ok).toBe(false)
  })
})
