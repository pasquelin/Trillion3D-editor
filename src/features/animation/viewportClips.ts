import { create } from 'zustand'

/** A clip a model's own file carries: its name and its length in seconds. */
type OwnClip = { name: string; duration: number }

/**
 * The clips each model actor of the level carries, as the viewport read them once the model
 * loaded: what Details › Animation offers and `model.listClips` answers.
 */
export const useViewportClips = create<{
  byActor: Readonly<Record<string, readonly OwnClip[]>>
  /** Whether each one has a skeleton: unread, it is taken to have one. */
  rigged: Readonly<Record<string, boolean>>
}>(() => ({ byActor: {}, rigged: {} }))

export function publishClips(actorId: string, clips: readonly OwnClip[], rigged: boolean): void {
  const { byActor, rigged: known } = useViewportClips.getState()
  const held = byActor[actorId]
  if (
    known[actorId] === rigged &&
    held &&
    held.length === clips.length &&
    held.every((one, at) => one.name === clips[at]?.name)
  )
    return
  useViewportClips.setState(state => ({
    byActor: { ...state.byActor, [actorId]: clips },
    rigged: { ...state.rigged, [actorId]: rigged },
  }))
}
