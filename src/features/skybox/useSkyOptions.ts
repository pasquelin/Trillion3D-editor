import { useMemo } from 'react'
import type { LinkOption } from '@/components/LinkField/linkOption'
import { splitName } from '@/features/content/fileOps'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import type { AssetType } from '@shared/domain/asset'
import { exportedFaces } from '@shared/domain/skybox'

/** The project's skies, by their kind: written once rather than at every render. */
const SKIES: readonly AssetType[] = ['skybox']

/**
 * What a sky can hang: the project's pictures and its 360° videos, by their first frame. The six
 * faces an export wrote are left out — one is a sixth of a sky, not a panorama — but the one
 * `held` stays, or the slot would call the file it hangs missing.
 */
export function useSkyFiles(held?: string | null): readonly LinkOption[] {
  const files = useProjectPictures(SKY_SOURCE_KINDS)
  return useMemo(() => {
    const faces = exportedFaces(files.map(file => file.id))
    return faces.size ? files.filter(file => file.id === held || !faces.has(file.id)) : files
  }, [files, held])
}

/**
 * What a level can hang: the project's skies first, then what a sky hangs. A sky reads by its
 * title, as ADS lists a document and the Content Browser names one: « Dusk.gltf » read as a model.
 */
export function useLevelSkyOptions(held?: string | null): readonly LinkOption[] {
  const skies = useProjectPictures(SKIES)
  const files = useSkyFiles(held)
  return useMemo(
    () => [...skies.map(sky => ({ ...sky, name: splitName(sky.name)[0] })), ...files],
    [skies, files],
  )
}
