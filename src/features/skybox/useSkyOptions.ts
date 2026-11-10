import { useMemo } from 'react'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import { exportedFaces } from '@shared/domain/skybox'

/**
 * What a sky can hang: the project's pictures and its 360° videos, by their first frame. The six
 * faces an export wrote are left out — one is a sixth of a sky, not a panorama — but the one
 * `held` stays, or the field would call the file it hangs missing.
 */
export function useSkyFiles(held?: string | null): readonly string[] {
  const files = useProjectAssets(...SKY_SOURCE_KINDS)
  return useMemo(() => {
    const faces = exportedFaces(files)
    return faces.size ? files.filter(file => file === held || !faces.has(file)) : files
  }, [files, held])
}

/**
 * What a level can hang: the project's skies first, then what a sky hangs. A sky reads by its
 * title, as the Content Browser names it: « Dusk.gltf » read as a model.
 */
export function useLevelSkyOptions(held?: string | null): readonly string[] {
  const skies = useProjectAssets('skybox')
  const files = useSkyFiles(held)
  return useMemo(() => [...skies, ...files], [skies, files])
}
