import { useEffect, type ReactNode } from 'react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Failure } from '@/components/Failure'
import { setOwnedView, setViewportStatus } from '@/engine/viewportRegistry'
import { writeLog } from '@/stores/editor'
import { SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { messageOf } from '@shared/guards'

/**
 * What the tab of the level document `document` shows once it threw — its document or its view as
 * it mounted (`ErrorBoundary`): the panel's failure, its view said failed while it stands — to the
 * actions too, its document edited (`setViewportStatus`), as `useViewport` says it —, so what
 * waits for that view (the editor's start, an action) stops waiting. Said from its own effect:
 * those of the view that threw, which say it closed as they go, have run before it.
 */
function ViewFailed({ document, onRetry }: { document: string; onRetry: () => void }) {
  useEffect(() => {
    const edited = useLevelStore.getState().document === document
    setOwnedView(document, 'failed')
    if (edited) setViewportStatus('failed')
    // Tried again, the view says it starts; its tab closed, nothing is said of it any more.
    return () => {
      setOwnedView(document, 'closed')
      if (edited) setViewportStatus('closed')
    }
  }, [document])
  return <Failure scope="panel" onRetry={onRetry} />
}

/** What threw in the scene's tab, in the Output Log: the panel's failure only says it failed. */
const sayViewFailed = (error: unknown): void =>
  writeLog('error', 'viewport', `The scene's view failed: ${messageOf(error)}`)

/**
 * The scene's tab, caught as it throws (`ErrorBoundary`): its view said failed (`ViewFailed`), and
 * why written once in the Output Log.
 */
export function SceneTabBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={retry => <ViewFailed document={SCENE_DOCUMENT} onRetry={retry} />}
      onError={sayViewFailed}
    >
      {children}
    </ErrorBoundary>
  )
}
