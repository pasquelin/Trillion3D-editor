import type { CreatableKind } from '@/features/document/creatable'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'

/** The i18n keys of a kind's starting points: each one's name, and the sentence that explains it. */
type Words = { caption: (id: string) => string; hint: (id: string) => string }

/** The words of a kind whose captions and hints stand in `documents`, the window's own section. */
const inDocuments = (captions: string, hints: string): Words => ({
  caption: id => `documents.${captions}.${id}`,
  hint: id => `documents.${hints}.${id}`,
})

export const TEMPLATE_WORDS: Record<CreatableKind, Words> = {
  level: inDocuments('templates', 'templateHints'),
  gui: inDocuments('uiTemplates', 'uiTemplateHints'),
  // Named as the control map's Simple view names its chips.
  inputMap: {
    caption: id => `game.inputMap.preset.${id}`,
    hint: id => `documents.inputMapTemplateHints.${id}`,
  },
  animationGraph: inDocuments('animationTemplates', 'animationTemplateHints'),
  levelSequence: inDocuments('sequenceTemplates', 'sequenceTemplateHints'),
  foliageType: inDocuments('foliageTemplates', 'foliageTemplateHints'),
  material: inDocuments('materialTemplates', 'materialTemplateHints'),
  particleSystem: inDocuments('particleTemplates', 'particleTemplateHints'),
  dataTable: inDocuments('dataTableTemplates', 'dataTableTemplateHints'),
  hlodLayer: inDocuments('hlodLayerTemplates', 'hlodLayerTemplateHints'),
  // Made from nothing, as ADS's New window makes one: no starting point to name it after.
  skybox: inDocuments('', ''),
  avatar: inDocuments('', ''),
  texture: inDocuments('imageTemplates', 'imageTemplateHints'),
  script: inDocuments('scriptTemplates', 'scriptTemplateHints'),
}

/**
 * What a document made from a starting point is called when nobody named it: the starting point's
 * own words in the editor's language (« Explosion moyenne »), the same for a tile, the window and
 * an agent; its id where it has none.
 */
export function templateStem(kind: CreatableKind, id: string): string {
  const key = TEMPLATE_WORDS[kind].caption(id)
  return i18n.exists(key) ? safeFileName(i18n.t(key)) : id
}

/** What a creating action's `name` says it does when left out. */
export const UNNAMED =
  'Without it, the file is named after its template in the editor’s language, then <name>-2… when taken.'
