import { INPUT_MAP_EXTENSION, type InputMap } from '@shared/domain/inputMap'
import { projectDocuments } from '@/features/play/projectDocuments'
import { documentStemOf } from '@/model/project'
import { newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { inputMapFromTemplate, type InputMapTemplate } from './inputLibrary'
import { inputMapDocuments } from './inputMapDocuments'

/**
 * A control map written from a starting point — AI Desktop Studio's `createInputMapFromPreset`.
 * Named, it is refused over a file already there; unnamed, it takes the preset's name and walks
 * to a free one, as ADS's « New control map » does.
 */
export async function createInputMapFile(options: {
  preset: InputMapTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; map: InputMap }> {
  const folder = await writeFolderFor('input', options.folder)
  const path = await newDocumentPath({
    name: options.name,
    stem: options.preset,
    folder,
    extension: INPUT_MAP_EXTENSION,
    // Past every control map of the project, as ADS walks: a context is named by its file.
    taken: options.name ? [] : await projectDocuments('inputMap').list(),
  })
  const map: InputMap = {
    ...inputMapFromTemplate(options.preset),
    // The FILE names the context, folder left out: a map moved to another folder would otherwise
    // rename the context every level of the project resolves its actions against.
    id: documentStemOf(path),
  }
  await inputMapDocuments.create(path, map)
  return { path, map }
}
