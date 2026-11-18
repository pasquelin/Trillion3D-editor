import type { Object3D } from 'trillion3d'
import { act } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { currentViewport } from '@/engine/viewportRegistry'
import { actorsById, subtreeIds } from '@/model/hierarchy'
import type { Actor, Level } from '@/model/level'
import { carriedFamily, type Sequence, type SequenceBinding } from '@/model/sequence'
import {
  sequenceEditorViewOf,
  useSequenceEditor,
  useSequenceEditorView,
} from '@/stores/sequenceEditor'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'

/** The binding of `sequence` that carries the actor `id` (a spawnable); null for any other. */
export const bindingCarrying = (sequence: Sequence | null, id: string): SequenceBinding | null =>
  sequence?.bindings.find(binding => binding.spawn?.id === id) ?? null

/** The actor `id` `sequence` carries itself (a spawnable), its template; null for any other. */
export const carriedIn = (sequence: Sequence | null, id: string): Actor | null =>
  bindingCarrying(sequence, id)?.spawn ?? null

/**
 * The actors « Convert to Spawnable » (`spawn`) or « Convert to Possessable » takes for `ids`: each
 * with every actor hung below it — in `level`, the scene, going in; in what `sequence` carries,
 * going back —, once each. What `spawnableRefusal` is asked of, by the action and its button alike.
 */
export function convertedFamily(
  level: Level,
  sequence: Sequence | null,
  ids: readonly string[],
  spawn: boolean,
): Actor[] {
  if (!spawn)
    return carriedFamily(sequence ?? { bindings: [] }, ids).flatMap(
      id => carriedIn(sequence, id) ?? [],
    )
  const byId = actorsById(level)
  return [...new Set(ids.flatMap(id => subtreeIds(level, id)))].flatMap(id => byId.get(id) ?? [])
}

/**
 * What `viewport` shows of the actor `id` a sequence binds: the stand-in of one it carries
 * (`carried`) — an actor of the scene may share its id, the binding being the carried one's —, else
 * the scene's; null where it shows none.
 */
export const boundObject = (
  viewport: Pick<Viewport, 'standInOf' | 'objectOf'>,
  id: string,
  carried: boolean,
): Object3D | null => (carried ? viewport.standInOf(id) : viewport.objectOf(id))

/**
 * What the view the actions reach shows of the actor `id` `sequence` binds (`boundObject`); null
 * with no view, or none there. What its keyable fields are read against.
 */
export function shownObject(sequence: Sequence | null, id: string): Object3D | null {
  const viewport = currentViewport()
  return viewport ? boundObject(viewport, id, carriedIn(sequence, id) !== null) : null
}

/** `carriedIn` the sequence `path`, as the editor holds it now. */
export const carriedBy = (path: string, id: string): Actor | null =>
  carriedIn(heldSequence(path), id)

/**
 * The actor of its own the sequence `path` has picked (`levelSequence.selectSpawn`), its template
 * as the sequence holds it now — what Details edits —; null for none, or one it carries no more.
 */
export function usePickedSpawn(path: string | null): Actor | null {
  const picked = useSequenceEditorView(path ?? '', view => view.spawnPicked)
  return sequenceDocuments.useEntries(state =>
    path && picked ? carriedIn(state.entries[path]?.value ?? null, picked) : null,
  )
}

/** `usePickedSpawn`, read once: what an action takes unless told. */
export function pickedSpawnOf(path: string): Actor | null {
  const picked = sequenceEditorViewOf(path).spawnPicked
  return picked ? carriedBy(path, picked) : null
}

/**
 * A click on a stand-in in the view of a sequence's tab (`ViewportEvents.onPickSpawn`): the actor
 * the sequence previewed there carries, picked; false for another's — a sub-sequence's, its own
 * sequence's to edit —, which is empty space.
 */
export function pickSpawnAt(id: string): boolean {
  const path = useSequenceEditor.getState().previewing
  if (!path || !carriedBy(path, id)) return false
  act('levelSequence.selectSpawn', { path, actorId: id }, 'ui')
  return true
}
