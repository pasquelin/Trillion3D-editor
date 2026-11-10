import { createSkyboxContent, type SkyboxContent } from '@shared/domain/skybox'
import { isAtOrUnder } from '@shared/domain/folder'
import { SKYBOX_EXTENSION } from '@/model/project'
import { createFromTemplate } from '@/features/library/createFromTemplate'
import { roleFolderOf } from '@/project/roleFolders'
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
  const { path, value } = await createFromTemplate({
    role: 'skyboxes',
    extension: SKYBOX_EXTENSION,
    stem: 'Sky',
    name: options.name,
    folder: options.folder,
    check: folder => {
      const home = roleFolderOf('skyboxes')
      if (!isAtOrUnder(folder, home))
        throw new Error(
          `A sky's file is known by its folder: ${folder} is outside the skyboxes folder, ${home}, and it would read as a model there.`,
        )
    },
    value: { ...createSkyboxContent(), ...options.starts },
    create: skyboxDocuments.create,
  })
  return { path, content: value }
}
