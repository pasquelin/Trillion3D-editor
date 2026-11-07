import { create } from 'zustand'

/** A clip a model's own file carries: its name and its length in seconds. */
type OwnClip = { name: string; duration: number }

/**
 * The clips each model actor of the level carries, as the viewport read them once the model
 * loaded: what Details › Animation offers and `model.listClips` answers.
 */
export const useViewportClips = create<{ byActor: Readonly<Record<string, readonly OwnClip[]>> }>(
  () => ({ byActor: {} }),
)

export function publishClips(actorId: string, clips: readonly OwnClip[]): void {
  const held = useViewportClips.getState().byActor[actorId]
  if (held && held.length === clips.length && held.every((one, at) => one.name === clips[at]?.name))
    return
  useViewportClips.setState(state => ({ byActor: { ...state.byActor, [actorId]: clips } }))
}
