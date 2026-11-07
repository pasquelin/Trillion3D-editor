import type { TFunction } from 'i18next'
import { UNCHOSEN } from '@/components/panelStyles'
import { formatBytes, formatMoment, formatRecent } from '@/helpers/format'
import { dirname } from '@/vfs/types'
import type { FileColumn } from './fileColumns'
import type { ListedEntry } from './fileOps'

type Facts = Pick<ListedEntry, 'path' | 'kind' | 'asset' | 'manifest' | 'size' | 'modified'>

/** The word for what an entry is — « Dossier », « Image », « Modèle 3D » — as the Type column says it. */
export function kindWordOf(entry: Pick<Facts, 'asset' | 'manifest'>, t: TFunction): string {
  if (entry.manifest) return t('content.kinds.model')
  return entry.asset === 'folder' ? t('fileInfo.kind.folder') : t(`content.kinds.${entry.asset}`)
}

const sizeOf = (entry: Facts, t: TFunction, language: string): string =>
  formatBytes(entry.size, unit => t(`units.${unit}`), language)

/** Where an entry sits: the root named as the browser names it everywhere (`useProjectFolderName`). */
export const folderOf = (path: string, root: string): string => dirname(path) || root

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
  root: string,
): string {
  const parts = [kindWordOf(entry, t)]
  if (entry.size > 0) parts.push(sizeOf(entry, t, language))
  if (entry.modified > 0)
    parts.push(
      t('content.modifiedOn', {
        date: formatMoment(new Date(entry.modified).toISOString(), language, 'local'),
      }),
    )
  if (searching) parts.push(t('content.inFolder', { folder: folderOf(entry.path, root) }))
  return parts.join(' · ')
}

/**
 * The same facts as the list's columns read them, one short figure each: a dash where the store
 * keeps nothing (a folder's size, a model's), the clock for what changed today.
 */
export function entryColumns(
  entry: Facts,
  t: TFunction,
  language: string,
  today: string,
  root: string,
): Record<FileColumn, string> {
  return {
    folder: folderOf(entry.path, root),
    type: kindWordOf(entry, t),
    size: entry.size > 0 ? sizeOf(entry, t, language) : UNCHOSEN,
    modified: entry.modified > 0 ? formatRecent(entry.modified, language, today) : UNCHOSEN,
  }
}
