import type { TFunction } from 'i18next'
import { formatBytes, formatMoment } from '@/helpers/format'
import { dirname } from '@/vfs/types'
import type { ListedEntry } from './fileOps'

type Facts = Pick<ListedEntry, 'path' | 'kind' | 'asset' | 'manifest' | 'size' | 'modified'>

/**
 * What a file's tooltip says beyond its name — an asset tooltip: its
 * type, its size on disk, when it last changed, and where it lives when a search found it. What
 * the store does not keep (a model's folder weighs nothing, OPFS dates no folder) is left out.
 */
export function entryFacts(
  entry: Facts,
  t: TFunction,
  language: string,
  searching: boolean,
): string {
  const kind = entry.manifest ? 'model' : entry.asset
  const parts = [t(`content.kinds.${kind === 'folder' ? 'other' : kind}`)]
  if (entry.size > 0) parts.push(formatBytes(entry.size, unit => t(`units.${unit}`), language))
  if (entry.modified > 0)
    parts.push(
      t('content.modifiedOn', {
        date: formatMoment(new Date(entry.modified).toISOString(), language, 'local'),
      }),
    )
  if (searching) parts.push(t('content.inFolder', { folder: dirname(entry.path) || '/' }))
  return parts.join(' · ')
}
