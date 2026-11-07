import { mdiFolderOpenOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { AssetBrowser } from '@/features/cloud/AssetBrowser'
import { NoProject } from '@/features/shell/NoProject'
import { useProjectStore } from '@/stores/project'
import { ContentFilterBar } from './ContentFilterBar'
import { ContentFooter } from './ContentFooter'
import { CollectionsSection, FavoriteFolders } from './ContentSources'
import { useContentStore } from './contentStore'
import { FileArea } from './FileArea'
import { FolderTree } from './FolderTree'
import { ImportProgress } from './ImportProgress/ImportProgress'
import { useContentListing } from './useContentListing'

export { ContentBrowserActions } from './ContentBrowserActions'

/**
 * The Content Browser — ADS's explorer in the layout the author asked for: the folder
 * tree always on the left, the browsed folder's files on the right. Its bar rides the title row
 * (`ContentBrowserActions`) and its path the foot (`ContentFooter`): in a bottom dock, every
 * other row is a row of files nobody sees.
 */
export function ContentBrowser() {
  const { t } = useTranslation()
  const open = useProjectStore(state => state.fs !== null)

  if (!open) return <NoProject icon={mdiFolderOpenOutline} message={t('explorer.noProject')} />
  return <ContentBody />
}

function ContentBody() {
  const listing = useContentListing()
  const remote = useContentStore(state => state.browsedSource !== null)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ImportProgress />
      <div className="flex min-h-0 flex-1">
        {/* The Sources: the favourites over the folder tree, which opens on the account's
            libraries, and the collections under it. */}
        <div className="border-border flex w-[clamp(8rem,30%,14rem)] shrink-0 flex-col border-e">
          <FavoriteFolders folders={listing.folders} />
          <div className="min-h-0 flex-1">
            <FolderTree folders={listing.folders} />
          </div>
          <CollectionsSection />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {remote ? (
            <AssetBrowser />
          ) : (
            <>
              <ContentFilterBar />
              <div className="min-h-0 flex-1">
                <FileArea listing={listing} />
              </div>
            </>
          )}
        </div>
      </div>
      <ContentFooter count={listing.entries.length} />
    </div>
  )
}
