import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { newId } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { boxSizeOf, heldGeometry, holdGeometry } from '@/runtime/geometryBlocks'
import { pieceBlock, piecesOf } from '@/runtime/geometryPieces'
import { editLevel, noLevel, requireLevel, selectActors, useLevelStore } from '@/stores/level'

/**
 * The meshes `ids` of `level` cut into their loose pieces, each a mesh beside the one it was cut
 * from, which goes; its children follow its first piece. The pieces' geometry is held for the
 * document edited (`owner`): the old one stays held, so an undo names it again.
 */
function separated(level: Level, ids: readonly string[], owner: string) {
  const asked = new Set(ids)
  const made: string[] = []
  const firstOf = new Map<string, string>()
  const actors = level.actors.flatMap((actor): Actor[] => {
    if (!asked.has(actor.id) || actor.kind !== 'mesh' || !actor.geometry) return [actor]
    const block = heldGeometry(actor.geometry)
    const pieces = block ? piecesOf(block) : []
    if (!block || pieces.length < 2) return [actor]
    return pieces.map((faces, rank) => {
      const piece = pieceBlock(block, faces)
      const id = newId()
      if (rank === 0) firstOf.set(actor.id, id)
      made.push(id)
      return {
        ...actor,
        id,
        name: `${actor.name} ${rank + 1}`,
        geometry: holdGeometry(owner, piece),
        size: boxSizeOf(piece),
      }
    })
  })
  const cut = {
    ...level,
    actors: actors.map(actor => {
      const parent = actor.parentId === null ? undefined : firstOf.get(actor.parentId)
      return parent ? { ...actor, parentId: parent } : actor
    }),
  }
  return { level: cut, ids: made }
}

const SEPARATE: ActionDef = defineAction({
  name: 'level.separate',
  title: 'actions.level.separate',
  description:
    "Cuts meshes into their loose pieces, as Blender's Separate by loose parts: each run of faces touching one another (vertices at one place joining, a hard edge's split ones included) becomes a mesh of its own beside the one it was cut from — same parent, place and material (still shared with the meshes wearing it), named after it and numbered —, which goes; its children follow its first piece. Works on the parts of a model open as a scene (model.open), whose geometry the editor holds; a mesh of one piece stays as it is. Defaults to the selection; selects the pieces. One undo step (level.undo); written into the model's file by model.save.",
  input: z.object({ ids: z.array(z.string()).min(1).optional() }),
  risk: 'edit',
  unavailable: noLevel,
  run: ({ ids }) => {
    const { selection, document } = useLevelStore.getState()
    const chosen = ids ?? selection
    const result = separated(requireLevel(), chosen, document)
    if (!result.ids.length)
      throw new Error(
        'Nothing to separate: give or select parts of a model drawn in several pieces',
      )
    editLevel(`separate:${chosen.join(',')}`, () => result.level)
    selectActors(result.ids)
    return { ids: result.ids }
  },
})

export const SEPARATE_ACTIONS: ActionDef[] = [SEPARATE]
