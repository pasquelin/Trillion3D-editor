import { memo } from 'react'
import { cloudPreviewUrl } from '@shared/domain/cloudAsset'
import type { AssetBadge as BadgeName, CloudAsset } from '@shared/domain/cloudAsset'
import { AssetBadge } from '@/components/AssetBadge'
import { Row } from '@/components/Row'
import { ROW_QUIET, ROW_WRAPPER } from '@/components/styles'
import { Thumbnail } from '@/components/Thumbnail'
import { startLibraryDrag } from '@/helpers/assetDrag'
import { cn } from '@/helpers/cn'

export type AssetRowProps = {
  asset: CloudAsset
  /** Resolved by the panel, not here: translating per row runs i18next per frame. */
  typeLabel: string
  badge: BadgeName
  badgeLabels: ReadonlyMap<BadgeName, string>
  hint: Record<string, string>
}

/**
 * One asset of the library as a row — ADS's `AssetRow`. The type ends the line rather than sitting
 * under the name: what this panel needs read at a glance is the thumbnail, not two words.
 */
export const AssetRow = memo(function AssetRow({
  asset,
  typeLabel,
  badge,
  badgeLabels,
  hint,
}: AssetRowProps) {
  const preview = cloudPreviewUrl(asset, 40)

  return (
    <div
      {...hint}
      className={ROW_WRAPPER}
      draggable
      onDragStart={event => startLibraryDrag(event, asset)}
    >
      <Row
        media={preview ? <Thumbnail url={preview} /> : null}
        title={asset.name}
        actions={
          <span className="flex shrink-0 items-center gap-2">
            <AssetBadge badge={badge} label={badgeLabels.get(badge) ?? badge} />
            <span className={cn(ROW_QUIET, 'text-tiny')}>{typeLabel}</span>
          </span>
        }
      />
    </div>
  )
})
