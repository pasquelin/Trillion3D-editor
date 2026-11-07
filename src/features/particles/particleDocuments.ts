import { particleSystemOf, type ParticleSystem } from '@/model/particleSystem'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The particle systems the editor holds, by path: what the tab shows, what `particleSystem.*`
 *  edits, and what the viewport plays before it is saved. */
export const particleDocuments = createFileDocuments<ParticleSystem>({ parse: particleSystemOf })
