import { mdiFileOutline } from '@mdi/js'
import type { IWatermarkPanelProps } from 'dockview-react'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useProjectStore } from '@/stores/project'
import { EditorAbout } from '../EditorAbout'
import { NoProject } from '../NoProject'
import { useSceneComing } from '../sceneComing'
import { DocumentsMessage } from './DocumentsMessage'

/** Loaded the first time the centre stands empty: the library's 1,400 tiles stay out of startup. */
const DocumentsLibrary = lazy(async () => ({
  default: (await import('./DocumentsLibrary')).DocumentsLibrary,
}))

/**
 * What the middle of the window holds with no document open: Dockview's watermark, taken down on
 * the first group — so it costs nothing while a document is worked on.
 *
 * In a project, the template library, the documents opened last a family at the head of its
 * column, so the first gesture takes up the work again or makes something; with no project at
 * all, the two ways to one.
 *
 * The library waits while a scene is on its way (`sceneComing`): the centre is about to be filled,
 * and the library would flash for that blink. It keeps the quiet « loading » the restore showed
 * before it.
 */
export function DocumentsIdle({ group }: IWatermarkPanelProps) {
  const { t } = useTranslation()
  const project = useProjectStore(state => state.project)
  const coming = useSceneComing()

  // Dockview mounts this factory twice over: once for the empty centre, and once per EMPTY GROUP,
  // which `group` is the only way to tell apart. A split left empty is not a project missing.
  if (group !== undefined) return <DocumentsMessage message={t('documents.none')} />
  if (project && coming) return <DocumentsMessage message={t('collection.loading')} />
  if (project)
    return (
      // A chunk that never arrives, or a row that fails, says so, rather than taking the window
      // down with it.
      <ErrorBoundary>
        <Suspense fallback={null}>
          <DocumentsLibrary />
        </Suspense>
      </ErrorBoundary>
    )
  // With no project, the start screen also says what the editor is: its heading and the words a
  // search engine shows, read by everyone.
  return (
    <div className="flex size-full flex-col items-center justify-center-safe overflow-auto px-2">
      <EditorAbout>
        {/* Its own height, not the centre's: the ways to a project sit between the words. */}
        <div>
          <NoProject icon={mdiFileOutline} message={t('documents.noProjectBody')} offers />
        </div>
      </EditorAbout>
    </div>
  )
}
