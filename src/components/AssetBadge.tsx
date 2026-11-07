import { mdiCloudDownloadOutline, mdiCloudSyncOutline, mdiDownloadOutline } from '@mdi/js'
import type { AssetBadge as Badge } from '@shared/domain/cloudAsset'
import { cn } from '@/helpers/cn'
import { TILE_MARK } from './styles'
import { UiIcon } from './UiIcon'

/**
 * What each state looks like, on ADS's table: a glyph rather than a colour alone, since several
 * states are ordinary rather than alarming. `fetching` is the one that says something is happening
 * right now, hence the only animated mark; it stays readable when `data-reduce-motion` freezes it.
 */
const MARKS: Record<Badge, { icon: string; tone: string; busy?: true }> = {
  synced: { icon: mdiCloudSyncOutline, tone: 'text-muted' },
  'remote-only': { icon: mdiDownloadOutline, tone: 'text-accent-ink' },
  fetching: { icon: mdiCloudDownloadOutline, tone: 'text-accent-ink', busy: true },
}

export type AssetBadgeProps = {
  badge: Badge
  label: string
  /** Sits in the corner of a tile. Off in a row, which lays its marks out in the flow. */
  overlay?: boolean
}

/** The corner mark that says where an asset lives — ported from AI Desktop Studio. */
export function AssetBadge({ badge, label, overlay = false }: AssetBadgeProps) {
  const mark = MARKS[badge]

  return (
    <span
      className={cn(
        'pointer-events-none inline-flex items-center',
        overlay && cn('absolute end-1 top-1', TILE_MARK),
        mark.busy && 'animate-pulse',
        mark.tone,
      )}
      // The glyph carries the meaning, so it needs the words a colour cannot give.
      title={label}
      aria-label={label}
      role="img"
    >
      <UiIcon path={mark.icon} size={12} />
    </span>
  )
}
