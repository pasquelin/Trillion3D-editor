import { mdiFileOutline } from '@mdi/js'
import type { IWatermarkPanelProps } from 'dockview-react'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useProjectStore } from '@/stores/project'
import { NoProject } from '../NoProject'
import { useSceneComing } from '../sceneComing'
import { DocumentsMessage } from './DocumentsMessage'
import { RecentDocuments } from './RecentDocuments'

/** Loaded the first time the centre stands empty: the library's 1,400 tiles stay out of startup. */
const DocumentsLibrary = lazy(async () => ({
  default: (await import('./DocumentsLibrary')).DocumentsLibrary,
}))

/**
 * What the middle of the window holds with no document open: Dockview's watermark, taken down on
 * the first group — so it costs nothing while a document is worked on.
 *
 * In a project, the documents opened last above the template library, so the first gesture takes
 * up the work again or makes something; with no project at all, the two ways to one.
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
        <div className="flex size-full min-h-0 flex-col">
          <RecentDocuments />
          <div className="min-h-0 flex-1">
            <Suspense fallback={null}>
              <DocumentsLibrary />
            </Suspense>
          </div>
        </div>
      </ErrorBoundary>
    )
  return <NoProject icon={mdiFileOutline} message={t('documents.noProjectBody')} offers />
}
