import { useMemo } from 'react'
import type { LinkOption } from '@/components/LinkField/linkOption'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import type { AssetType } from '@shared/domain/asset'

/** The project's skies, by their kind: written once rather than at every render. */
const SKIES: readonly AssetType[] = ['skybox']

/** What a sky can hang: the project's pictures and its 360° videos, by their first frame. */
export const useSkyFiles = (): readonly LinkOption[] => useProjectPictures(SKY_SOURCE_KINDS)

/** What a level can hang: the project's skies first, then what a sky hangs. */
export function useLevelSkyOptions(): readonly LinkOption[] {
  const skies = useProjectPictures(SKIES)
  const files = useSkyFiles()
  return useMemo(() => [...skies, ...files], [skies, files])
}
