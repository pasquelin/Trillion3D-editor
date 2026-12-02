// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { useEffect } from 'react'
import { render } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ownedView,
  setOwnedView,
  setViewportStatus,
  viewportUnavailable,
} from '@/engine/viewportRegistry'
import type { Project } from '@/model/project'
import { useFrontDocument } from '@/features/shell/documents'
import { followEditorStart, useEditorStart } from '@/features/shell/editorStart'
import { useLogStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { SceneTabBoundary } from './ViewFailed'

vi.mock('@/features/shell/documents', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/documents')>()),
  openDocumentIds: () => ['level'],
}))

/**
 * The scene's view as it mounts: said starting, to the actions too — its document edited —, said
 * closed as it goes (`useViewport`).
 */
function View({ throws }: { throws: 'render' | 'effect' }) {
  useEffect(() => {
    setOwnedView('level', 'starting')
    setViewportStatus('starting')
    if (throws === 'effect') throw new Error('The view threw before its world was made')
    return () => setOwnedView('level', 'closed')
  }, [throws])
  return throws === 'render' ? <Child /> : null
}

function Child(): never {
  throw new Error('A child of the level’s document threw')
}

/** The level's tab as `DocumentArea` wires it (`panelFor`). */
const Tab = ({ throws }: { throws: 'render' | 'effect' }) => (
  <SceneTabBoundary>
    <View throws={throws} />
  </SceneTabBoundary>
)

let stop = () => {}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  useEditorStart.setState({
    engine: 'prepared',
    waiting: { on: 'project', step: null, completed: null, total: null },
  })
  useLevelStore.setState({ path: 'Scenes/Main.scene.json' })
  useFrontDocument.setState({ id: 'level' })
  // Only the name is read here: the question is whether a project is open.
  useProjectStore.setState({ project: { name: 'Test' } as Project, known: true, opening: false })
  stop = followEditorStart()
})

afterEach(() => {
  stop()
  vi.restoreAllMocks()
  setOwnedView('level', 'closed')
  setViewportStatus('closed')
  useFrontDocument.setState({ id: null })
  useProjectStore.setState({ project: null, known: false, opening: false })
  useLevelStore.setState({ path: null })
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
})

describe('a level’s view that fails to mount', () => {
  it.each<'render' | 'effect'>(['render', 'effect'])(
    'thrown in its %s: said failed, and the editor’s start ends',
    throws => {
      expect(useEditorStart.getState().waiting?.on).toBe('scene')
      const { unmount } = render(<Tab throws={throws} />)
      expect(ownedView('level').status).toBe('failed')
      // The actions' view too: an agent's call is told at once, not after its whole wait.
      expect(viewportUnavailable(true)).toMatch(/failed/)
      expect(useEditorStart.getState().waiting).toBeNull()
      // Why, written once in the Output Log.
      const said = useLogStore.getState().entries
      expect(said).toHaveLength(1)
      expect(said[0]).toMatchObject({ level: 'error', source: 'viewport' })
      expect(said[0]?.text).toContain('threw')
      // Its tab closed: nothing is said of its view any more.
      unmount()
      expect(ownedView('level').status).toBe('closed')
      expect(viewportUnavailable(false)).toBe('No scene is open')
    },
  )
})
