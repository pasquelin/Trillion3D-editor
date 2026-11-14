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
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { patchSequencerView, sequencerViewOf } from '@/stores/sequencer'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, fireEvent, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { useProjectStore } from '@/stores/project'
import { requireTemplate } from '@/templates/templates'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequenceView } from './SequenceView'

/**
 * What the tab is lent and holds: its view, the previews mounted in it — the world each plays on,
 * the scene's (null) or a stage's level —, Auto Key's holders, and the views it mounted: the scene's
 * world borrowed, or a stage of its own.
 */
const held = vi.hoisted(
  (): {
    viewport: object | null
    previews: Set<string>
    stages: unknown[]
    autoKeys: number
    views: ('scene' | 'stage')[]
  } => ({
    viewport: null,
    previews: new Set(),
    stages: [],
    autoKeys: 0,
    views: [],
  }),
)

// The view paints into the engine: what is looked at here is its tab and what frames it.
vi.mock('@/features/viewport/useViewport', async () => {
  const { useEffect } = await import('react')
  const view = (kind: 'scene' | 'stage') => {
    useEffect(() => {
      held.views.push(kind)
      return () => void held.views.splice(held.views.indexOf(kind), 1)
    }, [])
    return { viewport: held.viewport, status: 'starting', marquee: {} }
  }
  return { useBorrowedViewport: () => view('scene'), useStageViewport: () => view('stage') }
})
vi.mock('@/hooks/useSequencePreview', async () => {
  const { useEffect } = await import('react')
  return {
    useSequencePreview: (_viewport: unknown, path: string, _sequence: unknown, stage: unknown) =>
      useEffect(() => {
        held.previews.add(path)
        held.stages.push(stage)
        return () => void held.previews.delete(path)
      }, [path, stage]),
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
// What the line's button opens, heard rather than run: the scene's opening is `level.open`'s.
const opened = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: (name: string, input: unknown) => opened(name, input),
}))

const PATH = 'Sequences/Intro.seq.json'
const AT_FIRST = useSequenceViewOptions.getState()

/** The tab's view as the preview reads it: told which of the sequence's own actors is picked. */
const viewStub = () => ({ setSpawnPicked: vi.fn<(id: string | null) => void>() })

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
  held.stages = []
  opened.mockReset()
  sequenceDocuments.forget(PATH)
  patchSequencerView(PATH, { spawnPicked: null })
  useSequenceViewOptions.setState(AT_FIRST, true)
  useProjectStore.setState({ fs: null })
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

  it('is named after the scene it animates before that scene has a file', () => {
    const level = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', level)
    useLevelStore.setState({ path: null })
    sequenceDocuments.hold(PATH, emptySequence('custom', level.id))
    const { props, setTitle } = tabOf()

    render(<SequenceView {...props} />)

    expect(setTitle).toHaveBeenLastCalledWith('Intro — Main')
  })

  it('is named after the sequence alone when it shows no scene', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    const { props, setTitle } = tabOf()

    render(<SequenceView {...props} />)

    expect(setTitle).not.toHaveBeenCalled()
  })

  // The scene it works with open: that scene's world. Else a stage of its own, which goes as the
  // scene comes, and comes back as it goes.
  it('shows its working scene’s world while that scene is open, a stage of its own otherwise', () => {
    const level = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', level)
    documentsCentre([['level', SCENE]])
    openDocument('levelSequence', PATH)
    sequenceDocuments.hold(PATH, emptySequence('custom', level.id))
    held.viewport = viewStub()
    const { props } = tabOf()
    render(<SequenceView {...props} />)
    expect(held.views).toEqual(['scene'])
    expect(held.stages.at(-1)).toBeNull()

    act(() => sequenceDocuments.hold(PATH, emptySequence('custom', null)))
    expect(held.views).toEqual(['stage'])
    expect(held.stages.at(-1)).toMatchObject({ format: level.format })

    act(() => sequenceDocuments.hold(PATH, emptySequence('custom', level.id)))
    act(() => openLevel('Scenes/Other.scene.json', emptyLevel('Other')))
    expect(held.views).toEqual(['stage'])
  })

  // The stage draws the scene a new empty one opens on: its sky, its lights, never a list of its own.
  it('stages a sequence of no scene on a new empty scene’s sky and lights', () => {
    documentsCentre([])
    openDocument('levelSequence', PATH)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    held.viewport = viewStub()
    const { props } = tabOf()

    render(<SequenceView {...props} />)

    const stage = held.stages.at(-1)
    const empty = Object.values(requireTemplate('empty').levels())[0]
    expect(stage).toMatchObject({
      settings: { sky: empty?.settings.sky },
      actors: empty?.actors.map(actor => ({ kind: actor.kind, name: actor.name })),
    })
  })

  // Its working scene not open: said in one line, with the way to open it.
  it('says the scene it works with is not open, and opens it', async () => {
    const level = emptyLevel('Main')
    useProjectStore.setState({
      fs: memoryFileSystem({ 'Scenes/Main.scene.json': JSON.stringify(level) }),
    })
    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))
    sequenceDocuments.hold(PATH, emptySequence('custom', level.id))
    const { props, setTitle } = tabOf()

    render(<SequenceView {...props} />)

    const button = await screen.findByRole('button', { name: 'Ouvrir Main' })
    expect(screen.getByText(/travaille avec la scène « Main », qui n’est pas ouverte/)).toBeTruthy()
    expect(setTitle).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(opened).toHaveBeenCalledWith('level.open', { path: 'Scenes/Main.scene.json' })
  })

  // Hidden, a scene edit would key a sequence no one sees, and play it with no Stop in reach.
  it('keys, previews and plays only while it is on screen', () => {
    documentsCentre([['level', SCENE]])
    openDocument('levelSequence', PATH)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    held.viewport = viewStub()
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

  // Details shows one actor: a pick in the scene — of nothing too — lets the sequence's own go,
  // and the view outlines and holds the one picked.
  it('lets the actor of its own picked go on any pick in the scene, its view told', () => {
    const level = emptyLevel('Main')
    const ghost = createActor('camera', { name: 'Ghost' })
    openLevel(SCENE, level)
    documentsCentre([['level', SCENE]])
    openDocument('levelSequence', PATH)
    sequenceDocuments.hold(PATH, {
      ...emptySequence('custom', level.id),
      bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
    })
    const view = viewStub()
    held.viewport = view
    const { props } = tabOf()
    render(<SequenceView {...props} />)

    act(() => patchSequencerView(PATH, { spawnPicked: ghost.id }))
    expect(view.setSpawnPicked).toHaveBeenLastCalledWith(ghost.id)
    act(() => selectActors([]))

    expect(sequencerViewOf(PATH).spawnPicked).toBeNull()
    expect(view.setSpawnPicked).toHaveBeenLastCalledWith(null)
  })

  // Picked on its stage while the scene kept a selection it did not show: once the tab shows the
  // scene again, a pick and a selection would stand together — Details on one, the handles and S
  // on the other. The scene's selection, which its own tab showed all along, stays.
  it('lets the actor of its own picked go as it comes to show a scene with a selection', () => {
    const crate = createActor('mesh', { name: 'Crate' })
    const level = { ...emptyLevel('Main'), actors: [crate] }
    const ghost = createActor('camera', { name: 'Ghost' })
    openLevel(SCENE, level)
    selectActors([crate.id])
    documentsCentre([['level', SCENE]])
    openDocument('levelSequence', PATH)
    const carrying = (levelId: string | null) => ({
      ...emptySequence('custom', levelId),
      bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
    })
    sequenceDocuments.hold(PATH, carrying(null))
    const view = viewStub()
    held.viewport = view
    const { props } = tabOf()
    render(<SequenceView {...props} />)
    act(() => patchSequencerView(PATH, { spawnPicked: ghost.id }))
    expect(view.setSpawnPicked).toHaveBeenLastCalledWith(ghost.id)

    act(() => sequenceDocuments.hold(PATH, carrying(level.id)))

    expect(held.views).toEqual(['scene'])
    expect(sequencerViewOf(PATH).spawnPicked).toBeNull()
    expect(view.setSpawnPicked).toHaveBeenLastCalledWith(null)
    expect(useLevelStore.getState().selection).toEqual([crate.id])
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
