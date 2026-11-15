import { z } from 'zod'
import { create } from 'zustand'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { clipOf, pastedActors, type ActorClip } from '@/model/clipboard'
import { addActors, removeActors } from '@/model/edits'
import { moduleOfKind } from '@/model/kindModules'
import { actorsAsked, editLevel, noLevel, requireLevel, selectActors } from '@/stores/level'

/**
 * AI Desktop Studio's scene clipboard (`useSceneClipboard`), on the level's actors: the editor's
 * own, which leaves the system's alone and outlives a change of level — copy in one, paste in
 * another. Session state: in no file, no undo.
 */
export const useActorClipboard = create<{ clip: ActorClip | null }>(() => ({ clip: null }))

/** The level's actors kept by a copy, with what an agent reads of each. */
function held(clip: ActorClip) {
  const roots = new Set(clip.roots)
  return clip.actors
    .filter(actor => roots.has(actor.id))
    .map(actor => ({ name: actor.name, kind: actor.kind }))
}

export const CLIPBOARD_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.copy',
    title: 'actions.level.copy',
    description:
      "Copies actors (ids, default the selection) and everything under them to the editor's own clipboard, to be pasted with level.paste in this scene or another one opened later (⌘C, as in AI Desktop Studio). The system clipboard is left alone; the scene is not changed. Returns what the clipboard now holds.",
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids }) => {
      const clip = clipOf(requireLevel(), actorsAsked(ids, 'copy'))
      useActorClipboard.setState({ clip })
      return { copied: held(clip) }
    },
  }),
  defineAction({
    name: 'level.cut',
    title: 'actions.level.cut',
    description:
      'Copies actors (ids, default the selection) to the editor clipboard, as level.copy, then deletes them and everything under them from the scene (⌘X). One undo step brings them back. Returns what the clipboard now holds.',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids }) => {
      const chosen = actorsAsked(ids, 'cut')
      const clip = clipOf(requireLevel(), chosen)
      useActorClipboard.setState({ clip })
      editLevel(`cut:${chosen.join(',')}`, level => removeActors(level, chosen))
      return { cut: held(clip) }
    },
  }),
  defineAction({
    name: 'level.paste',
    title: 'actions.level.paste',
    description:
      'Puts what level.copy or level.cut holds into the open scene, at its root, and selects it (⌘V): new ids, names made unique, each copied actor where it stood in the world. Pasting twice makes two separate sets. Refused, as level.addActor, when the clipboard holds an actor of a kind of an engine module the project switched off (modules.list). One undo step. Returns the pasted root ids.',
    input: z.object({}),
    risk: 'edit',
    unavailable: () =>
      noLevel() ?? (useActorClipboard.getState().clip ? null : 'Nothing copied yet: level.copy'),
    // The kinds of what it makes (`moduleOfKind`), none of a module the project switched off — a
    // copy taken while it was on, or in another project; a copy's fields are not read.
    module: () =>
      useActorClipboard.getState().clip?.actors.map(actor => moduleOfKind(actor.kind)) ?? [],
    run: () => {
      const clip = useActorClipboard.getState().clip
      if (!clip) throw new Error('Nothing copied yet: level.copy')
      const { actors, roots } = pastedActors(clip)
      editLevel(`paste:${roots.join(',')}`, level => addActors(level, actors))
      selectActors(roots)
      return { ids: roots }
    },
  }),
]
