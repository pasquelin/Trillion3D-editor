import type { DocumentKeys } from '@/hooks/useDocumentKeys'
import type { CommandScope } from '@shared/domain/command'

export const CHARACTER_KEY_SCOPES: readonly CommandScope[] = ['global', 'scene']

/**
 * ⌘Z, ⇧⌘Z and ⌘S of a character: its skeleton corrections, its materials and its motion's notifies
 * share one history. Heard by its tab, and by its Animation window, which holds the keyboard while it stands.
 */
export const characterKeys = (model: string): DocumentKeys => ({
  'scene.undo': { action: 'character.undo', input: { model } },
  'scene.redo': { action: 'character.redo', input: { model } },
  'level.save': { action: 'character.save', input: { model } },
})
