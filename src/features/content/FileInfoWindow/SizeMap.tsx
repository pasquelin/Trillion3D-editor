import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { cn } from '@/helpers/cn'
import { formatBytes } from '@/helpers/format'
import { HINT_TOP } from '@/helpers/tooltip'
import { basename } from '@/vfs/types'
import type { FileInfo, FileReference } from '../fileInfo'
import { fileInk } from '../kindStyle'
import { treemap } from './treemap'

/**
 * The Size Map: the file and what it uses, each a tile whose area is its share
 * of what loading the file brings in. A tile is pressed as a citation row is: the window moves to
 * it, and its own map.
 */
export function SizeMap({ info, onFollow }: { info: FileInfo; onFollow: (path: string) => void }) {
  const { t, i18n } = useTranslation()
  const own: FileReference | null =
    info.type === 'folder' || info.bytes === null
      ? null
      : { path: info.path, type: info.type, bytes: info.bytes }
  const tiles = treemap([...(own ? [own] : []), ...info.uses], one => one.bytes)
  const bytes = (count: number) => formatBytes(count, unit => t(`units.${unit}`), i18n.language)
  return (
    <PropertySection
      title={t('fileInfo.sections.sizeMap')}
      description={t('fileInfo.sizeMapHint')}
      scId="fileInfo.sizeMap"
    >
      <div className="relative h-48 w-full overflow-hidden rounded-(--radius-sc-sm)">
        {tiles.map(({ item, x, y, width, height }) => (
          <button
            key={item.path}
            type="button"
            data-sc={`field:fileInfo.sizeMap.${item.path}`}
            {...HINT_TOP(t('fileInfo.sizeMapTile', { path: item.path, size: bytes(item.bytes) }))}
            onClick={() => item.path !== info.path && onFollow(item.path)}
            style={{
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              width: `${width * 100}%`,
              height: `${height * 100}%`,
            }}
            className={cn(
              'absolute flex cursor-pointer flex-col items-start justify-start overflow-hidden',
              'border-panel border bg-current/15 p-1 text-start',
              (item.type === 'project' ? undefined : fileInk(item.type)) ?? 'text-muted',
            )}
          >
            <span className="text-text text-tiny max-w-full truncate">{basename(item.path)}</span>
            <span className="text-muted text-tiny max-w-full truncate">{bytes(item.bytes)}</span>
          </button>
        ))}
      </div>
    </PropertySection>
  )
}
