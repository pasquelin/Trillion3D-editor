// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { sequenceRows } from '@/engines/timeline/sequenceBandRows'
import { DEFAULT_VIEWPORT } from '@/engines/timeline/viewport'
import { emptySequence, type Sequence } from '@/model/sequence'
import { useSequenceEditor } from '@/stores/sequenceEditor'
import { SequenceCanvas } from './SequenceCanvas'

const PATH = 'Sequences/intro.seq.json'
const rowsOf = (sequence: Sequence) => sequenceRows(sequence, () => null, new Set())

describe('SequenceCanvas', () => {
  // Panning against the start of the band moves nothing: writing the view anyway re-renders
  // every reader of it and repaints the strip on each wheel step.
  it('leaves the view as it was when the wheel pushes against the start of the band', () => {
    const sequence = emptySequence('intro', 'level-1')
    // A copy, so the view is written and held: the shared default is what a new view starts on.
    useSequenceEditor.getState().patch(PATH, { viewport: { ...DEFAULT_VIEWPORT } })
    render(
      <SequenceCanvas path={PATH} sequence={sequence} rows={rowsOf(sequence)} rowsOf={rowsOf} />,
    )
    const before = useSequenceEditor.getState().views[PATH]

    const wheel = new WheelEvent('wheel', { deltaX: -120, cancelable: true })
    screen.getByTestId('sequence-canvas').dispatchEvent(wheel)

    expect(useSequenceEditor.getState().views[PATH]).toBe(before)
  })
})
