import type { DocumentKeys } from '@/hooks/useDocumentKeys'
import type { CommandScope } from '@shared/domain/command'

export const CHARACTER_KEY_SCOPES: readonly CommandScope[] = ['global', 'scene']

/**
 * ⌘Z and ⇧⌘Z of a model's Animation mode: its retarget corrections and its motion's notifies share
 * one history, taken over the scene's while the mode stands. ⌘S stays its tab's (`model.save`),
 * which files them.
 */
export const characterKeys = (model: string): DocumentKeys => ({
  'scene.undo': { action: 'character.undo', input: { model } },
  'scene.redo': { action: 'character.redo', input: { model } },
})
