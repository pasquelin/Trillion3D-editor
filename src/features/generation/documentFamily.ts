import type { ModelFamily } from '@shared/domain/model'
import { documentIdParts, useFrontDocument, type DocumentKind } from '@/features/shell/documents'
import { useGeneration } from '@/stores/generation'

/**
 * What each view generates, as each AI Desktop Studio space has its family: the level and its
 * characters make 3D, a material makes textures, a picture, an interface or a particle
 * system make pictures, a sky makes panoramas, a sound makes audio. A view absent here (code, input map, animation
 * graph) leaves the panel on the family it held.
 */
const FAMILY_OF_DOCUMENT: Partial<Record<DocumentKind, ModelFamily>> = {
  level: '3d',
  levelSequence: '3d',
  character: '3d',
  material: 'texture',
  image: 'image',
  gui: 'image',
  particleSystem: 'image',
  skybox: 'skybox',
  audio: 'audio',
}

/** The family of the tab in front, or `null` for a view that names none. */
function familyOfDocument(kind: DocumentKind | null): ModelFamily | null {
  return FAMILY_OF_DOCUMENT[kind ?? 'level'] ?? null
}

/**
 * Moves the generator to the family of the tab brought forward — only when the tab's kind
 * changes, so a family picked by hand, or prepared by an agent, holds while one works in it.
 * Answers the way to stop.
 */
export function followDocumentFamily(): () => void {
  let held = documentIdParts(useFrontDocument.getState().id)?.kind ?? null
  return useFrontDocument.subscribe(({ id }) => {
    const kind = documentIdParts(id)?.kind ?? null
    if (kind === held) return
    held = kind
    const family = familyOfDocument(kind)
    if (family) useGeneration.getState().setFamily(family)
  })
}
