import { ANIMATION_GRAPH_EXTENSION, type AnimationGraph } from '@shared/domain/animationGraph'
import { documentStemOf } from '@/model/project'
import { templateStem } from '@/features/library/templateWords'
import { newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { writeJson } from '@/vfs/types'
import { animationGraphDocuments } from './animationGraphDocuments'
import { animationGraphTemplate, type AnimationGraphTemplate } from './animationLibrary'

/**
 * A graph written from a starting point — what ADS's `seedTemplateFiles` lays beside a played
 * template, made on its own. Its id is the file's name, as the Expert view's help says of it
 * (`idHelp`): `Personnage.anim.json` holds `Personnage`, named after the preset unless named.
 */
export async function createAnimationGraphFile(options: {
  preset: AnimationGraphTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; graph: AnimationGraph }> {
  const folder = await writeFolderFor('animations', options.folder)
  const path = await newDocumentPath({
    name: options.name,
    stem: templateStem('animationGraph', options.preset),
    folder,
    extension: ANIMATION_GRAPH_EXTENSION,
  })
  const graph = { ...animationGraphTemplate(options.preset), id: documentStemOf(path) }
  await writeJson(projectFs(), path, graph)
  animationGraphDocuments.hold(path, graph)
  return { path, graph }
}
