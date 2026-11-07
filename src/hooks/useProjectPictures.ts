import { useMemo } from 'react'
import type { LinkOption } from '@/components/LinkField/linkOption'
import { basename } from '@/vfs/types'
import type { AssetType } from '@shared/domain/asset'
import { useProjectAssets } from './useProjectAssets'

/**
 * The pictures the PROJECT holds, of the kinds a slot can take — AI Desktop Studio's
 * `useProjectPictures`, read from the project's files: each with its path as its id and its file
 * name. The picture itself is read where it is shown (`useThumbnail`) — the file a slot holds, a
 * row, a tile —, which follows the file's writes and redraws that one place when it lands: a list
 * that carried them was drawn again, every caller of it, for each picture of the project.
 */
export function useProjectPictures(types: readonly AssetType[]): readonly LinkOption[] {
  const paths = useProjectAssets(...types)
  return useMemo(() => paths.map(path => ({ id: path, name: basename(path) })), [paths])
}
