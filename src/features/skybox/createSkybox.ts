import { createSkyboxContent, type SkyboxContent } from '@shared/domain/skybox'
import { isAtOrUnder } from '@shared/domain/folder'
import { SKYBOX_EXTENSION } from '@/model/project'
import { making, newDocumentPath } from '@/project/documentPaths'
import { roleFolderOf, writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { skyboxDocuments } from './skyboxDocuments'

/**
 * A sky made from nothing, as ADS makes one, in the folder of the skyboxes role (`Skyboxes/`, laid
 * with its marker if missing) or in a folder under it, then held as its tab will show it. Refused
 * anywhere else: a `.gltf` is a sky by the folder it sits in, and would read there as a model.
 */
export async function createSkyboxFile(options: {
  name?: string
  folder?: string
  /** What it hangs from the start, for a sky made of a file: written with it, so nothing is unsaved. */
  starts?: Pick<SkyboxContent, 'source' | 'generation'>
}): Promise<{ path: string; content: SkyboxContent }> {
  const files = projectFs()
  const folder = await writeFolderFor('skyboxes', options.folder)
  const home = roleFolderOf('skyboxes')
  if (!isAtOrUnder(folder, home))
    throw new Error(
      `A sky's file is known by its folder: ${folder} is outside the skyboxes folder, ${home}, and it would read as a model there.`,
    )
  const path = await newDocumentPath({
    name: options.name,
    stem: 'Sky',
    folder,
    extension: SKYBOX_EXTENSION,
    files,
  })
  const content = { ...createSkyboxContent(), ...options.starts }
  await making(path, () => skyboxDocuments.create(path, content))
  return { path, content }
}
