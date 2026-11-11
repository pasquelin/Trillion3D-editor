import { mdiDownloadOutline } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { CLOUD_ASSET_TYPES } from '@shared/domain/cloudAsset'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ToolButton } from '@/components/ToolButton'
import { viewContent } from '@/features/content/contentCommands'
import { useContentStore } from '@/features/content/contentStore'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useCloud } from './cloudStore'
import { libraryTypes, TYPE_FACET } from './facets'
import { askPull } from './pull'

/**
 * The library's bar, in the browser's title row: the search, the type, the view — ADS's
 * `AssetBrowserList` bar on `CollectionBar` whole. Each change goes through `content.view`, as the
 * browser's own bar does. Then « Télécharger », at the end of the line before ✕ as a bottom
 * panel's buttons are: ADS offers the download in the menu alone, and the author wants a newcomer
 * to see how to bring an asset in.
 */
export function LibraryBar() {
  const { t } = useTranslation()
  const collection = useContentStore(state => state.library)
  const picked = useCloud(state => state.picked)
  const facets = useMemo(
    () => [
      {
        key: TYPE_FACET,
        label: t('assets.type'),
        hint: t('assets.typeHint'),
        options: CLOUD_ASSET_TYPES.map(value => ({ value, label: t(`assetTypes.${value}`) })),
      },
    ],
    [t],
  )

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <CollectionBar
        scId="assets"
        layout="header"
        state={collection}
        facets={facets}
        hints={{
          search: t('assets.searchHint'),
          grid: t('content.gridViewHint'),
          list: t('content.listViewHint'),
          smaller: t('content.smallerHint'),
          larger: t('content.largerHint'),
        }}
        onChange={next =>
          viewContent({
            search: next.search,
            view: next.view,
            thumbnailSize: next.thumbnailSize,
            types: libraryTypes(next),
          })
        }
      />
      {/* Greyed rather than hidden while nothing is picked, its bubble saying what to do: a
          button that comes and goes is one nobody learns. */}
      <ToolButton
        icon={mdiDownloadOutline}
        label={
          picked.length > 0 ? t('assets.fetchAction', { count: picked.length }) : t('assets.fetch')
        }
        description={t(picked.length > 0 ? 'assets.fetchBarHint' : 'assets.fetchNoneHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        disabled={picked.length === 0}
        onClick={() => void askPull(picked)}
      />
    </div>
  )
}
