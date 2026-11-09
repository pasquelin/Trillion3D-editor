import { INPUT_MAP_EXTENSION, type InputMap } from '@shared/domain/inputMap'
import { projectDocuments } from '@/features/play/projectDocuments'
import { documentPathFor, documentStemOf } from '@/model/project'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { inputMapFromTemplate, type InputMapTemplate } from './inputLibrary'
import { inputMapDocuments } from './inputMapDocuments'

/** Where every control map's name is held, whatever its folder: a folder no file is in. */
const CONTEXTS = '.inputContexts'

/**
 * A control map written from a starting point — AI Desktop Studio's `createInputMapFromPreset`.
 * Named, it is refused when a control map of that name is anywhere in the project; unnamed, it
 * takes the preset's name and walks to a free one, as ADS's « New control map » does.
 */
export async function createInputMapFile(options: {
  preset: InputMapTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; map: InputMap }> {
  const files = projectFs()
  const folder = await writeFolderFor('input', options.folder)
  // Past every control map of the project, as ADS walks: a context is named by its file, whatever
  // its folder. Each map counts — and each name is held while its map is made — as if every map
  // lay in one place (`CONTEXTS`, a folder no file is in): two made at once in two folders take
  // two names.
  const taken = (await projectDocuments('inputMap').list()).map(path =>
    documentPathFor(documentStemOf(path), CONTEXTS, INPUT_MAP_EXTENSION),
  )
  const context = await newDocumentPath({
    name: options.name,
    stem: options.preset,
    folder: CONTEXTS,
    extension: INPUT_MAP_EXTENSION,
    taken,
    files,
  })
  const id = documentStemOf(context)
  const path = documentPathFor(id, folder, INPUT_MAP_EXTENSION)
  const map: InputMap = {
    ...inputMapFromTemplate(options.preset),
    // The FILE names the context, folder left out: a map moved to another folder would otherwise
    // rename the context every level of the project resolves its actions against.
    id,
  }
  await making(context, () => inputMapDocuments.create(path, map))
  return { path, map }
}
