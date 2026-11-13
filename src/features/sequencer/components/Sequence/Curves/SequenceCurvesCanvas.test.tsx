// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEWPORT } from '@/engines/timeline/viewport'
import { emptySequence } from '@/model/sequence'
import { useSequencer } from '@/stores/sequencer'
import { SequenceCurvesCanvas } from './SequenceCurvesCanvas'

const PATH = 'Sequences/curves.seq.json'

describe('SequenceCurvesCanvas', () => {
  // Writing a viewport that moved nothing re-renders every reader of the view on each wheel step.
  it('leaves the view as it was when the wheel pushes against the start of the band', () => {
    useSequencer.getState().patch(PATH, { viewport: { ...DEFAULT_VIEWPORT } })
    render(
      <SequenceCurvesCanvas path={PATH} sequence={emptySequence('intro', 'level-1')} trackId="t" />,
    )
    const before = useSequencer.getState().views[PATH]

    const wheel = new WheelEvent('wheel', { deltaX: -120, cancelable: true })
    screen.getByTestId('sequence-curves').dispatchEvent(wheel)

    expect(useSequencer.getState().views[PATH]).toBe(before)
  })
})
