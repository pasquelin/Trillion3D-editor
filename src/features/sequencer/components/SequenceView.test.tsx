// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { IDockviewPanelProps } from 'dockview-react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  openDocument,
  setDocumentsApi,
  showDocumentTab,
  type DocumentParams,
} from '@/features/shell/documents'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { sequencerViewOf } from '@/stores/sequencer'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, render } from '@/testing/library-fixtures'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequenceView } from './SequenceView'

/** What the tab is lent and holds: its view, the previews mounted in it, Auto Key's holders. */
const held = vi.hoisted(
  (): { viewport: object | null; previews: Set<string>; autoKeys: number } => ({
    viewport: null,
    previews: new Set(),
    autoKeys: 0,
  }),
)

// The view paints into the engine: what is looked at here is its tab and what frames it.
vi.mock('@/features/viewport/useViewport', () => ({
  useBorrowedViewport: () => ({ viewport: held.viewport, status: 'starting', marquee: {} }),
}))
vi.mock('@/hooks/useSequencePreview', async () => {
  const { useEffect } = await import('react')
  return {
    useSequencePreview: (_viewport: unknown, path: string) =>
      useEffect(() => {
        held.previews.add(path)
        return () => void held.previews.delete(path)
      }, [path]),
  }
})
vi.mock('../autoKey', () => ({
  holdAutoKey: () => {
    held.autoKeys += 1
    return () => {
      held.autoKeys -= 1
    }
  },
}))
vi.mock('@/features/viewport/LevelDocument', () => ({
  SceneViewFrame: ({ under, children }: { under?: ReactNode; children?: ReactNode }) => (
    <>
      {under}
      {children}
    </>
  ),
}))

const PATH = 'Sequences/Intro.seq.json'
const AT_FIRST = useSequenceViewOptions.getState()

/** The tab's panel as Dockview hands it, its title heard. */
function tabOf() {
  const api = { id: `levelSequence:${PATH}`, title: 'Intro', setTitle: vi.fn() }
  // `as`: the members of a tab's panel the sequence's view reads.
  const props = { params: { path: PATH }, api } as unknown as IDockviewPanelProps<DocumentParams>
  return { props, setTitle: api.setTitle }
}

afterEach(() => {
  cleanup()
  setDocumentsApi(null)
  held.viewport = null
  sequenceDocuments.forget(PATH)
  useSequenceViewOptions.setState(AT_FIRST, true)
})

describe('a sequence’s tab', () => {
  it('is named after the sequence and the scene it animates', () => {
    const level = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', level)
    sequenceDocuments.hold(PATH, emptySequence('custom', level.id))
    const { props, setTitle } = tabOf()

    render(<SequenceView {...props} />)

    expect(setTitle).toHaveBeenLastCalledWith('Intro — Main')
  })

  it('is named after the sequence alone when it animates no scene', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    const { props, setTitle } = tabOf()

    render(<SequenceView {...props} />)

    expect(setTitle).not.toHaveBeenCalled()
  })

  // Hidden, a scene edit would key a sequence no one sees, and play it with no Stop in reach.
  it('keys, previews and plays only while it is on screen', () => {
    documentsCentre([['level', SCENE]])
    openDocument('levelSequence', PATH)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    held.viewport = {}
    const { props } = tabOf()
    render(<SequenceView {...props} />)
    act(() => setPlaying(PATH, true))
    expect(held).toMatchObject({ autoKeys: 1, previews: new Set([PATH]) })
    expect(sequencerViewOf(PATH).playing).toBe(true)

    act(() => showDocumentTab('level'))

    expect(held).toMatchObject({ autoKeys: 0, previews: new Set() })
    expect(sequencerViewOf(PATH).playing).toBe(false)

    act(() => showDocumentTab(props.api.id))
    expect(held).toMatchObject({ autoKeys: 1, previews: new Set([PATH]) })
  })

  it('frames its view with nothing until the letterbox or the safe frames are asked', () => {
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    const { props } = tabOf()
    const { container } = render(<SequenceView {...props} />)
    expect(container.querySelector('[aria-hidden]')).toBeNull()

    act(() => useSequenceViewOptions.setState({ letterbox: true, safeFrames: true }))

    const frames = container.querySelector('[aria-hidden]')
    expect(frames).not.toBeNull()
    // The picture at the letterbox's shape, and the two safe frames in it.
    expect(frames?.firstElementChild?.getAttribute('style')).toContain('aspect-ratio')
    expect(frames?.firstElementChild?.children).toHaveLength(2)
  })
})
