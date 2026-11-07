import { memo } from 'react'
import type { AssetBadge as BadgeName, CloudAsset, CloudAssetType } from '@shared/domain/cloudAsset'
import { AssetBadge } from '@/components/AssetBadge'
import { MediaTile } from '@/components/MediaTile'
import { MEDIA_FRAME } from '@/components/styles'
import { Spinner } from '@/components/Spinner'
import { TileMark } from '@/components/TileMark'
import { startLibraryDrag } from '@/helpers/assetDrag'
import { cn } from '@/helpers/cn'
import { cloudTileFace, cloudTypeIcon } from './cloudTile'

/** The width a tile occupies. What the CDN is asked for follows, once density is applied. */
const PREVIEW_WIDTH = 220

export type AssetCardProps = {
  asset: CloudAsset
  badge: BadgeName
  /** Resolved by the panel, as the hints: translating per tile runs i18next per frame. */
  badgeLabels: ReadonlyMap<BadgeName, string>
  typeLabels: ReadonlyMap<CloudAssetType, string>
  hint: Record<string, string>
}

/**
 * One asset of the library as a tile — ADS's `AssetCard`: what it is in one corner, where it lives
 * in the other. A hint and never an `aria-label`: the name is already on screen in the caption, and
 * what needs saying is the gesture, a picture that is not here yet looking like one that is.
 */
export const AssetCard = memo(function AssetCard({
  asset,
  badge,
  badgeLabels,
  typeLabels,
  hint,
}: AssetCardProps) {
  const mark = (
    <>
      <TileMark icon={cloudTypeIcon(asset.type)} label={typeLabels.get(asset.type) ?? asset.type} />
      <AssetBadge badge={badge} label={badgeLabels.get(badge) ?? badge} overlay />
    </>
  )

  return (
    <div
      className="relative"
      {...hint}
      // Dragged as a project file is, under the kind it lands as; it comes down at the drop.
      draggable
      onDragStart={event => startLibraryDrag(event, asset)}
    >
      <MediaTile {...cloudTileFace(asset, PREVIEW_WIDTH)} badge={mark} />
      {/* A veil and a spinner: two blue download glyphs in a 12 px corner are not told apart, and
          `scrim` darkens without hiding what is underneath. */}
      {badge === 'fetching' && (
        <div
          className={cn(
            'bg-scrim pointer-events-none absolute inset-0',
            'flex items-center justify-center',
            MEDIA_FRAME,
          )}
        >
          <Spinner label={badgeLabels.get('fetching') ?? ''} className="text-text" />
        </div>
      )}
    </div>
  )
})
