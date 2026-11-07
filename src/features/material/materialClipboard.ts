import { create } from 'zustand'
import type { GraphClip } from '@/model/materialGraphEdits'

/**
 * What `material.copyNodes` keeps for `material.pasteNodes`: the editor's own clipboard, which
 * leaves the system's alone and goes from one graph to another, whoever copied — a person's ⌘C or
 * an agent's call — as `useActorClipboard` is the level's. Session state: in no file, no undo.
 */
export const useGraphClipboard = create<{ clip: GraphClip | null }>(() => ({ clip: null }))
