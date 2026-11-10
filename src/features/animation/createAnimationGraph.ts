import { ANIMATION_GRAPH_EXTENSION, type AnimationGraph } from '@shared/domain/animationGraph'
import { documentStemOf } from '@/model/project'
import { createFromTemplate } from '@/features/library/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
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
  const { path, value } = await createFromTemplate({
    role: 'animations',
    extension: ANIMATION_GRAPH_EXTENSION,
    stem: templateStem('animationGraph', options.preset),
    name: options.name,
    folder: options.folder,
    value: path => ({ ...animationGraphTemplate(options.preset), id: documentStemOf(path) }),
    create: animationGraphDocuments.create,
  })
  return { path, graph: value }
}
