import {
  mdiBookmarkMultipleOutline,
  mdiFilterVariant,
  mdiFolderOpenOutline,
  mdiMagnify,
  mdiTrashCanOutline,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'

type ExplorerEmptyStateProps = {
  searching: boolean
  /** Whether the folder has been read at all: until then, an empty listing says nothing. */
  answered: boolean
  /** Whether that read failed — a folder that cannot be read is not an empty one. */
  failed: boolean
  /** The trash, whose emptiness is good news rather than a folder to fill. */
  trash: boolean
  /** A collection shown, or type filters on: an empty answer is theirs, not the folder's. */
  narrowed?: 'collection' | 'filters' | null
}

/**
 * ADS's `ExplorerEmptyState`, without its domain reading (the editor reads by folder only) and
 * with the trash, which ADS leaves to the system.
 */
export function ExplorerEmptyState({
  searching,
  answered,
  failed,
  trash,
  narrowed,
}: ExplorerEmptyStateProps) {
  const { t } = useTranslation()

  if (failed) return <EmptyState icon={mdiFolderOpenOutline} message={t('explorer.empty')} />
  if (!answered)
    return (
      <EmptyState
        icon={searching ? mdiMagnify : mdiFolderOpenOutline}
        message={t('collection.loading')}
      />
    )
  if (searching) return <EmptyState icon={mdiMagnify} message={t('explorer.noMatch')} />
  if (narrowed === 'collection')
    return <EmptyState icon={mdiBookmarkMultipleOutline} message={t('content.collections.empty')} />
  if (narrowed === 'filters')
    return <EmptyState icon={mdiFilterVariant} message={t('content.filters.noMatch')} />
  if (trash) return <EmptyState icon={mdiTrashCanOutline} message={t('content.trashEmpty')} />
  return <EmptyState icon={mdiFolderOpenOutline} message={t('explorer.emptyFolder')} />
}
