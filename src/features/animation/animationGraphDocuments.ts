import { animationGraphOf, type AnimationGraph } from '@shared/domain/animationGraph'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The animation graphs the editor holds, by path: what the tab shows, what `animationGraph.*` edits. */
export const animationGraphDocuments = createFileDocuments<AnimationGraph>({
  parse: animationGraphOf,
})
