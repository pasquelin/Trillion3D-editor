// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { render, screen, within } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SequenceHeadersClips } from './SequenceHeadersClips'

const PATH = 'Cinématiques/Intro.seq.json'

const picker = (testId: string) => within(screen.getByTestId(testId)).getByRole('button')

/** A role folder can be renamed: a greyed picker sends the person to the one the project holds. */
describe('a track with nothing to lay', () => {
  it('names the folder its role holds, as the project calls it', () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ [PATH]: '{}' }),
      roles: { sequences: 'Cinématiques', audio: 'Sons' },
    })
    render(
      <>
        <SequenceHeadersClips
          path={PATH}
          row={{ kind: 'clips', id: 'sub', height: 24, bars: [] }}
        />
        <SequenceHeadersClips
          path={PATH}
          row={{ kind: 'clips', id: 'audio', height: 24, bars: [] }}
        />
      </>,
    )

    expect(picker('sequence-subs').getAttribute('data-tooltip-content')).toContain('Cinématiques')
    expect(picker('sequence-audio').getAttribute('data-tooltip-content')).toContain('Sons')
  })
})
